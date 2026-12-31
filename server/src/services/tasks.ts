import { readPage, type PageParams } from '../utils/pagination.js'
import {
  Prisma,
  SceneSourceType,
  SceneTaskStatus,
  type PrismaClient,
} from '@prisma/client'
import { isProviderConfigured, type AppConfig } from '../config/env.js'
import { sceneConfigSchema, type SceneTaskCreateInput } from '../schemas/index.js'
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  invalidTransition,
  notFound,
  providerNotConfigured,
} from '../utils/errors.js'
import { createWithCode } from '../utils/codes.js'
import { addActivity, requireLearner } from './activities.js'

const taskRelations = { asset: { select: { id: true, archivedAt: true } } } as const
export type TaskWithAsset = Prisma.SceneTaskGetPayload<{ include: typeof taskRelations }>

export const ACTIVE_SCENE_TASK_STATUSES: SceneTaskStatus[] = ['PENDING', 'QUEUED', 'GENERATING']

const sourceMap = {
  text: SceneSourceType.TEXT,
  image: SceneSourceType.IMAGE,
  script: SceneSourceType.SCRIPT,
} as const

export interface ResolvedTaskRelations {
  learnerId: string | null
  goalId: string | null
  scriptId: string | null
  images: { id: string; name: string; size: number; type: string }[]
  prompt: string
  verbatimPrompt: boolean
  sceneConfig: NonNullable<SceneTaskCreateInput['sceneConfig']>
}

export async function resolveTaskRelations(
  prisma: PrismaClient,
  input: SceneTaskCreateInput,
  actorId: string,
): Promise<ResolvedTaskRelations> {
  let learnerId = input.learnerId ?? null
  let goalId = input.trainingGoalId ?? null
  const scriptId = input.scriptId ?? null
  let { prompt, sceneConfig } = input
  let verbatimPrompt = input.promptMode === 'verbatim'

  if (input.sourceType === 'script' && !scriptId) {
    throw badRequest('基于训练脚本创建场景时必须选择已确认的训练脚本')
  }

  if (scriptId) {
    const script = await prisma.trainingScript.findUnique({ where: { id: scriptId } })
    if (!script) throw notFound('未找到关联的训练脚本')
    if (learnerId && script.learnerId !== learnerId) {
      throw conflict('训练脚本与所选学员不匹配')
    }
    if (script.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'SCRIPT_NOT_CONFIRMED',
        '训练脚本尚未确认，确认后才能创建关联的场景任务',
      )
    }
    learnerId = script.learnerId
    if (goalId && script.goalId !== goalId) {
      throw conflict('训练脚本与所选训练目标不匹配')
    }
    goalId = script.goalId

    if (input.sourceType === 'script') {
      const config = script.sceneConfig as Record<string, unknown> | null
      if (script.source !== 'LEGACY') {
        if (!script.scenePrompt?.trim()) throw conflict('训练脚本内容不可用，请重新生成')
        if (input.imageReferences.length) throw badRequest('该训练脚本无需参考图片')
        if (!verbatimPrompt) prompt = script.scenePrompt
        verbatimPrompt = true
        sceneConfig = sceneConfigSchema.parse({ sceneType: '其他自定义' })
      } else if (!prompt) {
        sceneConfig ??= sceneConfigSchema.parse({
          sceneType: config?.sceneType || '其他自定义',
          theme: config?.theme || undefined,
          complexity: config?.complexity || '适中',
          visualStyle: ['自然柔和'],
          sensoryPrefs: config?.environmentPrefs ?? [],
          keyElements: script.environmentElements,
          avoidElements: config?.avoidElements ?? [],
        })
        prompt = [
          `根据训练脚本“${script.name}”构建${sceneConfig.sceneType}场景。`,
          sceneConfig.theme && `训练主题：${sceneConfig.theme}`,
          script.scenarioSummary && `情境说明：${script.scenarioSummary}`,
          script.environmentElements.length && `关键环境元素：${script.environmentElements.join('、')}`,
          sceneConfig.avoidElements.length && `需要避免：${sceneConfig.avoidElements.join('、')}`,
        ].filter(Boolean).join('\n')
      }
    }
  }

  if (goalId) {
    const goal = await prisma.trainingGoal.findUnique({ where: { id: goalId } })
    if (!goal) throw notFound('未找到关联的训练目标')
    if (goal.status === 'ARCHIVED') throw conflict('关联目标已归档，请更换目标')
    if (learnerId && goal.learnerId !== learnerId) {
      throw conflict('训练目标与所选学员不匹配')
    }
    learnerId = goal.learnerId
  }
  if (learnerId) await requireLearner(prisma, learnerId)

  const imageIds = Array.from(new Set(input.imageReferences.map((item) => item.id)))
  let images: ResolvedTaskRelations['images'] = []
  if (imageIds.length > 0) {
    const files = await prisma.uploadFile.findMany({
      where: { id: { in: imageIds } },
    })
    if (files.length !== imageIds.length) {
      throw badRequest('引用的图片不存在或已被移除，请重新上传')
    }
    for (const file of files) {
      if (file.purpose !== 'SCENE_REFERENCE') {
        throw badRequest('场景参考图必须通过图片上传通道提交')
      }
      if (file.uploadedById !== actorId) {
        throw forbidden('只能引用当前账号上传的图片')
      }
      if (file.purgedAt) {
        throw badRequest('引用的图片已被清理，请重新上传')
      }
      if (!file.mimeType.toLowerCase().startsWith('image/')) {
        throw badRequest('场景参考图必须是图片文件')
      }
    }
    const order = new Map(imageIds.map((id, index) => [id, index]))
    images = files
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      .map((file) => ({
        id: file.id,
        name: file.originalName,
        size: file.size,
        type: file.mimeType,
      }))
  }

  if (input.submit) assertTaskInputs(sourceMap[input.sourceType], prompt, images)

  return {
    learnerId,
    goalId,
    scriptId,
    images,
    prompt,
    verbatimPrompt,
    sceneConfig: sceneConfig ?? sceneConfigSchema.parse({ sceneType: '其他自定义' }),
  }
}

export async function assertSceneProviderAvailable(config: AppConfig): Promise<void> {
  if (!isProviderConfigured(config.sceneProvider)) {
    throw providerNotConfigured('3D 场景生成服务')
  }
}

function assertTaskInputs(sourceType: SceneSourceType, prompt: string, images: unknown) {
  if (sourceType === 'IMAGE' && (!Array.isArray(images) || !images.some(
    (image) => image && typeof image.id === 'string' && image.id.trim(),
  ))) {
    throw badRequest('提交图像场景任务前请先上传参考图片')
  }
  if (sourceType !== 'IMAGE' && !prompt.trim()) {
    throw badRequest('提交场景任务前请填写场景描述')
  }
}

export async function updateDraft(
  prisma: PrismaClient, config: AppConfig, id: string, input: SceneTaskCreateInput, actorId: string,
) {
  const current = await getTask(prisma, id)
  if (current.createdById !== actorId) throw forbidden('只能编辑自己创建的草稿')
  if (current.status !== 'DRAFT' || current.sourceType !== sourceMap[input.sourceType]) {
    throw invalidTransition('只能修改同类型的未提交草稿')
  }
  const linked = await resolveTaskRelations(prisma, input, actorId)
  if (input.submit) await assertSceneProviderAvailable(config)
  return prisma.$transaction(async tx => {
    const changed = await tx.sceneTask.updateMany({
      where: { id, status: 'DRAFT', archivedAt: null, updatedAt: current.updatedAt },
      data: {
        sceneName: input.sceneName, scenePurpose: input.scenePurpose, prompt: linked.prompt,
        verbatimPrompt: linked.verbatimPrompt, sceneConfig: linked.sceneConfig as Prisma.InputJsonValue,
        learnerId: linked.learnerId, trainingGoalId: linked.goalId, scriptId: linked.scriptId,
        imageReferences: linked.images as Prisma.InputJsonValue,
        ...(input.submit ? {
          status: 'PENDING', submittedAt: new Date(), attempts: 1, providerMode: config.sceneProvider.mode,
          isDemo: config.sceneProvider.mode === 'mock',
        } : {}),
      },
    })
    if (!changed.count) throw conflict('草稿已更新，请重新打开')
    await tx.sceneTaskFile.deleteMany({ where: { taskId: id } })
    if (linked.images.length) await tx.sceneTaskFile.createMany({
      data: linked.images.map(image => ({ taskId: id, fileId: image.id })),
    })
    await addActivity(tx, {
      type: 'TASK', actorId, title: input.submit ? '场景任务已提交' : '场景草稿已更新',
      detail: input.sceneName, link: '/scenes/tasks/' + id,
    })
    return tx.sceneTask.findUniqueOrThrow({ where: { id }, include: taskRelations })
  })
}

export async function createTask(
  prisma: PrismaClient,
  config: AppConfig,
  input: SceneTaskCreateInput,
  actorId: string,
) {
  const relations = await resolveTaskRelations(prisma, input, actorId)
  if (input.submit) await assertSceneProviderAvailable(config)

  const providerMode = config.sceneProvider.mode
  const isDemo = providerMode === 'mock'

  return createWithCode(prisma, 'sceneTask', async (tx, code) => {
    const task = await tx.sceneTask.create({
      data: {
        code,
        sourceType: sourceMap[input.sourceType],
        sceneName: input.sceneName,
        scenePurpose: input.scenePurpose,
        prompt: relations.prompt,
        verbatimPrompt: relations.verbatimPrompt,
        learnerId: relations.learnerId,
        trainingGoalId: relations.goalId,
        scriptId: relations.scriptId,
        imageReferences: relations.images as Prisma.InputJsonValue,
        sceneConfig: relations.sceneConfig as Prisma.InputJsonValue,
        status: input.submit ? 'PENDING' : 'DRAFT',
        progress: 0,
        submittedAt: input.submit ? new Date() : null,
        providerMode,
        isDemo,
        attempts: input.submit ? 1 : 0,
        createdById: actorId,
      },
    })
    if (relations.images.length > 0) {
      await tx.sceneTaskFile.createMany({
        data: relations.images.map((image) => ({
          taskId: task.id,
          fileId: image.id,
        })),
        skipDuplicates: true,
      })
    }
    await addActivity(tx, {
      type: 'TASK',
      title: input.submit ? '场景任务已提交' : '场景任务草稿已保存',
      detail: task.sceneName,
      link: `/scenes/tasks/${task.id}`,
      actorId,
    })
    return { ...task, asset: null }
  })
}

export interface TaskListParams extends PageParams {
  ids?: string[]
  q?: string
  status?:
    | 'draft'
    | 'pending'
    | 'queued'
    | 'generating'
    | 'succeeded'
    | 'failed'
    | 'cancelled'
  learnerId?: string
  scriptId?: string
  archivedOnly?: boolean
  sourceType?: 'text' | 'image' | 'script'
}

export async function listTasks(prisma: PrismaClient, params: TaskListParams) {
  const where: Prisma.SceneTaskWhereInput = { archivedAt: params.archivedOnly ? { not: null } : null }
  if (params.ids) where.id = { in: params.ids }
  if (params.status) where.status = params.status.toUpperCase() as SceneTaskStatus
  if (params.learnerId) where.learnerId = params.learnerId
  if (params.scriptId) where.scriptId = params.scriptId
  if (params.sourceType) where.sourceType = sourceMap[params.sourceType]
  if (params.q) {
    where.OR = [
      { sceneName: { contains: params.q, mode: 'insensitive' } },
      { code: { contains: params.q, mode: 'insensitive' } },
      { sourceType: { not: 'SCRIPT' }, prompt: { contains: params.q, mode: 'insensitive' } },
    ]
  }
  return readPage(
    params,
    (range) => prisma.sceneTask.findMany({
      where, include: taskRelations, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => prisma.sceneTask.count({ where }),
  )
}

export async function getTask(prisma: PrismaClient, id: string): Promise<TaskWithAsset> {
  const task = await prisma.sceneTask.findUnique({
    where: { id },
    include: taskRelations,
  })
  if (!task || task.archivedAt) throw notFound('未找到对应的场景任务')
  return task
}

async function transitionTask(
  prisma: PrismaClient,
  config: AppConfig,
  id: string,
  from: SceneTaskStatus[],
  actorId: string,
  title: string,
) {
  await assertSceneProviderAvailable(config)
  const current = await getTask(prisma, id)
  if (!from.includes(current.status) || current.errorCode === 'CANCEL_PENDING' || current.errorCode === 'CANCEL_UNCONFIRMED') {
    throw invalidTransition('当前任务状态无法执行该操作，请刷新后重试')
  }
  if (current.learnerId) await requireLearner(prisma, current.learnerId)
  if (current.trainingGoalId && !await prisma.trainingGoal.count({
    where: { id: current.trainingGoalId, status: { not: 'ARCHIVED' } },
  })) throw conflict('关联目标已归档或不可用，请更换目标')
  assertTaskInputs(current.sourceType, current.prompt, current.imageReferences)
  const providerMode = config.sceneProvider.mode
  const isDemo = providerMode === 'mock'
  const result = await prisma.sceneTask.updateMany({
    where: { id, status: current.status, attempts: current.attempts, archivedAt: null, updatedAt: current.updatedAt },
    data: {
      status: 'PENDING',
      progress: 0,
      submittedAt: new Date(),
      lastProgressAt: null,
      completedAt: null,
      errorCode: null,
      errorMessage: null,
      result: Prisma.DbNull,
      providerJobId: null,
      providerMode,
      isDemo,
      attempts: { increment: 1 },
    },
  })
  if (result.count === 0) {
    throw invalidTransition('任务状态已发生变化，请刷新后重试')
  }
  await addActivity(prisma, {
    type: 'TASK',
    title,
    detail: current.sceneName,
    link: `/scenes/tasks/${current.id}`,
    actorId,
  })
  return getTask(prisma, id)
}

export async function submitTask(
  prisma: PrismaClient,
  config: AppConfig,
  id: string,
  actorId: string,
) {
  return transitionTask(prisma, config, id, ['DRAFT'], actorId, '场景任务已提交')
}

export async function retryTask(
  prisma: PrismaClient,
  config: AppConfig,
  id: string,
  actorId: string,
) {
  return transitionTask(prisma, config, id, ['FAILED', 'CANCELLED'], actorId, '场景任务已重新提交')
}

export async function archiveTask(prisma: PrismaClient, id: string, actorId: string) {
  await prisma.$transaction(async (tx) => {
    const task = await tx.sceneTask.findUnique({ where: { id }, include: taskRelations })
    if (!task) throw notFound('未找到对应的场景任务')
    if (task.archivedAt) return
    if (ACTIVE_SCENE_TASK_STATUSES.includes(task.status) || task.errorCode === 'CANCEL_PENDING') {
      throw invalidTransition('请等待任务结束后再移除记录')
    }
    if (task.asset && !task.asset.archivedAt) {
      throw conflict('请先在资产库移除该任务生成的场景')
    }
    const updated = await tx.sceneTask.updateMany({
      where: {
        id, status: task.status, attempts: task.attempts, archivedAt: null,
        OR: [{ asset: null }, { asset: { archivedAt: { not: null } } }],
      },
      data: { archivedAt: new Date() },
    })
    if (!updated.count) {
      const current = await tx.sceneTask.findUnique({ where: { id }, select: { archivedAt: true } })
      if (current?.archivedAt) return
      throw invalidTransition('任务状态已变化，请刷新后重试')
    }
    await tx.activity.updateMany({
      where: { link: { in: [`/scenes/tasks/${id}`, `/scenes/tasks/${id}/result`] } },
      data: { link: null },
    })
    await addActivity(tx, { type: 'TASK', title: '场景任务记录已移除', detail: task.sceneName, actorId })
  })
}

export async function cancelTask(prisma: PrismaClient, id: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.sceneTask.findUnique({ where: { id }, include: taskRelations })
    if (!task || task.archivedAt) throw notFound('未找到对应的场景任务')
    if (task.status === 'CANCELLED') return task

    const updated = await tx.sceneTask.updateMany({
      where: { id, attempts: task.attempts, status: { in: ACTIVE_SCENE_TASK_STATUSES } },
      data: {
        status: 'CANCELLED',
        completedAt: new Date(),
        errorCode: task.providerMode === 'real' ? 'CANCEL_PENDING' : null,
        errorMessage: task.providerMode === 'real' ? '平台已取消任务，正在通知生成服务停止。' : null,
      },
    })
    if (!updated.count) {
      const current = await tx.sceneTask.findUniqueOrThrow({ where: { id }, include: taskRelations })
      if (current.status === 'CANCELLED' && current.attempts === task.attempts) return current
      throw invalidTransition('任务已结束或状态已变化，请刷新后查看')
    }
    await addActivity(tx, {
      type: 'TASK',
      title: task.providerMode === 'real' ? '已申请停止场景任务' : '场景任务已停止',
      detail: task.sceneName,
      link: `/scenes/tasks/${id}`,
      actorId,
    })
    return tx.sceneTask.findUniqueOrThrow({ where: { id }, include: taskRelations })
  })
}

export async function restoreTask(prisma: PrismaClient, id: string, actorId: string) {
  return prisma.$transaction(async tx => {
    const changed = await tx.sceneTask.updateMany({ where: { id, archivedAt: { not: null } }, data: { archivedAt: null } })
    const task = await tx.sceneTask.findUnique({ where: { id }, include: taskRelations })
    if (!task) throw notFound('未找到对应的场景任务')
    if (changed.count) await addActivity(tx, {
      type: 'TASK', actorId, title: '场景任务已恢复', detail: task.sceneName, link: '/scenes/tasks/' + id,
    })
    return task
  })
}
