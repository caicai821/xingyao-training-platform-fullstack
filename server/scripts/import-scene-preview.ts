import { PrismaClient } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadConfig } from '../src/config/env.js'
import { sceneConfigSchema } from '../src/schemas/index.js'
import { SCENE_PREVIEW_IMPORT_PROVIDER, sceneRoamPreviewSchema } from '../src/schemas/sceneLibrary.js'
import { validSpz } from '../src/services/sceneLibraryFiles.js'
import { detectMime, resolveUploadPath } from '../src/services/uploads.js'
import { contentUrl } from '../src/utils/serializers.js'

// 在 server 目录运行：npx tsx scripts/import-scene-preview.ts --file <场景.spz> --slug <标识>
const { values } = parseArgs({
  options: {
    file: { type: 'string' },
    slug: { type: 'string' },
    'scene-type': { type: 'string' },
    description: { type: 'string' },
    rotation: { type: 'string', default: '0,0,0' },
    position: { type: 'string', default: '0,0,0' },
    'look-at': { type: 'string', default: '0,0,-1' },
    speed: { type: 'string', default: '1' },
    thumbnail: { type: 'string' },
  },
})

function coordinates(value: string) {
  return value.split(',').map((part) => part.trim() ? Number(part) : NaN)
}

async function storeFile(config: ReturnType<typeof loadConfig>, file: string, kind: 'model' | 'thumbnail') {
  const bytes = await readFile(file)
  const format = kind === 'thumbnail' ? detectMime(bytes) : undefined
  if (kind === 'thumbnail' && format !== 'png' && format !== 'jpeg' && format !== 'webp') {
    throw new Error('封面须为 PNG、JPEG 或 WebP 图片')
  }
  const checksum = createHash('sha256').update(bytes).digest('hex')
  const storageName = `${checksum}.${format ?? 'spz'}`
  const storageKey = path.posix.join('scene-imports', storageName)
  const destination = resolveUploadPath(config, storageKey)
  const existing = await readFile(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (!existing?.equals(bytes)) {
    await mkdir(path.dirname(destination), { recursive: true })
    const temporary = `${destination}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, bytes, { flag: 'wx' })
      await rename(temporary, destination)
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  }
  return {
    originalName: path.basename(file),
    storageName,
    storageKey,
    checksum,
    size: bytes.length,
    category: kind === 'model' ? 'MODEL' : 'IMAGE',
    mimeType: format ? `image/${format}` : 'application/octet-stream',
    purpose: 'SCENE_ASSET',
  }
}

async function main() {
  const { file, slug } = values
  if (!file || path.extname(file).toLowerCase() !== '.spz' || !slug || !/^[a-z0-9-]{1,64}$/.test(slug)) {
    throw new Error('请提供 --file <场景.spz> 和 --slug <小写字母、数字或连字符>')
  }
  if (!await validSpz(file)) throw new Error('场景文件无法读取或不是受支持的 SPZ 文件')
  const name = path.basename(file, path.extname(file))
  const sceneConfig = sceneConfigSchema.parse({ sceneType: values['scene-type'] ?? name })
  const roamPreview = sceneRoamPreviewSchema.parse({
    sceneRotation: coordinates(values.rotation),
    anchor: {
      id: 'entry',
      label: '起始视角',
      yaw: 0,
      pitch: 0,
      fov: 65,
      position: coordinates(values.position),
      lookAt: coordinates(values['look-at']),
    },
    speed: Number(values.speed),
  })
  const config = loadConfig()
  const model = await storeFile(config, file, 'model')
  const thumbnail = values.thumbnail ? await storeFile(config, values.thumbnail, 'thumbnail') : undefined
  const code = `PREVIEW-3DGS-${slug.toUpperCase()}`
  const previewSeed = `3dgs-preview:${slug}`
  const description = values.description?.trim() || '本地导入的三维场景。'
  const prisma = new PrismaClient()
  try {
    const asset = await prisma.$transaction(async (tx) => {
      const admin = await tx.user.findFirst({
        where: { role: 'ADMIN', status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })
      const registerFile = (metadata: typeof model) => tx.uploadFile.upsert({
        where: { storageKey: metadata.storageKey },
        create: { ...metadata, uploadedById: admin?.id },
        update: { checksum: metadata.checksum },
        select: { id: true },
      })
      const modelFile = await registerFile(model)
      const previewFileId = thumbnail ? (await registerFile(thumbnail)).id : undefined
      const urlFor = (id: string) => contentUrl({ publicBaseUrl: '' }, id)
      const sceneFileUrl = urlFor(modelFile.id)
      const now = new Date()
      const task = await tx.sceneTask.upsert({
        where: { code },
        create: {
          code, sourceType: 'TEXT', sceneName: name, scenePurpose: '场景预览',
          sceneConfig, status: 'SUCCEEDED', progress: 100,
          providerMode: SCENE_PREVIEW_IMPORT_PROVIDER, isDemo: false,
          createdById: admin?.id, submittedAt: now, completedAt: now,
        },
        update: { completedAt: now },
        select: { id: true, providerMode: true },
      })
      if (task.providerMode !== SCENE_PREVIEW_IMPORT_PROVIDER) {
        throw new Error('导入标识与既有场景任务冲突')
      }
      const asset = await tx.sceneAsset.upsert({
        where: { taskId: task.id },
        create: {
          taskId: task.id, name, sceneType: sceneConfig.sceneType, description,
          sourceType: 'TEXT', tags: ['3DGS'],
          previewSeed, previewFileId, sceneFileUrl, representation: '3dgs', isDemo: false,
          createdById: admin?.id,
        },
        update: { sceneFileUrl, ...(previewFileId ? { previewFileId } : {}) },
        select: { id: true, name: true, previewFileId: true },
      })
      await tx.sceneTask.update({
        where: { id: task.id },
        data: {
          result: {
            previewSeed, resolution: '3DGS', sceneFileUrl, isDemo: false,
            format: 'spz', fileSize: model.size, notes: description, roamPreview,
            ...(asset.previewFileId ? { previewUrl: urlFor(asset.previewFileId) } : {}),
          },
        },
      })
      return asset
    })
    console.log(`${asset.name} /assets/${asset.id}`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
