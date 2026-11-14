import { Prisma, type PrismaClient, type SceneTask } from '@prisma/client'
import type { AppConfig } from '../config/env.js'
import { SCENE_ELEMENT_VOCAB } from '../config/fusionConfig.js'
import type {
  Providers,
  SceneJobRequest,
  SceneJobState,
  ScriptStepContent,
} from '../providers/index.js'
import { AppError } from '../utils/errors.js'
import { prefetchPreview } from './scenePreviewCache.js'
import { createSignedContentUrl } from './uploads.js'

export interface RunnerLogger {
  info: (payload: unknown, message?: string) => void
  warn: (payload: unknown, message?: string) => void
  error: (payload: unknown, message?: string) => void
}

const ACTIVE_STATUSES = ['QUEUED', 'GENERATING'] as const

/** 单 tick 内同时进行的 provider 调用上限（submit / poll 各自独立计数）。 */
const SUBMIT_CONCURRENCY = 5
const POLL_CONCURRENCY = 5
/** 瞬态错误退避上限：1s → 2s → 4s … 封顶 60s，避免持续锤已故障的 provider。 */
const MAX_RETRY_DELAY_MS = 60_000

export interface RetryTracker {
  /** 任务是否已到达可重试时刻（无记录视为可立即执行）。 */
  ready(taskId: string): boolean
  /** 记录一次瞬态失败，按指数退避推迟下次尝试。 */
  recordFailure(taskId: string): void
  /** provider 恢复响应或任务进入终态时清除退避。 */
  clear(taskId: string): void
  /** 仅保留仍在活动队列中的任务记录。 */
  retain(taskIds: Iterable<string>): void
}

/**
 * 进程内退避状态（单机部署无需落库；重启后重新从基础间隔开始即可）。
 * baseDelayMs 取轮询间隔：首次失败后等待 2×base，随后翻倍直至封顶。
 */
export function createRetryTracker(
  baseDelayMs: number,
  maxDelayMs: number = MAX_RETRY_DELAY_MS,
): RetryTracker {
  const entries = new Map<string, { nextRetryAt: number; delayMs: number }>()
  return {
    ready(taskId) {
      const entry = entries.get(taskId)
      return !entry || Date.now() >= entry.nextRetryAt
    },
    recordFailure(taskId) {
      const delayMs = Math.min((entries.get(taskId)?.delayMs ?? baseDelayMs) * 2, maxDelayMs)
      entries.set(taskId, { nextRetryAt: Date.now() + delayMs, delayMs })
    },
    clear(taskId) {
      entries.delete(taskId)
    },
    retain(taskIds) {
      const keep = new Set(taskIds)
      for (const taskId of entries.keys()) {
        if (!keep.has(taskId)) entries.delete(taskId)
      }
    },
  }
}

/** 固定大小的并发池：按序领取任务，任一 worker 出错不影响其余任务。 */
async function mapWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      await worker(items[index])
    }
  })
  await Promise.all(lanes)
}

const SOURCE_LABELS: Record<string, string> = {
  TEXT: '文本描述',
  IMAGE: '图像上传',
  SCRIPT: '训练脚本',
}

function toStoredImages(task: SceneTask): { id: string }[] {
  const value = task.imageReferences
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is { id: string } => Boolean(item && typeof item === 'object' && 'id' in item))
    .map((item) => ({ id: String(item.id) }))
}

/**
 * script 存在且 sceneConfig 缺字段时，从 script.environmentElements /
 * script.sceneConfig / 画像 fusionSnapshot 兜底合并。注入词必须来自
 * SCENE_ELEMENT_VOCAB，否则会被适配器 backends.py 静默丢弃。
 */
async function enrichSceneConfig(
  prisma: PrismaClient,
  base: Record<string, unknown>,
  script: {
    learnerId: string
    environmentElements: unknown
    sceneConfig: Prisma.JsonValue
  },
): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = { ...base }
  const stored = (script.sceneConfig ?? {}) as Record<string, unknown>
  const strings = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : []
  const scriptElements = strings(script.environmentElements)
  const storedPrefs = strings(stored.environmentPrefs)
  const storedAvoids = strings(stored.avoidElements)

  let fusionFocus: string[] = []
  try {
    const profile = await prisma.abilityProfile.findFirst({
      where: { learnerId: script.learnerId },
      orderBy: { createdAt: 'desc' },
    })
    const snapshot = profile?.fusionSnapshot as
      | { dimensions?: Array<{ key: string; score: number }> }
      | null
      | undefined
    if (snapshot?.dimensions) {
      fusionFocus = [...snapshot.dimensions]
        .sort((a, b) => a.score - b.score)
        .slice(0, 3)
        .map((dimension) => dimension.key)
    }
  } catch {
    // 融合快照未就绪时仍能基于脚本兜底
    fusionFocus = []
  }

  const vocab = SCENE_ELEMENT_VOCAB
  const pick = (allowed: readonly string[], values: string[]): string[] => {
    const set = new Set<string>(allowed)
    return Array.from(new Set(values.filter((value) => set.has(value))))
  }
  const fill = (
    key: string,
    allowed: readonly string[],
    derived: string[],
    fallback: string[],
  ) => {
    if (strings(base[key]).length > 0) return
    result[key] = pick(allowed, derived.length > 0 ? derived : fallback)
  }

  // 兜底词必须来自 SCENE_ELEMENT_VOCAB（backends.py 词表），否则会被静默丢弃
  const keyFallback: string[] = [...vocab.keyElements.slice(0, 3)]
  if (
    fusionFocus.some((key) =>
      ['attention', 'executiveFunction', 'cognition', 'learning', 'dailyLiving'].includes(key),
    )
  ) {
    keyFallback.push('白板')
  }
  if (fusionFocus.some((key) => ['peerPlay', 'social'].includes(key))) {
    keyFallback.push('桌子')
  }
  const sensoryFallback: string[] = [...vocab.sensoryPrefs.slice(0, 2)]
  if (
    fusionFocus.some((key) =>
      ['attention', 'sensoryPerception', 'emotion'].includes(key),
    )
  ) {
    sensoryFallback.push('减少视觉干扰')
  }
  const avoidFallback: string[] = [...vocab.avoidElements.slice(0, 1)]
  if (
    fusionFocus.some((key) => ['adaptation', 'attention', 'emotion'].includes(key))
  ) {
    avoidFallback.push('杂乱的物品')
  }

  fill('keyElements', vocab.keyElements, pick(vocab.keyElements, scriptElements), keyFallback)
  fill('visualStyle', vocab.visualStyle, [], [vocab.visualStyle[0]])
  fill('sensoryPrefs', vocab.sensoryPrefs, pick(vocab.sensoryPrefs, storedPrefs), sensoryFallback)
  fill('avoidElements', vocab.avoidElements, pick(vocab.avoidElements, storedAvoids), avoidFallback)
  return result
}

async function buildJobRequest(
  prisma: PrismaClient,
  config: AppConfig,
  task: SceneTask,
): Promise<SceneJobRequest> {
  const learner = task.learnerId
    ? await prisma.learner.findUnique({ where: { id: task.learnerId } })
    : null
  const script = task.scriptId
    ? await prisma.trainingScript.findUnique({ where: { id: task.scriptId } })
    : null

  const baseConfig = (task.sceneConfig ?? {}) as Record<string, unknown>
  let sceneConfig = baseConfig
  if (script) {
    try {
      sceneConfig = await enrichSceneConfig(prisma, baseConfig, {
        learnerId: script.learnerId,
        environmentElements: script.environmentElements,
        sceneConfig: script.sceneConfig,
      })
    } catch {
      // 兜底失败不阻断既有任务提交
      sceneConfig = baseConfig
    }
  }

  return {
    taskId: task.id,
    attempt: task.attempts > 0 ? task.attempts : 1,
    sourceType: task.sourceType.toLowerCase() as 'text' | 'image' | 'script',
    sceneName: task.sceneName,
    scenePurpose: task.scenePurpose,
    prompt: task.prompt,
    sceneConfig,
    imageUrls: toStoredImages(task).map((image) =>
      createSignedContentUrl(config, image.id),
    ),
    learner: learner
      ? {
          id: learner.id,
          name: learner.name,
          nickname: learner.nickname,
          ageGroup: learner.ageGroup,
          traits: learner.traits,
          interests: learner.interests,
          communicationStyle: learner.communicationStyle,
          promptPreference: learner.promptPreference,
          environmentNotes: learner.environmentNotes,
        }
      : undefined,
    script: script
      ? {
          id: script.id,
          name: script.name,
          objective: script.objective,
          scenarioSummary: script.scenarioSummary,
          steps: script.steps as unknown as ScriptStepContent[],
        }
      : undefined,
  }
}

function errorDetails(error: unknown): { code: string; message: string } {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message }
  }
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    'message' in error &&
    typeof error.code === 'string' &&
    typeof error.message === 'string'
  ) {
    return { code: error.code, message: error.message }
  }
  return {
    code: 'PROVIDER_ERROR',
    message: error instanceof Error ? error.message : '生成服务调用失败',
  }
}

function isTransientProviderError(error: unknown): boolean {
  return (
    error instanceof AppError &&
    (error.code === 'PROVIDER_ERROR' || error.code === 'PROVIDER_TIMEOUT')
  )
}

function assertWithinTotalTimeout(
  task: SceneTask,
  config: AppConfig,
): void {
  const startedAt = task.submittedAt ?? task.createdAt
  if (Date.now() - startedAt.getTime() > config.sceneTaskTimeoutMs) {
    throw new AppError(
      504,
      'TASK_TIMEOUT',
      `场景任务超过总时长上限（${Math.round(config.sceneTaskTimeoutMs / 60000)} 分钟），请重试`,
    )
  }
}

async function failTask(
  prisma: PrismaClient,
  task: SceneTask,
  error: unknown,
  logger: RunnerLogger,
): Promise<void> {
  const detail = errorDetails(error)
  const updated = await prisma.sceneTask.updateMany({
    where: { id: task.id, status: { in: ['PENDING', ...ACTIVE_STATUSES] } },
    data: {
      status: 'FAILED',
      completedAt: new Date(),
      errorCode: detail.code,
      errorMessage: detail.message,
    },
  })
  if (updated.count > 0) {
    await prisma.activity.create({
      data: {
        type: 'TASK',
        title: '场景任务失败',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
        actorId: task.createdById,
      },
    })
    logger.warn(
      { taskId: task.id, code: detail.code, message: detail.message },
      'scene task failed',
    )
  }
}

async function finishTask(
  prisma: PrismaClient,
  task: SceneTask,
  state: SceneJobState,
  logger: RunnerLogger,
  config: AppConfig,
): Promise<void> {
  const now = new Date()
  const result = state.result
  const previewSeed = result?.previewSeed ?? `${task.id}:${task.sceneName}`
  const isDemo = task.isDemo
  const resultPayload = {
    previewSeed,
    resolution: result?.resolution ?? (isDemo ? '2048 × 1280' : '未提供'),
    previewUrl: result?.previewUrl,
    sceneFileUrl: result?.sceneFileUrl,
    modelUrl: result?.modelUrl,
    sceneUrl: result?.sceneUrl,
    notes:
      result?.notes ??
      (isDemo
        ? '由后端内置 Provider 生成的场景结果。'
        : '由外部 3D 场景生成服务返回的结果。'),
    isDemo,
  } satisfies Prisma.InputJsonObject

  await prisma.$transaction(async (tx) => {
    const updated = await tx.sceneTask.updateMany({
      where: { id: task.id, status: { in: [...ACTIVE_STATUSES] } },
      data: {
        status: 'SUCCEEDED',
        progress: 100,
        completedAt: now,
        errorCode: null,
        errorMessage: null,
        result: resultPayload,
      },
    })
    if (updated.count === 0) return

    const taskWithFiles = await tx.sceneTask.findUniqueOrThrow({
      where: { id: task.id },
      include: { files: true },
    })
    const sceneConfig = (taskWithFiles.sceneConfig ?? {}) as { sceneType?: string }
    const sceneType = sceneConfig.sceneType ?? '自定义场景'
    const tags = [
      sceneType,
      SOURCE_LABELS[taskWithFiles.sourceType] ?? '场景任务',
      isDemo ? '演示场景' : '真实生成',
    ].filter(Boolean)

    await tx.sceneAsset.upsert({
      where: { taskId: task.id },
      create: {
        taskId: task.id,
        name: taskWithFiles.sceneName,
        sceneType,
        description:
          taskWithFiles.scenePurpose || taskWithFiles.prompt.slice(0, 90) || taskWithFiles.sceneName,
        learnerId: taskWithFiles.learnerId,
        trainingGoalId: taskWithFiles.trainingGoalId,
        scriptId: taskWithFiles.scriptId,
        sourceType: taskWithFiles.sourceType,
        tags,
        previewSeed,
        previewFileId: taskWithFiles.files[0]?.fileId ?? null,
        previewUrl: result?.previewUrl ?? null,
        sceneFileUrl: result?.sceneFileUrl ?? result?.modelUrl ?? null,
        sceneUrl: result?.sceneUrl ?? null,
        isDemo,
        note: isDemo
          ? '由内置 Provider 生成的场景资产。'
          : '由 3D 场景生成服务创建的场景资产。',
        createdById: taskWithFiles.createdById,
      },
      update: {
        previewSeed,
        previewUrl: result?.previewUrl ?? null,
        sceneFileUrl: result?.sceneFileUrl ?? result?.modelUrl ?? null,
        sceneUrl: result?.sceneUrl ?? null,
      },
    })

    await tx.activity.create({
      data: {
        type: 'TASK',
        title: isDemo ? '场景任务生成成功' : '场景任务生成成功',
        detail: taskWithFiles.sceneName,
        link: `/scenes/tasks/${taskWithFiles.id}`,
        actorId: taskWithFiles.createdById,
      },
    })
  })

  logger.info({ taskId: task.id }, 'scene task succeeded')

  // 生成服务随时可能关机，成功当刻就把预览图抓到本地，保证之后离线也能查看。
  // 这里不阻塞轮询循环：缓存只是增强，失败也不影响任务结果。
  if (!isDemo && result?.previewUrl) {
    // 同时缓存缩略图与原始全景：卡片封面用 preview.png，全景查看器用同级的 panorama.png
    const targets = [result.previewUrl]
    const panorama = result.previewUrl.replace(/\/preview\.png(?=$|\?)/, '/panorama.png')
    if (panorama !== result.previewUrl) targets.push(panorama)
    void Promise.all(targets.map((url) => prefetchPreview(config, url))).then((cached) => {
      logger.info({ taskId: task.id, cached }, 'scene preview cached locally')
    })
  }
}

async function processPending(
  prisma: PrismaClient,
  config: AppConfig,
  providers: Providers,
  logger: RunnerLogger,
  retry: RetryTracker,
): Promise<void> {
  const pending = await prisma.sceneTask.findMany({
    where: { status: 'PENDING' },
    orderBy: { submittedAt: 'asc' },
    take: 20,
  })

  await mapWithConcurrency(pending, SUBMIT_CONCURRENCY, async (task) => {
    if (!retry.ready(task.id)) return
    try {
      assertWithinTotalTimeout(task, config)
      if (task.providerMode !== providers.scene.mode) {
        throw new AppError(
          502,
          'PROVIDER_MODE_CHANGED',
          '生成服务模式已变更，请重新提交该任务',
        )
      }
      const request = await buildJobRequest(prisma, config, task)
      // 注意：submit 成功后才写 QUEUED，两步之间崩溃会在重启后重复提交。
      // 单机部署不引入分布式认领，幂等性依赖 provider 侧的 Idempotency-Key
      // （见 providers/real.ts submit），此处保持先提交后落库的顺序。
      const submission = await providers.scene.submit(request)
      const updated = await prisma.sceneTask.updateMany({
        where: { id: task.id, status: 'PENDING' },
        data: {
          status: 'QUEUED',
          progress: 5,
          providerJobId: submission.jobId,
        },
      })
      retry.clear(task.id)
      if (updated.count > 0) {
        logger.info({ taskId: task.id }, 'scene task queued at provider')
      }
    } catch (error) {
      if (isTransientProviderError(error)) {
        retry.recordFailure(task.id)
        logger.warn({ taskId: task.id, err: error }, 'scene task submit transient error; will retry with backoff')
        return
      }
      retry.clear(task.id)
      await failTask(prisma, task, error, logger)
    }
  })
}

async function pollOneTask(
  prisma: PrismaClient,
  config: AppConfig,
  providers: Providers,
  logger: RunnerLogger,
  retry: RetryTracker,
  task: SceneTask,
): Promise<void> {
  if (!retry.ready(task.id)) return
  try {
    assertWithinTotalTimeout(task, config)
    if (task.providerMode !== providers.scene.mode) {
      throw new AppError(
        502,
        'PROVIDER_MODE_CHANGED',
        '生成服务模式已变更，请重新提交该任务',
      )
    }
    if (!task.providerJobId) {
      throw new AppError(502, 'PROVIDER_ERROR', '任务缺少生成服务作业编号，请重新提交')
    }

    const state = await providers.scene.poll({
      jobId: task.providerJobId,
      submittedAt: task.submittedAt ?? task.updatedAt,
      now: new Date(),
    })

    if (state.status === 'succeeded') {
      retry.clear(task.id)
      await finishTask(prisma, task, state, logger, config)
      return
    }
    if (state.status === 'failed') {
      retry.clear(task.id)
      await failTask(prisma, task, state.error ?? {
        code: 'PROVIDER_JOB_FAILED',
        message: '生成服务报告任务失败',
      }, logger)
      return
    }

    // provider 有响应即视为恢复健康，重置退避。
    retry.clear(task.id)
    const nextStatus =
      state.status === 'generating' ? 'GENERATING' : task.status
    if (task.status === 'GENERATING' && state.status === 'queued') {
      return
    }
    await prisma.sceneTask.updateMany({
      where: { id: task.id, status: { in: [...ACTIVE_STATUSES] } },
      data: {
        status: nextStatus,
        progress: Math.max(task.progress, Math.min(99, state.progress)),
      },
    })
  } catch (error) {
    if (isTransientProviderError(error)) {
      retry.recordFailure(task.id)
      logger.warn({ taskId: task.id, err: error }, 'scene task poll transient error; keeping task active with backoff')
      return
    }
    retry.clear(task.id)
    await failTask(prisma, task, error, logger)
  }
}

async function pollActive(
  prisma: PrismaClient,
  config: AppConfig,
  providers: Providers,
  logger: RunnerLogger,
  retry: RetryTracker,
): Promise<void> {
  const active = await prisma.sceneTask.findMany({
    where: { status: { in: [...ACTIVE_STATUSES] } },
    orderBy: { updatedAt: 'asc' },
    take: 50,
  })

  // 有限并发：单个 poll 最长 PROVIDER_TIMEOUT_MS，串行会让其余任务饥饿。
  await mapWithConcurrency(active, POLL_CONCURRENCY, (task) =>
    pollOneTask(prisma, config, providers, logger, retry, task),
  )
}

export async function runTaskTick(
  prisma: PrismaClient,
  config: AppConfig,
  providers: Providers,
  logger: RunnerLogger,
  retry: RetryTracker = createRetryTracker(config.taskPollIntervalMs),
): Promise<void> {
  await processPending(prisma, config, providers, logger, retry)
  await pollActive(prisma, config, providers, logger, retry)
  // 清理已不在活动队列中的退避记录，避免 Map 随时间累积。
  const alive = await prisma.sceneTask.findMany({
    where: { status: { in: ['PENDING', ...ACTIVE_STATUSES] } },
    select: { id: true },
  })
  retry.retain(alive.map((task) => task.id))
}

/**
 * 单实例假设：本 Runner 面向单机桌面部署（同一进程内 setInterval 调度），
 * 不做分布式任务认领；多实例部署前必须先引入行级认领或 advisory lock。
 * stop 返回 Promise：调用方（app.ts onClose）须先 await 在途 tick 结束，
 * 再断开 Prisma 连接，否则在途查询会因连接关闭而报错。
 */
export function startTaskRunner(
  prisma: PrismaClient,
  config: AppConfig,
  providers: Providers,
  logger: RunnerLogger,
): () => Promise<void> {
  const retry = createRetryTracker(config.taskPollIntervalMs)
  let inFlight: Promise<void> | null = null
  const launch = () => {
    if (inFlight) return
    inFlight = (async () => {
      try {
        await runTaskTick(prisma, config, providers, logger, retry)
      } catch (error) {
        logger.error({ error }, 'scene task runner tick failed')
      }
    })().finally(() => {
      inFlight = null
    })
  }

  launch()
  const timer = setInterval(launch, config.taskPollIntervalMs)
  timer.unref()
  return async () => {
    clearInterval(timer)
    if (inFlight) await inFlight
  }
}
