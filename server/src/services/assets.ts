import { readPage, type PageParams } from '../utils/pagination.js'
import { Prisma, type PrismaClient } from '@prisma/client'
import type { AssetUpdateInput } from '../schemas/index.js'
import { notFound } from '../utils/errors.js'
import { addActivity } from './activities.js'

export interface AssetListParams extends PageParams {
  q?: string
  learnerId?: string
  scriptId?: string
  taskId?: string
  includeArchived?: boolean
}

export async function listAssets(prisma: PrismaClient, params: AssetListParams) {
  const where: Prisma.SceneAssetWhereInput = {}
  if (!params.includeArchived) where.archivedAt = null
  if (params.learnerId) where.learnerId = params.learnerId
  if (params.scriptId) where.scriptId = params.scriptId
  if (params.taskId) where.taskId = params.taskId
  if (params.q) {
    where.OR = [
      { name: { contains: params.q, mode: 'insensitive' } },
      { sceneType: { contains: params.q, mode: 'insensitive' } },
      { description: { contains: params.q, mode: 'insensitive' } },
    ]
  }
  return readPage(
    params,
    (range) => prisma.sceneAsset.findMany({
      omit: { libraryDraft: true, libraryMetadata: true },
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => prisma.sceneAsset.count({ where }),
  )
}

export async function getAsset(prisma: PrismaClient, id: string) {
  const asset = await prisma.sceneAsset.findUnique({
    where: { id },
  })
  if (!asset) throw notFound('未找到对应的场景资产')
  return asset
}

export async function getAssetByTask(prisma: PrismaClient, taskId: string) {
  const asset = await prisma.sceneAsset.findUnique({
    where: { taskId },
  })
  if (!asset) throw notFound('该任务尚未生成场景资产')
  return asset
}

export async function updateAsset(
  prisma: PrismaClient,
  id: string,
  input: AssetUpdateInput,
  actorId: string,
) {
  await getAsset(prisma, id)
  return prisma.$transaction(async (tx) => {
    const asset = await tx.sceneAsset.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.representation !== undefined
          ? { representation: input.representation }
          : {}),
        ...(input.planJson !== undefined
          ? {
              planJson:
                input.planJson === null
                  ? Prisma.JsonNull
                  : (input.planJson as Prisma.InputJsonValue),
            }
          : {}),
      },
    })
    await addActivity(tx, {
      type: 'ASSET',
      title: '场景资产已更新',
      detail: asset.name,
      link: `/assets/${asset.id}`,
      actorId,
    })
    return asset
  })
}

export async function archiveAsset(
  prisma: PrismaClient,
  id: string,
  actorId: string,
) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.sceneAsset.updateMany({
      where: { id, archivedAt: null },
      data: { archivedAt: new Date(), libraryStatus: 'WITHDRAWN' },
    })
    const asset = await tx.sceneAsset.findUnique({
      where: { id },
    })
    if (!asset) throw notFound('未找到对应的场景资产')
    if (count) {
      await tx.activity.updateMany({ where: { link: `/assets/${id}` }, data: { link: null } })
      await addActivity(tx, { type: 'ASSET', title: '场景资产已移除', detail: asset.name, actorId })
    }
    return asset
  })
}
