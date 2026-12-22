import { focusDimensions, readCurrentFusion } from './fusion.js'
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
import { referenceUploadConfigured, uploadReferenceImages } from './referenceUploads.js'
import { generatedSceneAssetName } from '../utils/sceneAssetName.js'
import { prefetchPreview } from './scenePreviewCache.js'
import { createSignedContentUrl } from './uploads.js'
import { ACTIVE_SCENE_TASK_STATUSES } from './tasks.js'

export interface RunnerLogger {
  info: (payload: unknown, message?: string) => void
  warn: (payload: unknown, message?: string) => void
  error: (payload: unknown, message?: string) => void
}

/** 单 tick 内同时进行的 provider 调用上限（submit / poll 各自独立计数）。 */
const SUBMIT_CONCURRENCY = 5
const POLL_CONCURRENCY = 5
/** 瞬态错误退避上限：1s → 2s → 4s … 封顶 60s，避免持续锤已故障的 provider。 */
const MAX_RETRY_DELAY_MS = 60_000

export interface RetryTracker {
  /** 任务是否已到达可重试时刻（无记录视为可立即执行）。 */
  ready(taskId: string): boolean
  deferred(): string[]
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
    deferred() {
      const now = Date.now()
      return [...entries].filter(([, entry]) => entry.nextRetryAt > now).map(([id]) => id)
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
  const failures: unknown[] = []
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      try {
        await worker(items[index])
      } catch (error) {
        failures.push(error)
      }
    }
  })
  await Promise.all(lanes)
  if (failures.length) throw failures[0]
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
    const snapshot = readCurrentFusion(profile?.fusionSnapshot)
    if (snapshot) fusionFocus = focusDimensions(snapshot)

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
  const learner = !task.verbatimPrompt && task.learnerId
    ? await prisma.learner.findUnique({ where: { id: task.learnerId } })
    : null
  const script = !task.verbatimPrompt && task.scriptId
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

  const storedImages = toStoredImages(task)
  if (task.sourceType === 'IMAGE' && storedImages.length === 0) {
    throw new AppError(400, 'REFERENCE_MISSING', '图像场景缺少参考图，请重新上传后创建任务。')
  }
  if (task.sourceType !== 'IMAGE' && !task.prompt.trim()) {
    throw new AppError(400, 'SCENE_PROMPT_MISSING', '场景描述缺失，请补充描述后创建任务。')
  }
  const uploadedImages =
    task.providerMode === 'real' && referenceUploadConfigured(config) && storedImages.length > 0
      ? await uploadReferenceImages(
          prisma,
          config,
          storedImages.map((image) => image.id),
        )
      : undefined
  const references = uploadedImages ?? storedImages.map((image) => createSignedContentUrl(config, image.id))
  const imageUrls = references.filter((reference) => /^https?:\/\//i.test(reference))
  const uploadIds = references.filter((reference) => !/^https?:\/\//i.test(reference))

  return {
    taskId: task.id,
    attempt: task.attempts > 0 ? task.attempts : 1,
    sourceType: task.sourceType.toLowerCase() as 'text' | 'image' | 'script',
    sceneName: task.sceneName,
    scenePurpose: task.scenePurpose,
    prompt: task.prompt,
    promptMode: task.verbatimPrompt ? 'verbatim' : undefined,
    sceneConfig,
    imageUrls,
    uploadIds: uploadIds.length ? uploadIds : undefined,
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

const jobFailureMessages: Record<string, string> = {
  PROVIDER_JOB_FAILED: '生成服务报告作业失败，请联系管理员查看生成节点日志。',
  ADAPTER_RESTARTED: '生成服务已重启，本次作业中断，请重新生成。',
  JOB_NOT_FOUND: '生成服务找不到该作业，作业记录可能已丢失，请重新生成。',
  PROVIDER_JOB_CANCELLED: '生成服务取消了本次作业，可以重新生成。',
  ASSET_FETCH_FAILED: '生成服务无法读取参考图，请检查图片链接是否可访问，或重新上传。',
  MODEL_CONFIG_ERROR: '生成节点的模型配置或依赖缺失，请联系管理员检查生成服务。',
  INTERNAL_ERROR: '生成节点配置异常，请联系管理员检查生成服务。',
  MODEL_MEMORY_EXHAUSTED: '生成节点显存不足，请等待资源释放或降低场景复杂度后重试。',
  PANORAMA_TIMEOUT: '全景图生成超时，请简化场景描述或稍后重试。',
  PANORAMA_FAILED: '全景图生成失败，请检查参考图或联系管理员查看生成节点日志。',
  SCENE_RECONSTRUCTION_TIMEOUT: '3D 场景重建超时，请降低场景复杂度或稍后重试。',
  SCENE_RECONSTRUCTION_FAILED: '3D 场景重建失败，请联系管理员查看生成节点日志。',
  RESULT_MISSING: '生成服务未返回可用的场景文件，请重新生成。',
  RESULT_DOWNLOAD_FAILED: '生成服务未能下载或保存场景文件，请稍后重试。',
  RESULT_STORAGE_FULL: '生成节点的磁盘空间不足，请联系管理员检查存储空间。',
  RESULT_WRITE_FAILED: '生成节点无法写入场景文件，请联系管理员检查存储目录权限。',
  UPSTREAM_REJECTED: '模型服务拒绝了生成请求，请检查场景描述、参考图或服务配置。',
  UPSTREAM_FAILED: '模型服务报告作业失败，请联系管理员查看生成节点日志。',
  UPSTREAM_UNREACHABLE: '生成节点无法连接模型服务，请联系管理员检查网络。',
  TIMEOUT: '生成节点处理超时，请降低场景复杂度或稍后重试。',
}

function errorDetails(error: unknown): { code: string; message: string } {
  if (error instanceof AppError) {
    if (error.code === 'PROVIDER_ERROR') {
      return { code: error.code, message: '生成服务暂时不可用，请检查网络与服务运行状态。' }
    }
    return { code: error.code, message: error.message }
  }
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    const message = Object.hasOwn(jobFailureMessages, error.code) ? jobFailureMessages[error.code] : undefined
    if (message) return { code: error.code, message }
  }
  return {
    code: 'TASK_PROCESSING_FAILED',
    message: '处理任务或保存场景结果时发生错误，请联系管理员查看服务日志。',
  }
}

function isTransientProviderError(error: unknown): boolean {
  return (
    error instanceof AppError &&
    ['PROVIDER_ERROR', 'PROVIDER_TIMEOUT', 'SCENE_NETWORK_ERROR', 'SCENE_RATE_LIMITED',
      'SCENE_SERVICE_UNAVAILABLE', 'REFERENCE_UPLOAD_UNAVAILABLE'].includes(error.code)
  )
}

function assertWithinTimeout(task: SceneTask, config: AppConfig): void {
  const startedAt = task.submittedAt ?? task.createdAt
  const elapsed = Date.now() - startedAt.getTime()
  const referenceBudget = referenceUploadConfigured(config)
    ? toStoredImages(task).length * config.sceneReferenceUploadTimeoutMs
    : 0
  const submitLimit = Math.max(120_000, referenceBudget + config.sceneProvider.timeoutMs + config.taskPollIntervalMs * 2)
  const totalExpired = elapsed >= config.sceneTaskTimeoutMs
  const submitExpired = task.status === 'PENDING' && elapsed >= submitLimit
  if (!totalExpired && !submitExpired) return

  const reason = task.errorMessage ?? {
    PENDING: '未收到生成服务的接单确认，请检查生成服务连接后重试。',
    QUEUED: '生成服务排队过久，未开始生成，请稍后重试。',
    GENERATING: '生成服务未在时限内完成场景，请简化场景或稍后重试。',
  }[task.status as 'PENDING' | 'QUEUED' | 'GENERATING']
  throw new AppError(
    504,
    totalExpired ? 'TASK_TIMEOUT' : 'TASK_SUBMIT_TIMEOUT',
    `${task.status === 'PENDING' ? '提交超时' : '任务超时'}。${reason}`,
  )
}

function attemptWhere(task: SceneTask) {
  return { id: task.id, attempts: task.attempts, status: task.status }
}

async function recordTransientError(
  prisma: PrismaClient, task: SceneTask, error: unknown, logger: RunnerLogger, retry: RetryTracker,
) {
  retry.recordFailure(task.id)
  const detail = errorDetails(error)
  logger.warn({ taskId: task.id, code: detail.code }, 'scene task will retry')
  if (detail.code === task.errorCode && detail.message === task.errorMessage) return
  await prisma.sceneTask.updateMany({
    where: attemptWhere(task),
    data: { lastProgressAt: task.lastProgressAt ?? task.updatedAt, errorCode: detail.code, errorMessage: detail.message },
  })
}

async function failTask(
  prisma: PrismaClient,
  task: SceneTask,
  error: unknown,
  logger: RunnerLogger,
): Promise<void> {
  const detail = errorDetails(error)
  const failed = await prisma.$transaction(async (tx) => {
    const updated = await tx.sceneTask.updateMany({
      where: attemptWhere(task),
      data: {
        status: 'FAILED',
        progress: task.status === 'PENDING' ? 0 : task.progress,
        completedAt: new Date(),
        errorCode: detail.code,
        errorMessage: detail.message,
      },
    })
    if (!updated.count) return false
    await tx.activity.create({
      data: {
        type: 'TASK',
        title: '场景任务失败',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
        actorId: task.createdById,
      },
    })
    return true
  })
  if (failed) {
    logger.warn({
      taskId: task.id,
      code: detail.code,
      cause: error instanceof Error && !(error instanceof AppError) ? error.name : undefined,
    }, 'scene task failed')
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
  const scriptTask = task.sourceType === 'SCRIPT'
  const previewSeed = (!scriptTask && result?.previewSeed) || `${task.id}:${task.sceneName}`
  const isDemo = task.isDemo
  const resultPayload = {
    previewSeed,
    resolution: ((!scriptTask || result?.panoramaUrl) && result?.resolution) || (isDemo ? '2048 × 1280' : '未提供'),
    previewUrl: result?.previewUrl,
    panoramaUrl: result?.panoramaUrl,
    sceneFileUrl: result?.sceneFileUrl,
    modelUrl: result?.modelUrl,
    sceneUrl: result?.sceneUrl,
    notes:
      (!scriptTask && result?.notes) ||
      (isDemo
        ? '由后端内置 Provider 生成的场景结果。'
        : '由外部 3D 场景生成服务返回的结果。'),
    isDemo,
  } satisfies Prisma.InputJsonObject

  const finished = await prisma.$transaction(async (tx) => {
    const updated = await tx.sceneTask.updateMany({
      where: attemptWhere(task),
      data: {
        status: 'SUCCEEDED',
        progress: 100,
        completedAt: now,
        errorCode: null,
        errorMessage: null,
        result: resultPayload,
      },
    })
    if (updated.count === 0) return false

    const taskWithFiles = await tx.sceneTask.findUniqueOrThrow({
      where: { id: task.id },
      include: { files: true },
    })
    const sceneConfig = (taskWithFiles.sceneConfig ?? {}) as { sceneType?: string; keyElements?: unknown }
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
        name: generatedSceneAssetName({
          prompt: taskWithFiles.prompt,
          sceneType,
          sceneName: taskWithFiles.sceneName,
          keyElements: sceneConfig.keyElements,
        }),
        sceneType,
        description:
          taskWithFiles.scenePurpose ||
          (taskWithFiles.sourceType !== 'SCRIPT' && taskWithFiles.prompt.slice(0, 90)) ||
          taskWithFiles.sceneName,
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
        title: '场景任务生成成功',
        detail: taskWithFiles.sceneName,
        link: `/scenes/tasks/${taskWithFiles.id}`,
        actorId: taskWithFiles.createdById,
      },
    })
    return true
  })

  if (!finished) return
  logger.info({ taskId: task.id }, 'scene task succeeded')

  // 生成服务随时可能关机，成功当刻就把预览图抓到本地，保证之后离线也能查看。
  // 这里不阻塞轮询循环：缓存只是增强，失败也不影响任务结果。
  if (!isDemo && (result?.previewUrl || result?.panoramaUrl)) {
    const panorama = result.panoramaUrl ?? result.previewUrl?.replace(/\/preview\.png(?=$|\?)/, '/panorama.png')
    const targets = new Set([result.previewUrl, panorama].filter((url): url is string => Boolean(url)))
    void Promise.all([...targets].map((url) => prefetchPreview(config, url)))
      .then((cached) => {
        logger.info({ taskId: task.id, cached }, 'scene preview cached locally')
      })
      .catch((err) => {
        logger.warn({ taskId: task.id, err }, 'scene preview cache failed')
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
    where: {
      status: 'PENDING',
      OR: [
        { id: { notIn: retry.deferred() } },
        { submittedAt: { lte: new Date(Date.now() - config.sceneTaskTimeoutMs) } },
      ],
    },
    orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
    take: 20,
  })

  await mapWithConcurrency(pending, SUBMIT_CONCURRENCY, async (task) => {
    let queued: SceneTask | undefined
    try {
      assertWithinTimeout(task, config)
      if (!retry.ready(task.id)) return
      if (task.providerMode !== providers.scene.mode) {
        throw new AppError(
          502,
          'PROVIDER_MODE_CHANGED',
          '生成服务模式已变更，请重新提交该任务',
        )
      }
      const request = await buildJobRequest(prisma, config, task)
      const current = await prisma.sceneTask.findFirst({ where: attemptWhere(task), select: { id: true } })
      if (!current) return
      // 注意：submit 成功后才写 QUEUED，两步之间崩溃会在重启后重复提交。
      // 单机部署不引入分布式认领，幂等性依赖 provider 侧的 Idempotency-Key
      // （见 providers/real.ts submit），此处保持先提交后落库的顺序。
      const submission = await providers.scene.submit(request)
      const acceptedAt = new Date()
      const updated = await prisma.sceneTask.updateMany({
        where: attemptWhere(task),
        data: {
          status: 'QUEUED',
          progress: 5,
          providerJobId: submission.jobId,
          lastProgressAt: acceptedAt,
          errorCode: null,
          errorMessage: null,
        },
      })
      retry.clear(task.id)
      if (updated.count > 0) {
        logger.info({ taskId: task.id }, 'scene task queued at provider')
        queued = {
          ...task,
          status: 'QUEUED',
          progress: 5,
          providerJobId: submission.jobId,
          lastProgressAt: acceptedAt,
          updatedAt: acceptedAt,
          errorCode: null,
          errorMessage: null,
        }
      }
    } catch (error) {
      if (isTransientProviderError(error)) {
        await recordTransientError(prisma, task, error, logger, retry)
        return
      }
      retry.clear(task.id)
      await failTask(prisma, task, error, logger)
    }
    if (queued) await pollOneTask(prisma, config, providers, logger, retry, queued)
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
  try {
    assertWithinTimeout(task, config)
    if (!retry.ready(task.id)) return
    if (task.providerMode !== providers.scene.mode) {
      throw new AppError(
        502,
        'PROVIDER_MODE_CHANGED',
        '生成服务模式已变更，请重新提交该任务',
      )
    }
    if (!task.providerJobId) {
      throw new AppError(502, 'TASK_JOB_ID_MISSING', '任务缺少生成服务作业编号，请重新生成')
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
      const code = state.error?.code ?? ''
      await failTask(prisma, task, {
        code: Object.hasOwn(jobFailureMessages, code) ? code : 'PROVIDER_JOB_FAILED',
      }, logger)
      return
    }

    // provider 有响应即视为恢复健康，重置退避。
    retry.clear(task.id)
    const nextStatus =
      state.status === 'generating' ? 'GENERATING' : task.status
    const progress = state.status === 'queued' && task.status === 'GENERATING'
      ? task.progress
      : Math.max(task.progress, Math.min(99, state.progress))
    const advanced = progress > task.progress || task.status !== nextStatus
    if (!advanced && task.lastProgressAt && !task.errorCode) return
    await prisma.sceneTask.updateMany({
      where: attemptWhere(task),
      data: {
        status: nextStatus,
        progress,
        lastProgressAt: advanced ? new Date() : (task.lastProgressAt ?? task.updatedAt),
        errorCode: null,
        errorMessage: null,
      },
    })
  } catch (error) {
    if (isTransientProviderError(error)) {
      await recordTransientError(prisma, task, error, logger, retry)
      return
    }
    retry.clear(task.id)
    await failTask(prisma, task, error, logger)
  }
}

async function processCancellations(
  prisma: PrismaClient, providers: Providers, logger: RunnerLogger, retry: RetryTracker,
) {
  const tasks = await prisma.sceneTask.findMany({
    where: { status: 'CANCELLED', errorCode: 'CANCEL_PENDING' },
    orderBy: { completedAt: 'asc' },
  })
  await mapWithConcurrency(tasks, POLL_CONCURRENCY, async (task) => {
    const expired = Date.now() - (task.completedAt ?? task.updatedAt).getTime() >= 120_000
    if (!expired && !retry.ready(task.id)) return
    let stopped = false
    try {
      if (!expired && providers.scene.mode === task.providerMode && providers.scene.cancel) {
        const result = await providers.scene.cancel({ taskId: task.id, attempt: Math.max(1, task.attempts) })
        stopped = result.stopped
      }
    } catch (error) {
      logger.warn({ taskId: task.id, code: errorDetails(error).code }, 'scene provider cancellation failed')
      if (isTransientProviderError(error)) {
        retry.recordFailure(task.id)
        return
      }
    }
    retry.clear(task.id)
    await prisma.sceneTask.updateMany({
      where: { ...attemptWhere(task), errorCode: 'CANCEL_PENDING' },
      data: {
        errorCode: stopped ? null : 'CANCEL_UNCONFIRMED',
        errorMessage: stopped ? null : '平台已取消任务，生成服务未确认停止，外部计算可能仍在进行。',
      },
    })
  })
}

export async function runTaskTick(
  prisma: PrismaClient,
  config: AppConfig,
  providers: Providers,
  logger: RunnerLogger,
  retry: RetryTracker = createRetryTracker(config.taskPollIntervalMs),
): Promise<void> {
  // 先取已接单任务的快照，再并行提交新任务，避免本轮重复查询刚接单的作业。
  const active = await prisma.sceneTask.findMany({
    where: { status: { in: ['QUEUED', 'GENERATING'] } },
    orderBy: { submittedAt: 'asc' },
  })
  const results = await Promise.allSettled([
    processPending(prisma, config, providers, logger, retry),
    mapWithConcurrency(active, POLL_CONCURRENCY, (task) => pollOneTask(prisma, config, providers, logger, retry, task)),
    processCancellations(prisma, providers, logger, retry),
  ])
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason
  }
  // 清理已不在活动队列中的退避记录，避免 Map 随时间累积。
  const alive = await prisma.sceneTask.findMany({
    where: { OR: [{ status: { in: ACTIVE_SCENE_TASK_STATUSES } }, { status: 'CANCELLED', errorCode: 'CANCEL_PENDING' }] },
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
