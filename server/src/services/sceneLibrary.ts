import { Prisma, type PrismaClient, type SceneAsset, type SceneAssetSelection } from '@prisma/client'
import { z } from 'zod'
import type { AppConfig } from '../config/env.js'
import { sceneConfigSchema } from '../schemas/index.js'
import {
  SCENE_PREVIEW_IMPORT_PROVIDER,
  sceneLibraryMetadataSchema,
  sceneLibrarySearchSchema,
  sceneLibrarySelectionSchema,
  sceneLibraryUpdateSchema,
} from '../schemas/sceneLibrary.js'
import type { SceneLibraryMetadata } from '../schemas/sceneLibrary.js'
import { requireLearner } from './activities.js'
import type { AuthUser } from './auth.js'
import { conflict, forbidden, notFound } from '../utils/errors.js'
import { prepareSceneLibraryVersion, readSceneLibraryFile } from './sceneLibraryFiles.js'
import { respectsExclusions, matchSceneAssets, sceneConfigSearchDetails, sceneSearchGroups } from './sceneMatching.js'



const position = z.tuple([z.number(), z.number(), z.number()])
const cameraAnchor = z.object({
  id: z.string(),
  label: z.string(),
  yaw: z.number(),
  pitch: z.number(),
  fov: z.number(),
  position: position.optional(),
  lookAt: position.optional(),
})
const transform = z.object({
  sceneRotation: position.optional(),
  scenePivot: position.optional(),
  anchor: cameraAnchor.optional(),
})
const searchableSceneConfig = sceneConfigSchema.pick({ visualStyle: true, sensoryPrefs: true, keyElements: true })

function contentPath(id: string, version: number, resource: 'scene.spz' | 'thumbnail') {
  return `/scene-assets/${encodeURIComponent(id)}/library-content/${version}/${resource}`
}

function describeScene(asset: Pick<SceneAsset, 'id' | 'libraryVersion' | 'libraryMetadata'>, metadata: SceneLibraryMetadata, thumbnail: boolean) {
  const pose = transform.safeParse(asset.libraryMetadata)
  return {
    id: asset.id,
    version: asset.libraryVersion,
    ...metadata,
    scenePath: contentPath(asset.id, asset.libraryVersion, 'scene.spz'),
    thumbnailPath: thumbnail ? contentPath(asset.id, asset.libraryVersion, 'thumbnail') : undefined,
    ...pose.data,
  }
}

function publishedMetadata(asset: SceneAsset, version: number) {
  if (asset.archivedAt || asset.libraryStatus !== 'PUBLISHED' || asset.libraryVersion !== version) {
    throw conflict('该场景已下架或版本已更新，请重新选择')
  }
  const metadata = sceneLibraryMetadataSchema.safeParse(asset.libraryMetadata)
  if (!metadata.success) throw conflict('该场景的核验信息已失效，请重新选择')
  return metadata.data
}

async function searchableAssets(prisma: PrismaClient) {
  const assets = await prisma.sceneAsset.findMany({
    where: { archivedAt: null, task: { providerMode: { not: SCENE_PREVIEW_IMPORT_PROVIDER } } },
    select: {
      id: true, name: true, sceneType: true, description: true, tags: true,
      libraryStatus: true, libraryVersion: true, libraryMetadata: true, libraryResourceKey: true,
      task: { select: { sceneConfig: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  })
  return assets.map((asset) => {
    const metadata = asset.libraryStatus === 'PUBLISHED'
      ? sceneLibraryMetadataSchema.safeParse(asset.libraryMetadata).data
      : undefined
    return {
      ...asset,
      name: metadata?.name ?? asset.name,
      sceneType: metadata?.category ?? asset.sceneType,
      metadata,
      // 已上架场景优先采用核验信息，其他资产可按生成时的正向配置查找。
      searchableDetails: metadata ? [
        metadata.style ?? '', metadata.complexity ?? '', ...metadata.purposes, ...metadata.lighting,
        ...metadata.presentElements, ...metadata.interactions,
      ] : sceneConfigSearchDetails(searchableSceneConfig.safeParse(asset.task.sceneConfig).data),
    }
  })
}

export async function getSceneSearchOptions(prisma: PrismaClient) {
  return sceneSearchGroups(await searchableAssets(prisma))
}

export async function searchSceneLibrary(
  prisma: PrismaClient,
  config: AppConfig,
  input: z.output<typeof sceneLibrarySearchSchema>,
) {
  if (!input.keywords.length && !input.query) return []
  const assets = await searchableAssets(prisma)
  const results = matchSceneAssets(assets, input.keywords, input.query)

  return Promise.all(results.map(async ({ asset, matchedKeywords }) => {
    const { id, name, description, sceneType, metadata } = asset
    const candidate = { id, name, description, sceneType, matchedKeywords }
    if (!metadata || !await readSceneLibraryFile(config.uploadDir, asset, 'scene.spz')) return candidate
    const thumbnail = await readSceneLibraryFile(config.uploadDir, asset, 'thumbnail')
    return { ...candidate, scene: describeScene(asset, metadata, Boolean(thumbnail)) }
  }))
}

async function lockAsset(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM scene_assets WHERE id = ${id} FOR UPDATE`
  const asset = await tx.sceneAsset.findUnique({ where: { id } })
  if (!asset) throw notFound('未找到对应的场景资产')
  return asset
}

function adminState(asset: SceneAsset) {
  const parsed = sceneLibraryMetadataSchema.safeParse(asset.libraryDraft ?? asset.libraryMetadata)
  return {
    status: asset.libraryStatus,
    version: asset.libraryVersion,
    updatedAt: asset.updatedAt.toISOString(),
    metadata: parsed.data,
  }
}

export async function readSceneLibraryAdmin(prisma: PrismaClient, id: string) {
  const asset = await prisma.sceneAsset.findUnique({ where: { id } })
  if (!asset) throw notFound('未找到对应的场景资产')
  return adminState(asset)
}

export async function updateSceneLibrary(
  prisma: PrismaClient,
  config: AppConfig,
  id: string,
  input: z.output<typeof sceneLibraryUpdateSchema>,
) {
  return prisma.$transaction(async (tx) => {
    const asset = await lockAsset(tx, id)
    if (asset.archivedAt) throw conflict('该场景已归档')
    if (asset.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      throw conflict('场景信息已更新，请刷新后重试')
    }
    let data: Prisma.SceneAssetUpdateInput
    if (input.action === 'withdraw') {
      data = { libraryStatus: 'WITHDRAWN' }
    } else if (input.action === 'save') {
      data = { libraryDraft: input.metadata }
    } else {
      if (asset.isDemo || asset.representation !== '3dgs') throw conflict('仅支持上架真实的 3DGS 场景')
      if (!input.metadata.interactions.length) throw conflict('请先核验场景可正常打开并确认观看或环视能力')
      const version = asset.libraryVersion + 1
      const resourceKey = await prepareSceneLibraryVersion(config, id, version, asset.sceneFileUrl)
      const pose = transform.safeParse(asset.planJson)
      const anchors = z.object({ anchors: z.array(z.unknown()) }).safeParse(asset.planJson)
      const anchor = cameraAnchor.safeParse(anchors.data?.anchors[0])
      data = {
        libraryDraft: input.metadata,
        libraryMetadata: { ...input.metadata, ...pose.data, ...(anchor.success ? { anchor: anchor.data } : {}) },
        libraryVersion: version,
        libraryResourceKey: resourceKey,
        libraryStatus: 'PUBLISHED',
        libraryPublishedAt: new Date(),
      }
    }
    return adminState(await tx.sceneAsset.update({ where: { id }, data }))
  }, { timeout: 30_000 })
}

type SelectionInput = z.output<typeof sceneLibrarySelectionSchema>

function selectionSummary(selection: SceneAssetSelection) {
  return {
    id: selection.id,
    assetId: selection.assetId,
    version: selection.assetVersion,
    sceneTaskId: selection.sceneTaskId ?? undefined,
    description: selection.description,
    createdAt: selection.createdAt.toISOString(),
  }
}

function checkReplay(existing: SceneAssetSelection, assetId: string, input: SelectionInput) {
  if (existing.assetId !== assetId || existing.assetVersion !== input.version ||
    existing.sceneTaskId !== (input.sceneTaskId ?? null) || existing.description !== input.description) {
    throw conflict('选用请求已用于其他场景，请重新操作')
  }
  return selectionSummary(existing)
}

async function checkTaskAccess(tx: Prisma.TransactionClient, id: string, actor: AuthUser, requireDraft: boolean) {
  if (requireDraft) await tx.$queryRaw`SELECT id FROM scene_tasks WHERE id = ${id} FOR UPDATE`
  const task = await tx.sceneTask.findUnique({ where: { id }, select: { status: true, createdById: true, learnerId: true, sceneConfig: true, archivedAt: true } })
  if (!task) throw notFound('未找到对应的场景任务')
  if (actor.role !== 'ADMIN' && task.createdById !== actor.id) throw forbidden('无权关联该场景任务')
  if (requireDraft && (task.status !== 'DRAFT' || task.archivedAt)) throw conflict('只有任务草稿可以关联已有场景')
  if (requireDraft && task.learnerId) await requireLearner(tx, task.learnerId)
  return task
}

export async function selectSceneLibrary(
  prisma: PrismaClient,
  config: AppConfig,
  assetId: string,
  actor: AuthUser,
  input: SelectionInput,
) {
  const key = { actorId_requestId: { actorId: actor.id, requestId: input.requestId } }
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.sceneAssetSelection.findUnique({ where: key })
      if (existing) return checkReplay(existing, assetId, input)
      const asset = await lockAsset(tx, assetId)
      const metadata = publishedMetadata(asset, input.version)
      if (!await readSceneLibraryFile(config.uploadDir, asset, 'scene.spz')) {
        throw conflict('场景文件不可用，请重新选择')
      }
      if (input.sceneTaskId) {
        const task = await checkTaskAccess(tx, input.sceneTaskId, actor, true)
        const config = sceneConfigSchema.pick({ avoidElements: true }).safeParse(task.sceneConfig)
        if (!config.success || !respectsExclusions(config.data.avoidElements, metadata.absentElements)) {
          throw conflict('场景未核验全部排除条件，请重新匹配')
        }
      }
      return selectionSummary(await tx.sceneAssetSelection.create({
        data: {
          assetId,
          assetVersion: input.version,
          actorId: actor.id,
          sceneTaskId: input.sceneTaskId,
          requestId: input.requestId,
          description: input.description,
        },
      }))
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.sceneAssetSelection.findUnique({ where: key })
      if (existing) return checkReplay(existing, assetId, input)
    }
    throw error
  }
}

export async function listTaskSceneSelections(prisma: PrismaClient, sceneTaskId: string, actor: AuthUser) {
  await checkTaskAccess(prisma, sceneTaskId, actor, false)
  const selections = await prisma.sceneAssetSelection.findMany({
    where: { sceneTaskId, actorId: actor.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: 1,
  })
  return selections.map(selectionSummary)
}

export async function getSceneLibrarySelection(prisma: PrismaClient, config: AppConfig, id: string, actorId: string) {
  const selection = await prisma.sceneAssetSelection.findFirst({ where: { id, actorId }, include: { asset: true } })
  if (!selection) throw notFound('未找到该场景选用记录')
  const metadata = publishedMetadata(selection.asset, selection.assetVersion)
  if (!await readSceneLibraryFile(config.uploadDir, selection.asset, 'scene.spz')) {
    throw conflict('场景文件不可用，请重新选择')
  }
  const thumbnail = await readSceneLibraryFile(config.uploadDir, selection.asset, 'thumbnail')
  return {
    ...selectionSummary(selection),
    scene: describeScene(selection.asset, metadata, Boolean(thumbnail)),
  }
}

export async function getSceneLibraryContent(
  prisma: PrismaClient,
  config: AppConfig,
  id: string,
  version: number,
  resource: 'scene.spz' | 'thumbnail',
) {
  const asset = await prisma.sceneAsset.findUnique({ where: { id } })
  if (!asset) throw notFound('未找到对应的场景资产')
  publishedMetadata(asset, version)
  const file = await readSceneLibraryFile(config.uploadDir, asset, resource)
  if (!file) throw notFound('场景文件不可用，请重新选择')
  return file
}
