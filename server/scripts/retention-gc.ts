import 'dotenv/config'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { loadConfig, type AppConfig } from '../src/config/env.js'
import { addActivity } from '../src/services/activities.js'

export interface RetentionGcResult {
  expiredSamples: number
  expiredFiles: number
  revokedEvidences: number
  purgedUploads: number
}

const GC_BATCH_SIZE = 100

function safeStoragePath(config: AppConfig, storageKey: string): string | null {
  const root = path.resolve(config.uploadDir)
  const absolute = path.resolve(root, storageKey)
  if (absolute !== root && !absolute.startsWith(root + path.sep)) return null
  return absolute
}

/**
 * 手动证据保留期清理：删除过期原始文件、撤销衍生证据、写审计。
 * 不默认调度；由运维执行 `npm run retention:gc`。
 *
 * 顺序保证：先在事务内把样本/证据标记 EXPIRED、文件标记 purgedAt，再删文件。
 * 中途失败可安全重跑——已标记未删除的文件会在后续运行的清扫阶段补删。
 */
export async function purgeExpiredEvidence(
  prisma: PrismaClient,
  config: AppConfig,
  now = new Date(),
): Promise<RetentionGcResult> {
  let expiredSamples = 0
  let revokedEvidences = 0
  let purgedUploads = 0

  // 阶段一：分批标记过期样本及其衍生证据、关联文件（每批一个事务）
  for (;;) {
    const samples = await prisma.observationSample.findMany({
      where: { retentionUntil: { lt: now }, status: { not: 'EXPIRED' } },
      select: { id: true, fileId: true, assets: true },
      orderBy: { id: 'asc' },
      take: GC_BATCH_SIZE,
    })
    if (samples.length === 0) break
    const sampleIds = samples.map((sample) => sample.id)
    const fileIds = [
      ...new Set(
        samples.flatMap((sample) => {
          const ids = sample.fileId ? [sample.fileId] : []
          const assets = Array.isArray(sample.assets) ? sample.assets : []
          for (const asset of assets) {
            if (!asset || typeof asset !== 'object') continue
            const fileId = (asset as { fileId?: unknown }).fileId
            if (typeof fileId === 'string' && fileId) ids.push(fileId)
          }
          return ids
        }),
      ),
    ]

    const revoked = await prisma.$transaction(async (tx) => {
      const result = await tx.abilityEvidence.updateMany({
        where: { sampleId: { in: sampleIds }, status: 'ACTIVE' },
        data: { status: 'EXPIRED' },
      })
      await tx.observationSample.updateMany({
        where: { id: { in: sampleIds } },
        data: { status: 'EXPIRED' },
      })
      if (fileIds.length) {
        const marked = await tx.uploadFile.updateMany({
          where: { id: { in: fileIds }, purgedAt: null },
          data: { purgedAt: now },
        })
        purgedUploads += marked.count
      }
      return result.count
    })
    expiredSamples += samples.length
    revokedEvidences += revoked
  }

  // 阶段二：未关联样本的过期 EVIDENCE 上传同样先标记（元数据保留供审计）
  for (;;) {
    const uploads = await prisma.uploadFile.findMany({
      where: { purpose: 'EVIDENCE', retentionUntil: { lt: now }, purgedAt: null },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: GC_BATCH_SIZE,
    })
    if (uploads.length === 0) break
    const marked = await prisma.uploadFile.updateMany({
      where: { id: { in: uploads.map((file) => file.id) } },
      data: { purgedAt: now },
    })
    purgedUploads += marked.count
  }

  // 阶段三：清扫所有已标记文件（含历史运行标记后未删成的）。
  // ENOENT 视为已删除；用 id 游标翻页，删除失败的文件留待下次运行重试。
  let expiredFiles = 0
  let cursor: string | undefined
  for (;;) {
    const purged = await prisma.uploadFile.findMany({
      where: { purgedAt: { not: null }, ...(cursor ? { id: { gt: cursor } } : {}) },
      select: { id: true, storageKey: true },
      orderBy: { id: 'asc' },
      take: GC_BATCH_SIZE,
    })
    if (purged.length === 0) break
    cursor = purged[purged.length - 1].id
    for (const file of purged) {
      const absolute = safeStoragePath(config, file.storageKey)
      if (!absolute) continue
      try {
        await unlink(absolute)
        expiredFiles += 1
      } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') {
          console.warn(`删除过期文件失败：${file.storageKey}`, error)
        }
      }
    }
  }

  if (expiredSamples || purgedUploads || expiredFiles) {
    await addActivity(prisma, {
      type: 'ASSESSMENT',
      title: '证据保留期清理',
      detail: `过期样本 ${expiredSamples} 个，删除文件 ${expiredFiles} 个，撤销证据 ${revokedEvidences} 条`,
      link: '/profiles',
    })
  }

  return { expiredSamples, expiredFiles, revokedEvidences, purgedUploads }
}

async function main() {
  const config = loadConfig()
  const prisma = new PrismaClient({
    datasources: { db: { url: config.databaseUrl } },
  })
  try {
    await prisma.$connect()
    const result = await purgeExpiredEvidence(prisma, config)
    console.log('证据保留期清理完成：', result)
  } finally {
    await prisma.$disconnect()
  }
}

const isDirectRun =
  typeof process.argv[1] === 'string' && /retention-gc\.(ts|js|mjs)$/.test(process.argv[1])

if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}