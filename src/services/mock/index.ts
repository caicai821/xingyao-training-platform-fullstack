import { latestByLearner } from '@/lib/selectors'
import { deriveInteractionProfileEvidence } from '../../../server/src/config/interactionProfileEvidence'
import { matchSceneAssets, sceneConfigSearchDetails, sceneSearchGroups } from '../../../server/src/services/sceneMatching'
import { generatedSceneAssetName } from '../../../server/src/utils/sceneAssetName'
import { isCurrentProfileEvidence, isRecordedScore, PROFILE_BASIS_VERSION, questionnaireRating } from '../../../server/src/config/profileBasis'
import { describeProfileFusion, describeProfileScoreChanges } from '../../../server/src/config/sampleEvidenceText'
import type {
  AbilityAssessment,
  AbilityEvidence,
  AbilityProfile,
  Activity,
  AnalyzerKind,
  AnalyzerResult,
  AssessmentFusion,
  FusionDimensionKey,
  FusionDimensionScore,
  FusionOverride,
  ImageReference,
  InteractionEvidence,
  Learner,
  MediaUploadResult,
  MockDatabase,
  ObservationKind,
  ObservationSample,
  ProfileFeedback,
  SampleAsset,
  SceneAsset,
  SceneTask,
  ScriptGenerationInput,
  ScriptStep,
  TrainingGoal,
  TrainingScript,
} from '@/types'
import {
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_ALGORITHM_VERSION,
  FUSION_DIMENSIONS,
  LEGACY_DIMENSION_KEYS,
  SOURCE_TYPE_LABELS,
} from '@/lib/constants'
import { currentProfileFusion, fuseScores, round1 } from '@/lib/fusion'
import type { FusionInputRow } from '@/lib/fusion'
import { clamp, delay, hashString, truncate, uid } from '@/lib/utils'
import type {
  EvidenceService,
  MediaUploadOptions,
  MultimodalSampleAssetInput,
  MultimodalSampleInput,
  TrainingServices,
} from '../contracts'
import { getSettings, resetSettings, saveSettings } from '../settingsStore'
import { neuroService } from './neuro'
import { loadDb, resetDb, writeDb } from './store'

const clone = <T>(value: T): T => structuredClone(value)
const nowISO = () => new Date().toISOString()
const ACTIVITY_LIMIT = 80
const IMAGE_MAX_SIZE = 2 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const imagePreviewCache = new Map<string, string>()

const mockWait = (multiplier = 0.45) =>
  delay(Math.max(160, getSettings().simulateDelay * multiplier))

function addActivity(
  db: MockDatabase,
  input: { type: Activity['type']; title: string; detail: string; link?: string; at?: string },
) {
  db.activities.unshift({
    id: uid('activity'),
    at: input.at ?? nowISO(),
    type: input.type,
    title: input.title,
    detail: input.detail,
    link: input.link,
  })
  db.activities = db.activities.slice(0, ACTIVITY_LIMIT)
}

function nextCode(records: { code: string }[], kind: string) {
  const start = `${kind}-${new Date().getFullYear()}-`
  let max = 0
  for (const { code } of records) {
    if (!code.startsWith(start)) continue
    const suffix = code.slice(start.length)
    if (/^\d+$/.test(suffix)) max = Math.max(max, Number(suffix))
  }
  return start + String(max + 1).padStart(3, '0')
}

function findLearner(db: MockDatabase, id: string): Learner {
  const learner = db.learners.find((item) => item.id === id)
  if (!learner) throw new Error('未找到对应的学员档案')
  return learner
}

function findGoal(db: MockDatabase, id: string): TrainingGoal | null {
  return db.goals.find((item) => item.id === id) ?? null
}

/** 自动画像：优先更新该学员最新一条画像，没有则创建；状态自动确认。 */
function upsertAutoProfile(
  db: MockDatabase,
  learnerId: string,
  fusion: AssessmentFusion,
  extraNotes?: string,
): { profile: AbilityProfile; created: boolean } {
  const learner = findLearner(db, learnerId)
  const described = describeProfileFusion(fusion.dimensions, db.abilityEvidences)
  const built = {
    ...described,
    id: uid('profile'),
    learnerId: learner.id,
    createdAt: nowISO(),
    observationSnapshot: extraNotes?.trim() ?? '',
    isDemo: true,
    generatedBy: 'mock' as const,
  }
  const existing = db.profiles
    .filter((item) => item.learnerId === learnerId)
    .sort(byCreatedDesc)[0]
  const profile: AbilityProfile = {
    ...(existing ?? built),
    ...built,
    id: existing?.id ?? built.id,
    createdAt: existing?.createdAt ?? built.createdAt,
    assessmentId: null,
    status: 'confirmed',
    confirmedAt: nowISO(),
    updatedAt: nowISO(),
    fusionId: fusion.id,
    fusionSnapshot: clone(fusion),
    feedbackCount: existing?.feedbackCount ?? 0,
    lastFeedbackAt: existing?.lastFeedbackAt,
  }
  if (existing) {
    const index = db.profiles.findIndex((item) => item.id === existing.id)
    db.profiles[index] = profile
  } else {
    db.profiles.unshift(profile)
  }
  return { profile, created: !existing }
}

const sceneTypeElements: Record<string, string[]> = {
  幼儿园教室: ['活动桌', '教师角色', '视觉提示卡', '收纳架'],
  小学课堂: ['独立课桌', '黑板', '流程卡', '材料托盘'],
  家庭客厅: ['沙发', '茶几', '情绪表情卡', '柔和照明'],
  活动游戏区: ['圆形地垫', '软球', '轮次图卡', '同伴角色'],
  社区超市: ['货架', '收银台', '购物篮', '店员角色'],
  户外公园: ['长椅', '树木', '步道', '开阔草地'],
  安静休息区: ['柔软座椅', '绿植', '书架', '柔和照明'],
}

const practiceTitles = ['引导练习', '等待与提示', '回应与强化', '情境迁移']

function buildScriptContent(
  input: ScriptGenerationInput,
  learner: Learner,
  sceneConfig: TrainingScript['sceneConfig'],
): Pick<
  TrainingScript,
  'name' | 'objective' | 'scenarioSummary' | 'preparation' | 'environmentElements' | 'steps' | 'sceneAdaptation' | 'cautions'
> {
  const stepCount = clamp(sceneConfig.stepCount, 2, 8)
  const { goalTitle } = input
  const { sceneType, theme, complexity, duration, promptStyle, environmentPrefs, avoidElements } = sceneConfig
  const steps: ScriptStep[] = []

  for (let index = 0; index < stepCount; index += 1) {
    const isFirst = index === 0
    const isLast = index === stepCount - 1
    const title = isFirst ? '进入情境' : isLast ? '回顾与结束' : practiceTitles[(index - 1) % practiceTitles.length]

    const promptByStyle: Record<string, string> = {
      视觉提示卡: `出示第 ${index + 1} 步提示卡，并指向当前需要关注的位置。`,
      示范引导: `教师先完成一次示范，再邀请${learner.nickname || learner.name}尝试。`,
      情境化语言: `“现在我们在${theme}里，接下来可以试着${goalTitle}。”`,
      等待与提示结合: `等待 3–5 秒，如未回应，再用简短语句提示：“${goalTitle}”。`,
      口头提示: `“${learner.nickname || learner.name}，我们试着${goalTitle}，一次做一步。”`,
    }

    const observationPool =
      input.observationPoints.length > 0
        ? input.observationPoints
        : ['参与度与停留时间', '需要的提示次数', '回应时的情绪状态']

    let trigger = isFirst ? '学员进入场景并安定下来后' : '上一步完成或得到提示后'
    let prompt = isFirst
      ? `“${learner.nickname || learner.name}，我们今天在这个场景里练习${goalTitle}。先看看周围有什么。”`
      : promptByStyle[promptStyle] ?? promptByStyle['口头提示']
    let expectedBehavior = isFirst
      ? '学员观察场景并保持停留，愿意跟随引导'
      : input.expectedBehavior || '学员在提示下完成当前步骤，并保持情绪平稳'
    let completion = isLast
      ? '完成一次简单回顾，能够指出自己完成的步骤'
      : input.completionStandard || '完成当前步骤，并在 5 秒内回应提示'
    let observationPoints = [
      observationPool[index % observationPool.length],
      index === 0 ? '进入场景的表现' : '提示次数与回应方式',
    ]

    if (title === '引导练习' && !isFirst) {
      trigger = '学员进入情境并安定后'
      expectedBehavior =
        input.expectedBehavior || `在提示下尝试${goalTitle}，出现可观察的目标行为`
      completion = input.completionStandard || '完成一次目标行为的尝试'
      observationPoints = [
        observationPool[index % observationPool.length],
        '目标行为出现的次数',
      ]
    } else if (title === '等待与提示') {
      trigger = '学员出现尝试动作或表达意愿后'
      prompt = `等待 3–5 秒，观察${learner.nickname || learner.name}的反应；如未回应，再用简短语句提示当前步骤。`
      expectedBehavior = '在等待时间内保持当前活动，并在提示后开始下一步'
      completion = '完成一次 3–5 秒的等待并回应提示'
      observationPoints = ['等待时长', '提示次数与回应方式']
    } else if (title === '回应与强化') {
      trigger = '学员完成一次尝试后'
      prompt = `“你刚才完成了这一步，我们一起看看做到了哪里。要不要再试一次？”`
      expectedBehavior = '接受反馈，并愿意再次尝试当前步骤'
      completion = '完成一次重复练习，情绪保持平稳'
      observationPoints = ['接受反馈的表现', '重复练习的主动性']
    } else if (title === '情境迁移') {
      trigger = '基本步骤完成后'
      prompt = `在场景中稍作调整，再次邀请${learner.nickname || learner.name}练习${goalTitle}。`
      expectedBehavior = '在新的位置或材料条件下重复目标行为'
      completion = '在新情境中完成一次目标行为'
      observationPoints = ['新情境中的迁移表现', '需要的提示次数']
    } else if (title === '回顾与结束') {
      trigger = '完成前一步练习后'
      prompt = `“${learner.nickname || learner.name}，今天我们练习了${goalTitle}。你觉得自己做到了哪一步？”`
      expectedBehavior = '与教师一起回顾流程，指出至少一个完成的步骤'
      completion = '完成一次简单回顾并指出完成的步骤'
      observationPoints = ['回顾时的参与度', '能否指出完成的步骤']
    }

    steps.push({
      id: uid('step'),
      title,
      trigger,
      prompt,
      expectedBehavior,
      completion,
      observationPoints,
    })
  }

  const environmentElements = sceneTypeElements[sceneType] ?? ['活动桌', '提示卡', '教师角色']
  const prefsText = environmentPrefs.length ? environmentPrefs.join('、') : '简洁清晰的空间布局'
  const avoidText = avoidElements.length ? `避免出现${avoidElements.join('、')}。` : '避免无关装饰与突发噪音。'

  return {
    name: `${goalTitle} · ${sceneType}情境`,
    objective: `在${sceneType}情境中，围绕“${goalTitle}”完成 ${stepCount} 个连续步骤的练习。`,
    scenarioSummary: `以“${theme}”为主题布置${sceneType}，复杂程度为“${complexity}”，空间保持${prefsText}，重点支持“${goalTitle}”的练习。`,
    preparation: [
      `提前向学员展示本次流程与训练目标：${goalTitle}`,
      '检查场景中的关键对象、提示材料与角色位置',
      `预留约 ${duration} 分钟训练时间，并安排结束后的过渡时间`,
    ],
    environmentElements,
    steps,
    sceneAdaptation: `${sceneType}内保持${prefsText}，主要对象围绕训练步骤布置。${avoidText}建议训练时长控制在 ${duration} 分钟左右。`,
    cautions: [
      avoidElements.length ? `避免出现${avoidElements.join('、')}等干扰元素` : '避免无关装饰与突发噪音',
      '当学员出现明显不适或持续回避时，暂停练习并给予缓冲时间',
      '提示语保持简短，一次只呈现一个步骤',
    ],
  }
}

function prepareImageRefs(refs: ImageReference[] = []): ImageReference[] {
  return refs.map((ref) => {
    if (ref.previewUrl && ref.previewUrl.length > 180_000) {
      imagePreviewCache.set(ref.id, ref.previewUrl)
      return { ...ref, previewUrl: undefined }
    }
    return { ...ref }
  })
}

function hydrateTask(task: SceneTask): SceneTask {
  const hydrated = clone(task)
  if (hydrated.sourceType === 'script') delete hydrated.prompt
  hydrated.imageReferences = hydrated.imageReferences.map((ref) => ({
    ...ref,
    previewUrl: ref.previewUrl || imagePreviewCache.get(ref.id),
  }))
  return hydrated
}

function checkSceneOwner(db: MockDatabase, task: Pick<SceneTask, 'learnerId' | 'trainingGoalId'>) {
  const goal = task.trainingGoalId ? db.goals.find(item => item.id === task.trainingGoalId) : undefined
  if (task.trainingGoalId && (!goal || goal.status === 'archived')) throw new Error('关联目标不可用，请更换目标')
  if (goal && task.learnerId && goal.learnerId !== task.learnerId) throw new Error('训练目标与所选学员不匹配')
  const owner = task.learnerId ?? goal?.learnerId
  if (owner && findLearner(db, owner).status === 'archived') throw new Error('请先恢复学员档案')
  return owner
}

function validateTaskSubmission(task: SceneTask) {
  if (task.sourceType === 'image' && task.imageReferences.length === 0) {
    throw new Error('提交图像场景任务前请先上传参考图片')
  }
  if (task.sourceType === 'text' && !task.prompt?.trim()) {
    throw new Error('提交场景任务前请填写场景描述')
  }
}

function createAssetForTask(db: MockDatabase, task: SceneTask): SceneAsset {
  const existing = db.assets.find((asset) => asset.taskId === task.id)
  if (existing) {
    existing.updatedAt = nowISO()
    task.assetId = existing.id
    return existing
  }
  const asset: SceneAsset = {
    id: uid('asset'),
    taskId: task.id,
    name: generatedSceneAssetName({
      prompt: task.prompt ?? '',
      sceneName: task.sceneName,
      sceneType: task.sceneConfig.sceneType,
      keyElements: task.sceneConfig.keyElements,
    }) ?? task.sceneName,
    sceneType: task.sceneConfig.sceneType,
    description: task.scenePurpose || (task.sourceType === 'script' ? task.sceneName : truncate(task.prompt ?? '', 90)),
    learnerId: task.learnerId,
    trainingGoalId: task.trainingGoalId,
    scriptId: task.scriptId,
    sourceType: task.sourceType,
    createdAt: nowISO(),
    updatedAt: nowISO(),
    tags: [task.sceneConfig.sceneType, SOURCE_TYPE_LABELS[task.sourceType], '演示场景'],
    previewSeed: `${task.id}:${task.sceneName}:${hashString((task.sourceType === 'script' ? task.sceneName : task.prompt) ?? '')}`,
    representation: 'panorama',
    isDemo: true,
    note: '场景资产已生成，关联到对应的场景任务。',
  }
  db.assets.unshift(asset)
  task.assetId = asset.id
  addActivity(db, {
    type: 'asset',
    title: '场景资产已生成',
    detail: `${asset.name} · ${asset.sceneType}`,
    link: `/assets/${asset.id}`,
  })
  return asset
}

function syncTasks(db: MockDatabase) {
  const activeStatuses = new Set(['pending', 'queued', 'generating'])
  let changed = false
  const now = Date.now()

  for (const task of db.tasks) {
    if (!activeStatuses.has(task.status)) continue
    const submittedAt = new Date(task.submittedAt ?? task.createdAt).getTime()
    const elapsed = now - submittedAt
    let status = task.status
    let progress = task.progress

    if (elapsed < 1400) {
      status = 'pending'
      progress = 0
    } else if (elapsed < 3600) {
      status = 'queued'
      progress = 8
    } else if (elapsed < 9000) {
      status = 'generating'
      progress = Math.round(12 + ((elapsed - 3600) / 5400) * 76)
    } else if (task.willFail) {
      status = 'failed'
      progress = 62
      task.error = {
        code: 'SCENE_SERVICE_UNAVAILABLE',
        message: '场景生成服务暂时不可用，请稍后重试。可点击“重新生成”重试。',
      }
      task.completedAt = nowISO()
      task.willFail = false
      addActivity(db, {
        type: 'task',
        title: '场景任务失败',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
      })
    } else {
      status = 'succeeded'
      progress = 100
      task.completedAt = nowISO()
      task.result = {
        previewSeed: `${task.id}:${task.sceneName}:${hashString((task.sourceType === 'script' ? task.sceneName : task.prompt) ?? '')}`,
        resolution: '2048 × 1280',
        notes: '场景生成结果，用于展示任务完成后的结果区域。',
        isDemo: true,
      }
      createAssetForTask(db, task)
      addActivity(db, {
        type: 'task',
        title: '场景任务生成成功',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
      })
    }

    if (task.status !== status || task.progress !== progress) {
      task.status = status
      task.progress = progress
      task.updatedAt = nowISO()
      changed = true
    }
  }

  if (changed) writeDb(db)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败，请重新选择文件'))
    reader.readAsDataURL(file)
  })
}

const MEDIA_MAX_SIZE = 20 * 1024 * 1024

const OBSERVATION_ACCEPT: Record<ObservationKind, string[]> = {
  handwriting_image: ['image/'],
  speech_audio: ['audio/'],
  motion_video: ['video/'],
  interaction_log: ['application/json', 'text/'],
  // 联合样本逐资产校验；单文件入口不应传入该 kind
  multimodal_sample: [],
}

const OBSERVATION_ANALYZER: Record<ObservationKind, AnalyzerKind> = {
  handwriting_image: 'handwriting',
  speech_audio: 'speech',
  motion_video: 'motion',
  interaction_log: 'interaction',
  multimodal_sample: 'multimodal',
}

function byCreatedDesc<T extends { createdAt: string }>(a: T, b: T): number {
  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
}

function scoreMapFromDimensions(dimensions: FusionDimensionScore[]): Record<string, number> {
  return Object.fromEntries(dimensions
    .filter((item): item is FusionDimensionScore & { score: number } => !item.insufficient && isRecordedScore(item.score))
    .map((item) => [item.key, item.score]))
}

function collectFusionRows(db: MockDatabase, learnerId: string): FusionInputRow[] {
  return db.abilityEvidences
    .filter((item) => item.learnerId === learnerId && item.status === 'active' &&
      isCurrentProfileEvidence(item))
    .map((item) => ({
      source: item.source,
      score: item.score,
      confidence: item.confidence,
      features: item.features,
      evidenceId: item.id,
      createdAt: item.createdAt,
      status: item.status,
      dimensionKey: item.dimensionKey,
    }))
}

function latestAssessmentForDb(db: MockDatabase, learnerId: string): AbilityAssessment | undefined {
  return db.assessments
    .filter((item) => item.learnerId === learnerId && !item.isDemo)
    .sort(byCreatedDesc)[0]
}

function manualScoresFor(db: MockDatabase, learnerId: string): Partial<Record<FusionDimensionKey, number>> {
  const assessment = latestAssessmentForDb(db, learnerId)
  if (!assessment) return {}
  const manual: Partial<Record<FusionDimensionKey, number>> = {}
  for (const key of LEGACY_DIMENSION_KEYS) {
    const score = assessment.scores[key]?.score
    if (isRecordedScore(score)) manual[key] = score
  }
  return manual
}

/** 与 live 的融合逻辑同源：人工 8 维 + 所有 active 证据 → 12 维融合快照。 */
function recomputeFusion(
  db: MockDatabase,
  learnerId: string,
  trigger: AssessmentFusion['trigger'],
  includeManual = true,
): AssessmentFusion {
  const rows = collectFusionRows(db, learnerId)
  const manual = includeManual ? manualScoresFor(db, learnerId) : {}
  const result = fuseScores(manual, rows)
  const previous = db.fusions
    .filter((item) => item.learnerId === learnerId)
    .sort(byCreatedDesc)[0]
  const fusion: AssessmentFusion = {
    id: uid('fusion'),
    learnerId,
    assessmentId: includeManual ? latestAssessmentForDb(db, learnerId)?.id : undefined,
    dimensions: result.dimensions,
    overallScore: result.overallScore,
    legacyOverallScore: result.legacyOverallScore,
    algorithmVersion: result.algorithmVersion,
    configHash: result.configHash,
    trigger,
    previousFusionId: previous?.id,
    sourceEvidenceIds: rows
      .map((row) => row.evidenceId)
      .filter((value): value is string => Boolean(value)),
    evidenceCount: result.evidenceCount,
    insufficientCount: result.insufficientCount,
    conflictCount: result.conflictCount,
    createdAt: nowISO(),
  }
  db.fusions.push(fusion)
  return fusion
}

/** 通用媒体上传：只做校验与内存预览，绝不把音视频 dataURL 写入 localStorage。 */
async function uploadMediaMock(
  file: File,
  opts?: MediaUploadOptions,
  onProgress?: (progress: number) => void,
): Promise<MediaUploadResult> {
  if (!file.name.trim()) throw new Error('文件名无效，请重新选择文件')
  if (file.size > MEDIA_MAX_SIZE) throw new Error('文件不能超过 20 MB')
  onProgress?.(18)
  let previewUrl: string | undefined
  if (file.type.startsWith('image/')) {
    previewUrl = await readFileAsDataUrl(file)
  }
  onProgress?.(62)
  await mockWait(1.0)
  onProgress?.(100)
  const consentValue = opts?.fields?.guardianConsent
  const result: MediaUploadResult = {
    id: uid('media'),
    name: file.name,
    size: file.size,
    type: file.type,
    previewUrl,
    guardianConsent: consentValue === true || consentValue === 'true',
  }
  if (previewUrl) imagePreviewCache.set(result.id, previewUrl)
  return result
}

const evidenceService: EvidenceService = {
  async listByLearner(learnerId) {
    await mockWait(0.2)
    return clone(
      loadDb()
        .abilityEvidences.filter((item) => item.learnerId === learnerId)
        .sort(byCreatedDesc),
    )
  },
  async listSamples(learnerId) {
    await mockWait(0.2)
    return clone(
      loadDb()
        .observationSamples.filter((item) => item.learnerId === learnerId)
        .sort(byCreatedDesc),
    )
  },
  async uploadSample(file, input, onProgress) {
    if (!input.guardianConsent) {
      throw new Error('请先获得监护人授权后再上传样本')
    }
    if (!file.name.trim()) throw new Error('文件名无效，请重新选择文件')
    if (file.size > MEDIA_MAX_SIZE) throw new Error('样本文件不能超过 20 MB')
    const accepted = OBSERVATION_ACCEPT[input.kind]
    if (accepted && file.type && !accepted.some((prefix) => file.type.startsWith(prefix))) {
      throw new Error('文件类型与所选样本类型不匹配')
    }
    onProgress?.(20)
    await mockWait(0.8)
    onProgress?.(70)
    const db = loadDb()
    const sample: ObservationSample = {
      id: uid('sample'),
      learnerId: input.learnerId,
      assessmentId: input.assessmentId,
      fileName: file.name,
      kind: input.kind,
      status: 'pending',
      analyzerMode: 'mock',
      analyzerId: `mock-${OBSERVATION_ANALYZER[input.kind]}`,
      analyzerVersion: '1.0.0',
      guardianConsent: true,
      warnings: [],
      summary: '样本已上传，等待分析。',
      isDemo: true,
      createdAt: nowISO(),
    }
    db.observationSamples.unshift(sample)
    writeDb(db)
    onProgress?.(100)
    return clone(sample)
  },
  async uploadMultimodalSample(
    assets: MultimodalSampleAssetInput[],
    input: MultimodalSampleInput,
    onProgress,
  ) {
    if (!input.guardianConsent) {
      throw new Error('请先获得监护人授权后再上传样本')
    }
    if (assets.length < 2) throw new Error('多模态样本至少需要两种模态')
    const kinds = new Set<string>()
    for (const asset of assets) {
      if (kinds.has(asset.kind)) throw new Error('每种模态只能上传一个文件')
      kinds.add(asset.kind)
      if (!asset.file.name.trim()) throw new Error('文件名无效，请重新选择文件')
      if (asset.file.size > MEDIA_MAX_SIZE) throw new Error('样本文件不能超过 20 MB')
      const accepted = OBSERVATION_ACCEPT[asset.kind]
      if (
        accepted &&
        asset.file.type &&
        !accepted.some((prefix) => asset.file.type.startsWith(prefix))
      ) {
        throw new Error('文件类型与所选样本类型不匹配')
      }
    }
    onProgress?.(20)
    await mockWait(0.8)
    onProgress?.(70)
    const db = loadDb()
    const sampleAssets: SampleAsset[] = assets.map(({ kind, file }) => ({
      fileId: uid('file'),
      kind,
      fileName: file.name,
      mimeType: file.type || undefined,
      size: file.size,
    }))
    const sample: ObservationSample = {
      id: uid('sample'),
      learnerId: input.learnerId,
      assessmentId: input.assessmentId,
      fileName: assets[0].file.name,
      assets: sampleAssets,
      kind: 'multimodal_sample',
      status: 'pending',
      analyzerMode: 'mock',
      analyzerId: 'multimodal-heuristic',
      analyzerVersion: '1.0.0',
      guardianConsent: true,
      warnings: [],
      summary: '多模态样本已上传，等待联合分析。',
      isDemo: true,
      createdAt: nowISO(),
    }
    db.observationSamples.unshift(sample)
    writeDb(db)
    onProgress?.(100)
    return clone(sample)
  },
  async analyzeSample(sampleId) {
    await mockWait(1.2)
    const db = loadDb()
    const sample = db.observationSamples.find((item) => item.id === sampleId)
    if (!sample) throw new Error('未找到对应的观察样本')
    if (sample.kind === 'multimodal_sample' && (sample.assets ?? []).length < 2) {
      throw new Error('多模态样本缺少资产记录，请重新采集')
    }
    const result: AnalyzerResult = {
      jobId: uid('job'),
      analyzerId: `mock-${OBSERVATION_ANALYZER[sample.kind]}`,
      analyzerVersion: PROFILE_BASIS_VERSION,
      status: 'failed',
      dimensions: [],
      warnings: [],
      error: { code: 'PROVIDER_NOT_CONFIGURED', message: '请先配置分析模型（自部署 Qwen 或外接 API）后重新分析样本。' },
      mode: 'mock',
    }
    sample.status = 'failed'
    sample.summary = result.error!.message
    sample.warnings = result.warnings
    writeDb(db)
    return clone(result)
  },
  async createEvidence(input) {
    await mockWait(0.4)
    const db = loadDb()
    const evidence: AbilityEvidence = {
      id: uid('evidence'),
      learnerId: input.learnerId,
      sampleId: input.sampleId,
      source: input.source,
      dimensionKey: input.dimensionKey,
      score: input.score,
      confidence: input.confidence,
      weight: DIMENSION_SOURCE_WEIGHTS[input.dimensionKey]?.[input.source] ?? 0.5,
      features: input.features ?? {},
      summary: input.summary,
      generatedBy: 'mock',
      status: 'active',
      createdAt: nowISO(),
    }
    db.abilityEvidences.unshift(evidence)
    writeDb(db)
    return clone(evidence)
  },
  async submitQuestionnaire(input) {
    await mockWait(0.8)
    if (new Set(input.dimensions.map((item) => item.key)).size !== input.dimensions.length ||
        input.dimensions.some((item) => item.rating !== questionnaireRating(item.percent))) {
      throw new Error('问卷维度或换算评分无效，请重新提交作答结果')
    }
    const db = loadDb()
    const learner = findLearner(db, input.learnerId)
    const rows = db.abilityEvidences.filter(
      (item) => item.learnerId === input.learnerId && item.source === 'questionnaire',
    )
    const same = rows.filter(
      (item) =>
        (item.features as Record<string, unknown> | undefined)?.resultId === input.resultId,
    )
    const activeSame = same.filter((item) => item.status === 'active')
    const previousProfile = db.profiles
      .filter((item) => item.learnerId === input.learnerId)
      .sort(byCreatedDesc)[0]
    // 同一结果重复提交：幂等返回已有证据，不重复叠加画像修订
    if (activeSame.length > 0) {
      return {
        evidences: clone(activeSame),
        profileId: previousProfile?.id,
        applied: false,
      }
    }

    // 新的测试结果替代该学员旧的问卷证据
    for (const item of rows) {
      if (item.status === 'active') item.status = 'superseded'
    }

    const createdAt = input.createdAt || nowISO()
    const modeLabel = input.mode === 'full' ? '80 题完整版' : '20 题快速版'
    const confidence = input.mode === 'full' ? 0.85 : 0.7
    const sameByKey = new Map(same.map((item) => [item.dimensionKey, item]))
    const created: AbilityEvidence[] = []

    for (const dimension of input.dimensions) {
      const label =
        FUSION_DIMENSIONS.find((item) => item.key === dimension.key)?.shortName ??
        dimension.key
      const summary = `${modeLabel} · ${label}关注指数 ${dimension.percent}/100，对应参考分 ${dimension.rating}/5。`
      const weight = DIMENSION_SOURCE_WEIGHTS[dimension.key]?.questionnaire ?? 0.8
      const features = {
        resultId: input.resultId,
        mode: input.mode,
        totalPercent: input.totalPercent,
        percent: dimension.percent,
      }
      const existing = sameByKey.get(dimension.key)
      if (existing) {
        existing.score = dimension.rating
        existing.confidence = confidence
        existing.weight = weight
        existing.features = features
        existing.summary = summary
        existing.status = 'active'
        existing.createdAt = createdAt
        created.push(existing)
      } else {
        const evidence: AbilityEvidence = {
          id: uid('evidence'),
          learnerId: input.learnerId,
          source: 'questionnaire',
          dimensionKey: dimension.key,
          score: dimension.rating,
          confidence,
          weight,
          features,
          summary,
          generatedBy: 'mock',
          status: 'active',
          createdAt,
        }
        db.abilityEvidences.push(evidence)
        created.push(evidence)
      }
    }

    const beforeScores = previousProfile?.fusionSnapshot
      ? scoreMapFromDimensions(previousProfile.fusionSnapshot.dimensions)
      : {}
    const fusion = recomputeFusion(db, input.learnerId, 'questionnaire', false)
    const afterScores = scoreMapFromDimensions(fusion.dimensions)
    const changes = describeProfileScoreChanges(currentProfileFusion(previousProfile)?.dimensions, fusion.dimensions)
    const { profile } = upsertAutoProfile(db, input.learnerId, fusion)
    const revision =
      db.profileRevisions.filter((item) => item.profileId === profile.id).length + 1
    db.profileRevisions.push({
      id: uid('revision'),
      profileId: profile.id,
      revision,
      action: 'questionnaire',
      snapshot: { before: beforeScores, after: afterScores },
      note: `${modeLabel}答题结果已计入画像，关注指数 ${input.totalPercent}/100。\n${changes}`,
      createdAt: fusion.createdAt,
    })
    addActivity(db, {
      type: 'profile',
      title: '测试题参考评分已计入画像',
      detail: `${learner.name} · 关注指数 ${input.totalPercent}/100`,
      link: `/profiles/${input.learnerId}`,
    })
    writeDb(db)
    return { evidences: clone(created), profileId: profile.id, applied: true }
  },
  async listFusions(learnerId) {
    await mockWait(0.2)
    return clone(
      loadDb()
        .fusions.filter((item) => item.learnerId === learnerId)
        .sort(byCreatedDesc),
    )
  },
  async listFeedbacks(learnerId) {
    await mockWait(0.2)
    return clone(
      loadDb()
        .profileFeedbacks.filter((item) => item.learnerId === learnerId)
        .sort(byCreatedDesc),
    )
  },
  async listTrainingSessions() {
    return clone(loadDb().interactionEvidences.filter(item => item.metrics.steps?.length).sort(byCreatedDesc))
  },
  async submitInteraction(input) {
    await mockWait(0.6)
    const db = loadDb()
    // 幂等：相同 idempotencyKey 直接返回已有记录，不重复触发闭环
    const existing = db.interactionEvidences.find(
      (item) => item.learnerId === input.learnerId && item.idempotencyKey === input.idempotencyKey,
    )
    if (existing) return clone(existing)

    // 交互行整体评分用固定默认值；各维度证据以观察要点明细为准（与后端契约一致）
    const score = 3
    const confidence = 0.6
    const evidence: InteractionEvidence = {
      id: uid('interaction'),
      learnerId: input.learnerId,
      sessionId: input.sessionId,
      scriptId: input.scriptId,
      taskId: input.taskId,
      stepId: input.stepId,
      eventType: input.eventType,
      metrics: input.metrics,
      observationScores: input.observationScores ?? [],
      score,
      confidence,
      source: 'mock',
      idempotencyKey: input.idempotencyKey,
      status: 'active',
      createdAt: nowISO(),
    }
    db.interactionEvidences.push(evidence)

    const observations = deriveInteractionProfileEvidence(evidence.observationScores)
    if (!observations.length) {
      writeDb(db)
      return clone(evidence)
    }
    for (const row of observations) {
      db.abilityEvidences.push({
        ...row,
        id: uid('evidence'),
        learnerId: input.learnerId,
        source: 'interaction',
        score: round1(row.score),
        confidence: round1(row.confidence),
        weight: DIMENSION_SOURCE_WEIGHTS[row.dimensionKey].interaction ?? 0,
        generatedBy: 'device',
        status: 'active',
        createdAt: evidence.createdAt,
      })
    }

    const previous = db.profiles
      .filter((item) => item.learnerId === input.learnerId)
      .sort(byCreatedDesc)[0]
    const beforeScores = previous?.fusionSnapshot
      ? scoreMapFromDimensions(previous.fusionSnapshot.dimensions)
      : scoreMapFromDimensions(fuseScores(manualScoresFor(db, input.learnerId), []).dimensions)

    const fusion = recomputeFusion(db, input.learnerId, 'feedback', false)
    const afterScores = scoreMapFromDimensions(fusion.dimensions)
    const changes = describeProfileScoreChanges(currentProfileFusion(previous)?.dimensions, fusion.dimensions)
    const observed = observations.map(({ dimensionKey }) =>
      FUSION_DIMENSIONS.find((item) => item.key === dimensionKey)?.shortName ?? dimensionKey,
    ).join('、')
    const feedbackLine = `这次训练补充了${observed}的观察。`
    const { profile, created } = upsertAutoProfile(db, input.learnerId, fusion)
    profile.feedbackCount = created ? 1 : (profile.feedbackCount ?? 0) + 1
    profile.lastFeedbackAt = fusion.createdAt

    const feedback: ProfileFeedback = {
      id: uid('feedback'),
      learnerId: input.learnerId,
      profileId: profile.id,
      evidenceId: evidence.id,
      beforeFusionId: previous?.fusionId,
      afterFusionId: fusion.id,
      beforeSnapshot: beforeScores,
      afterScores,
      status: 'applied',
      note: feedbackLine,
      createdAt: fusion.createdAt,
    }
    db.profileFeedbacks.push(feedback)
    evidence.profileFeedbackId = feedback.id

    const revision = db.profileRevisions.filter((item) => item.profileId === profile.id).length + 1
    db.profileRevisions.push({
      id: uid('revision'),
      profileId: profile.id,
      revision,
      action: created ? 'auto_generated' : 'feedback',
      snapshot: { before: beforeScores, after: afterScores },
      note: `${feedbackLine}\n${changes}`,
      createdAt: fusion.createdAt,
    })
    addActivity(db, {
      type: 'profile',
      title: '训练观察已计入画像',
      detail: `${findLearner(db, input.learnerId).name} · ${observed}`,
      link: `/profiles/${input.learnerId}`,
    })
    writeDb(db)
    return clone(evidence)
  },
  async saveOverride(input) {
    await mockWait(0.5)
    const db = loadDb()
    const fusion = db.fusions.find((item) => item.id === input.fusionId)
    if (!fusion) throw new Error('未找到对应的融合快照')
    const dimension = fusion.dimensions.find((item) => item.key === input.dimensionKey)
    if (!dimension || dimension.insufficient || !isRecordedScore(dimension.score) ||
        fusion.algorithmVersion !== FUSION_ALGORITHM_VERSION || !input.reason.trim()) {
      throw new Error('校正评分须有原始评分依据，并填写校正原因')
    }
    const override: FusionOverride = {
      id: uid('override'),
      fusionId: fusion.id,
      dimensionKey: input.dimensionKey,
      score: input.score,
      reason: input.reason,
      createdAt: nowISO(),
    }
    db.fusionOverrides.push(override)
    dimension.score = round1(input.score)
    dimension.override = dimension.score
    const observed = fusion.dimensions.filter((item): item is FusionDimensionScore & { score: number } =>
      !item.insufficient && isRecordedScore(item.score),
    )
    fusion.overallScore = round1(observed.reduce((sum, item) => sum + item.score, 0) / observed.length)
    const legacy = observed.filter((item) =>
      LEGACY_DIMENSION_KEYS.includes(item.key as (typeof LEGACY_DIMENSION_KEYS)[number]),
    )
    fusion.legacyOverallScore = legacy.length
      ? round1(legacy.reduce((sum, item) => sum + item.score, 0) / legacy.length)
      : null
    fusion.trigger = 'manual_override'
    const profile = db.profiles.find((item) => item.fusionId === fusion.id)
    if (profile) {
      profile.fusionSnapshot = clone(fusion)
      profile.updatedAt = nowISO()
      profile.status = 'unconfirmed'
    }
    writeDb(db)
    return clone(override)
  },
}

function searchableMockAssets() {
  const { assets, tasks } = loadDb()
  const configs = new Map(tasks.map((task) => [task.id, task.sceneConfig]))
  return assets.filter((asset) => !asset.archivedAt).map((asset) => ({
    ...asset,
    searchableDetails: sceneConfigSearchDetails(configs.get(asset.taskId)),
  }))
}

export const mockServices: TrainingServices = {
  todos: {
    async list() {
      await mockWait(0.2)
      const db = loadDb()
      const latestProfiles = latestByLearner(db.profiles)
      const profiles = db.learners.flatMap(({ id, name }) =>
        latestProfiles.get(id)?.status === 'unconfirmed'
          ? [{ kind: 'profile' as const, id, title: name, status: 'unconfirmed' as const }]
          : [],
      )
      const scripts = db.scripts
        .filter(({ status }) => status === 'generated')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(({ id, name }) => ({ kind: 'script' as const, id, title: name, status: 'generated' as const }))
      const tasks = db.tasks
        .slice()
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .flatMap(({ id, sceneName, status }) =>
          status === 'pending' || status === 'queued' || status === 'generating'
            ? [{ kind: 'task' as const, id, title: sceneName, status }]
            : [],
        )
      return [...profiles, ...scripts, ...tasks]
    },
  },
  learners: {
    async restore(id) {
      await mockWait()
      const db = loadDb()
      const learner = findLearner(db, id)
      if (learner.status !== 'archived') throw new Error('档案已恢复，请刷新')
      Object.assign(learner, { status: 'active', updatedAt: nowISO() })
      addActivity(db, { type: 'learner', title: '学员档案已恢复', detail: learner.name, link: '/learners/' + id })
      writeDb(db)
      return clone(learner)
    },
    async archive(id) {
      await mockWait()
      const db = loadDb()
      const learner = findLearner(db, id)
      if (learner.status !== 'archived') {
        Object.assign(learner, { status: 'archived', updatedAt: nowISO() })
        addActivity(db, {
          type: 'learner',
          title: '学员档案已归档',
          detail: learner.name,
          link: `/learners/${id}`,
        })
        writeDb(db)
      }
      return clone(learner)
    },
    async list() {
      await mockWait()
      return clone(loadDb().learners).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
    },
    async get(id) {
      await mockWait(0.2)
      const learner = loadDb().learners.find((item) => item.id === id)
      return learner ? clone(learner) : null
    },
    async create(input) {
      await mockWait()
      const db = loadDb()
      const timestamp = nowISO()
      if (input.status === 'archived') throw new Error('新档案不能直接归档')
      const learner: Learner = {
        ...input,
        id: uid('learner'),
        code: nextCode(db.learners, 'XS'),
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      db.learners.unshift(learner)
      addActivity(db, {
        type: 'learner',
        title: '学员档案已创建',
        detail: `${learner.name} · ${learner.code}`,
        link: `/learners/${learner.id}`,
      })
      writeDb(db)
      return clone(learner)
    },
    async update(id, input) {
      await mockWait()
      const db = loadDb()
      const learner = findLearner(db, id)
      if (learner.status === 'archived' || input.status === 'archived') throw new Error('请从档案详情归档或恢复')
      Object.assign(learner, input, { updatedAt: nowISO() })
      addActivity(db, {
        type: 'learner',
        title: '学员档案已更新',
        detail: learner.name,
        link: `/learners/${learner.id}`,
      })
      writeDb(db)
      return clone(learner)
    },
  },

  assessments: {
    async list() {
      await mockWait()
      return clone(loadDb().assessments.filter((item) => !item.isDemo)).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    },
    async listByLearner(learnerId) {
      await mockWait(0.25)
      return clone(
        loadDb()
          .assessments.filter((item) => item.learnerId === learnerId && !item.isDemo)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      )
    },
    async save(input) {
      await mockWait(0.8)
      const db = loadDb()
      const learner = findLearner(db, input.learnerId)
      if (learner.status === 'archived') throw new Error('请先恢复学员档案')
      const assessment: AbilityAssessment = {
        id: uid('assess'),
        learnerId: input.learnerId,
        createdAt: nowISO(),
        author: input.author || '演示账号 · 训练指导',
        scores: input.scores,
        generalNotes: input.generalNotes,
      }
      db.assessments.unshift(assessment)
      learner.lastAssessmentAt = assessment.createdAt
      learner.updatedAt = assessment.createdAt
      addActivity(db, {
        type: 'assessment',
        title: '能力信息已保存',
        detail: `${learner.name} · 新增一次评估记录`,
        link: `/learners/${learner.id}`,
      })
      writeDb(db)
      return clone(assessment)
    },
  },

  profiles: {
    async delete(id) {
      const db = loadDb()
      const profile = db.profiles.find((item) => item.id === id)
      if (!profile) throw new Error('未找到对应的能力画像')
      db.profiles = db.profiles.filter((item) => item.id !== id)
      db.profileRevisions = db.profileRevisions.filter((item) => item.profileId !== id)
      writeDb(db)
    },
    async listHistory(id) {
      await mockWait(0.2)
      return clone(
        loadDb()
          .profileRevisions.filter((item) => item.profileId === id)
          .sort(
            (a, b) =>
              b.revision - a.revision ||
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          ),
      )
    },
    async list() {
      await mockWait()
      return clone(loadDb().profiles).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    },
    async listByLearner(learnerId) {
      await mockWait(0.2)
      return clone(
        loadDb()
          .profiles.filter((item) => item.learnerId === learnerId)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      )
    },
    async generate(input) {
      await mockWait(2.2)
      const db = loadDb()
      const learner = findLearner(db, input.learnerId)
      if (learner.status === 'archived') throw new Error('请先恢复学员档案')
      const fusion = recomputeFusion(db, learner.id, 'auto', false)
      const { profile, created } = upsertAutoProfile(db, learner.id, fusion, input.extraNotes)
      addActivity(db, {
        type: 'profile',
        title: created ? '能力画像已自动生成' : '能力画像已自动更新',
        detail: `${learner.name} · 已自动确认`,
        link: `/profiles/${learner.id}`,
      })
      writeDb(db)
      return clone(profile)
    },
    async update(id, patch) {
      await mockWait()
      const db = loadDb()
      const profile = db.profiles.find((item) => item.id === id)
      if (!profile) throw new Error('未找到对应的能力画像')
      Object.assign(profile, patch, { updatedAt: nowISO(), status: 'unconfirmed' })
      writeDb(db)
      return clone(profile)
    },
    async confirm(id) {
      await mockWait()
      const db = loadDb()
      const profile = db.profiles.find((item) => item.id === id)
      if (!profile) throw new Error('未找到对应的能力画像')
      profile.status = 'confirmed'
      profile.updatedAt = nowISO()
      const learner = db.learners.find((item) => item.id === profile.learnerId)
      addActivity(db, {
        type: 'profile',
        title: '能力画像已确认',
        detail: learner ? learner.name : '学员',
        link: `/profiles/${profile.learnerId}`,
      })
      writeDb(db)
      return clone(profile)
    },
  },

  goals: {
    async list() {
      await mockWait()
      return clone(loadDb().goals).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
    },
    async get(id) {
      await mockWait(0.2)
      const goal = loadDb().goals.find((item) => item.id === id)
      return goal ? clone(goal) : null
    },
    async create(input) {
      await mockWait()
      const db = loadDb()
      const learner = findLearner(db, input.learnerId)
      if (learner.status === 'archived') throw new Error('请先恢复学员档案')
      const timestamp = nowISO()
      const goal: TrainingGoal = {
        ...input,
        id: uid('goal'),
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      db.goals.unshift(goal)
      const learnerRecord = db.learners.find((item) => item.id === goal.learnerId)
      if (learnerRecord) {
        learnerRecord.currentGoalText = goal.title
        learnerRecord.updatedAt = timestamp
      }
      addActivity(db, {
        type: 'goal',
        title: '训练目标已创建',
        detail: `${learner.name} · ${goal.title}`,
        link: `/goals?learner=${learner.id}`,
      })
      writeDb(db)
      return clone(goal)
    },
    async update(id, input) {
      await mockWait()
      const db = loadDb()
      const goal = db.goals.find((item) => item.id === id)
      if (!goal) throw new Error('未找到对应的训练目标')
      Object.assign(goal, input, { updatedAt: nowISO() })
      writeDb(db)
      return clone(goal)
    },
  },

  scripts: {
    async profileEvidence() {
      throw new Error('请连接后端服务核对近期观察')
    },
    async scenePrompt(id) {
      const script = loadDb().scripts.find((item) => item.id === id)
      if (!script || script.status !== 'confirmed') throw new Error('请选择已确认的训练脚本')
      return { prompt: script.scenarioSummary }
    },
    async delete(id) {
      await mockWait()
      const db = loadDb()
      const script = db.scripts.find((item) => item.id === id)
      if (!script) throw new Error('未找到对应的训练脚本')
      db.scripts = db.scripts.filter((item) => item.id !== id)
      for (const item of [...db.tasks, ...db.assets]) {
        if (item.scriptId === id) item.scriptId = undefined
      }
      for (const activity of db.activities) {
        if (activity.link === `/scripts/${id}`) activity.link = undefined
      }
      addActivity(db, { type: 'script', title: '训练脚本已删除', detail: script.name })
      writeDb(db)
    },
    async list() {
      await mockWait()
      return clone(loadDb().scripts).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
    },
    async get(id) {
      await mockWait(0.2)
      const script = loadDb().scripts.find((item) => item.id === id)
      return script ? clone(script) : null
    },
    async generate(input) {
      await mockWait(2.2)
      const db = loadDb()
      const learner = findLearner(db, input.learnerId)
      if (learner.status === 'archived') throw new Error('请先恢复学员档案')
      if (input.source) throw new Error('请连接后端服务后生成训练脚本')
      const content = buildScriptContent(input, learner, input.sceneConfig)
      const timestamp = nowISO()
      const script: TrainingScript = {
        id: uid('script'),
        code: nextCode(db.scripts, 'JB'),
        learnerId: input.learnerId,
        goalId: input.goalId,
        status: 'generated',
        version: 1,
        sceneConfig: input.sceneConfig,
        createdAt: timestamp,
        updatedAt: timestamp,
        history: [
          {
            id: uid('version'),
            version: 1,
            savedAt: timestamp,
            name: content.name,
            objective: content.objective,
            scenarioSummary: content.scenarioSummary,
            steps: clone(content.steps),
            note: '首次生成',
          },
        ],
        generatedBy: 'mock',
        isDemo: true,
        ...content,
      }
      db.scripts.unshift(script)
      addActivity(db, {
        type: 'script',
        title: '训练脚本已生成',
        detail: `${learner.name} · ${script.name}`,
        link: `/scripts/${script.id}`,
      })
      writeDb(db)
      return clone(script)
    },
    async update(id, patch, versionNote) {
      await mockWait()
      const db = loadDb()
      const script = db.scripts.find((item) => item.id === id)
      if (!script) throw new Error('未找到对应的训练脚本')
      if (versionNote) {
        script.history.push({
          id: uid('version'),
          version: script.version,
          savedAt: script.updatedAt,
          name: script.name,
          objective: script.objective,
          scenarioSummary: script.scenarioSummary,
          steps: clone(script.steps),
          note: versionNote,
        })
        script.version += 1
      }
      Object.assign(script, patch, { updatedAt: nowISO() })
      writeDb(db)
      return clone(script)
    },
    async confirm(id) {
      await mockWait()
      const db = loadDb()
      const script = db.scripts.find((item) => item.id === id)
      if (!script) throw new Error('未找到对应的训练脚本')
      script.status = 'confirmed'
      script.updatedAt = nowISO()
      const learner = db.learners.find((item) => item.id === script.learnerId)
      addActivity(db, {
        type: 'script',
        title: '训练脚本已确认',
        detail: `${learner ? learner.name : '学员'} · ${script.name}`,
        link: `/scripts/${script.id}`,
      })
      writeDb(db)
      return clone(script)
    },
    async regenerate(id, overrides) {
      await mockWait(2.2)
      const db = loadDb()
      const script = db.scripts.find((item) => item.id === id)
      if (!script) throw new Error('未找到对应的训练脚本')
      const learner = findLearner(db, script.learnerId)
      if (!script.goalId) throw new Error('未找到关联的训练目标')
      const goal = findGoal(db, script.goalId)
      const mergedConfig = { ...script.sceneConfig, ...overrides }
      const input: ScriptGenerationInput = {
        learnerId: script.learnerId,
        goalId: script.goalId,
        goalTitle: goal?.title || script.objective,
        sceneConfig: mergedConfig,
        expectedBehavior: goal?.successCriteria || '',
        completionStandard: '',
        observationPoints: [],
      }
      const content = buildScriptContent(input, learner, mergedConfig)
      script.history.push({
        id: uid('version'),
        version: script.version,
        savedAt: script.updatedAt,
        name: script.name,
        objective: script.objective,
        scenarioSummary: script.scenarioSummary,
        steps: clone(script.steps),
        note: '重新生成前自动保存',
      })
      Object.assign(script, content, {
        sceneConfig: mergedConfig,
        version: script.version + 1,
        status: 'generated',
        updatedAt: nowISO(),
        generatedBy: 'mock',
        isDemo: true,
      })
      addActivity(db, {
        type: 'script',
        title: '训练脚本已重新生成',
        detail: `${learner.name} · ${script.name}`,
        link: `/scripts/${script.id}`,
      })
      writeDb(db)
      return clone(script)
    },
    async duplicate(id) {
      await mockWait()
      const db = loadDb()
      const source = db.scripts.find((item) => item.id === id)
      if (!source) throw new Error('未找到对应的训练脚本')
      const timestamp = nowISO()
      const copy: TrainingScript = {
        ...clone(source),
        id: uid('script'),
        code: nextCode(db.scripts, 'JB'),
        name: `${source.name}（副本）`,
        status: 'draft',
        version: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
        history: [
          {
            id: uid('version'),
            version: 1,
            savedAt: timestamp,
            name: `${source.name}（副本）`,
            objective: source.objective,
            scenarioSummary: source.scenarioSummary,
            steps: clone(source.steps),
            note: '从已有脚本复制',
          },
        ],
      }
      db.scripts.unshift(copy)
      writeDb(db)
      return clone(copy)
    },
  },

  tasks: {
    async archived() {
      return clone(loadDb().tasks.filter(item => item.archivedAt))
    },
    async restore(id) {
      const db = loadDb()
      const row = db.tasks.find(item => item.id === id)
      if (!row) throw new Error('找不到该记录')
      row.archivedAt = undefined
      writeDb(db)
      return clone(row)
    },
    async providerStatus() {
      return { status: 'mock' as const }
    },
    async previewPrompt() {
      throw new Error('请连接后端服务生成英文提示词，或直接填写提示词')
    },
    async translatePrompt() {
      throw new Error('请连接后端服务读取中文参考')
    },
    async listByIds(ids) {
      await mockWait(0.25)
      const db = loadDb()
      syncTasks(db)
      const wanted = new Set(ids)
      return db.tasks.filter((task) => !task.archivedAt && wanted.has(task.id)).map(hydrateTask)
    },
    async list() {
      await mockWait(0.25)
      const db = loadDb()
      syncTasks(db)
      return db.tasks
        .filter((task) => !task.archivedAt)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(hydrateTask)
    },
    async get(id) {
      await mockWait(0.15)
      const db = loadDb()
      syncTasks(db)
      const task = db.tasks.find((item) => item.id === id)
      return task && !task.archivedAt ? hydrateTask(task) : null
    },
    async create(input, options) {
      await mockWait(0.7)
      const db = loadDb()
      const timestamp = nowISO()
      const draft = options.draftId ? db.tasks.find(item => item.id === options.draftId) : undefined
      if (options.draftId && (!draft || draft.archivedAt || draft.status !== 'draft' || draft.sourceType !== input.sourceType)) {
        throw new Error('草稿不可用，请重新打开')
      }
      const submitted = options.submit
      const settings = getSettings()
      const willFail = submitted && settings.simulateFailure
      const script = input.scriptId ? db.scripts.find((item) => item.id === input.scriptId) : undefined
      if (input.sourceType === 'script' && script?.status !== 'confirmed') {
        throw new Error('请选择已确认的训练脚本')
      }
      const sceneConfig = input.sceneConfig ?? {
        sceneType: script?.sceneConfig.sceneType ?? '其他自定义',
        complexity: '适中',
        visualStyle: [],
        sensoryPrefs: [],
        keyElements: [],
        avoidElements: [],
        characters: '',
      } satisfies SceneTask['sceneConfig']
      const task: SceneTask = {
        id: draft?.id ?? uid('task'),
        code: draft?.code ?? nextCode(db.tasks, 'RW'),
        verbatimPrompt: input.promptMode === 'verbatim',
        sourceType: input.sourceType,
        sceneName: input.sceneName,
        scenePurpose: input.scenePurpose ?? '',
        prompt: input.sourceType === 'script' ? undefined : input.prompt,
        learnerId: checkSceneOwner(db, { learnerId: script?.learnerId ?? input.learnerId, trainingGoalId: script?.goalId ?? input.trainingGoalId }),
        trainingGoalId: script?.goalId ?? input.trainingGoalId,
        scriptId: input.scriptId,
        imageReferences: prepareImageRefs(input.imageReferences),
        sceneConfig,
        status: submitted ? 'pending' : 'draft',
        progress: 0,
        createdAt: draft?.createdAt ?? timestamp,
        updatedAt: timestamp,
        submittedAt: submitted ? timestamp : undefined,
        isDemo: true,
        willFail,
      }
      if (submitted) validateTaskSubmission(task)
      if (draft) db.tasks[db.tasks.indexOf(draft)] = task
      else db.tasks.unshift(task)
      addActivity(db, {
        type: 'task',
        title: submitted ? '场景任务已提交' : '场景任务草稿已保存',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
      })
      writeDb(db)
      return hydrateTask(task)
    },
    async submit(id) {
      await mockWait(0.5)
      const db = loadDb()
      const task = db.tasks.find((item) => item.id === id)
      if (!task || task.archivedAt) throw new Error('未找到对应的场景任务')
      if (task.status !== 'draft') throw new Error('只能提交草稿任务')
      checkSceneOwner(db, task)
      validateTaskSubmission(task)
      const willFail = getSettings().simulateFailure
      const timestamp = nowISO()
      task.status = 'pending'
      task.progress = 0
      task.submittedAt = timestamp
      task.updatedAt = timestamp
      task.error = undefined
      task.result = undefined
      task.willFail = willFail
      addActivity(db, {
        type: 'task',
        title: '场景任务已提交',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
      })
      writeDb(db)
      return hydrateTask(task)
    },
    async retry(id) {
      await mockWait(0.5)
      const db = loadDb()
      const task = db.tasks.find((item) => item.id === id)
      if (!task) throw new Error('未找到对应的场景任务')
      if (task.notice?.code.startsWith('CANCEL_')) throw new Error('生成服务尚未确认停止')
      if (task.status !== 'failed' && task.status !== 'cancelled') throw new Error('只能重试失败或已取消的任务')
      checkSceneOwner(db, task)
      validateTaskSubmission(task)
      const timestamp = nowISO()
      task.status = 'pending'
      task.progress = 0
      task.submittedAt = timestamp
      task.updatedAt = timestamp
      task.completedAt = undefined
      task.error = undefined
      task.result = undefined
      task.assetId = undefined
      task.willFail = false
      addActivity(db, {
        type: 'task',
        title: '场景任务已重新提交',
        detail: task.sceneName,
        link: `/scenes/tasks/${task.id}`,
      })
      writeDb(db)
      return hydrateTask(task)
    },
    async cancel(id) {
      await mockWait(0.25)
      const db = loadDb()
      syncTasks(db)
      const task = db.tasks.find((item) => item.id === id)
      if (!task) throw new Error('未找到对应的场景任务')
      if (task.status === 'cancelled') return hydrateTask(task)
      if (!['pending', 'queued', 'generating'].includes(task.status)) {
        throw new Error('任务已结束或状态已变化，请刷新后查看')
      }
      task.status = 'cancelled'
      task.completedAt = task.updatedAt = nowISO()
      task.error = undefined
      task.willFail = false
      addActivity(db, {
        type: 'task', title: '场景任务已停止', detail: task.sceneName, link: `/scenes/tasks/${id}`,
      })
      writeDb(db)
      return hydrateTask(task)
    },
    async archive(id) {
      const db = loadDb()
      syncTasks(db)
      const task = db.tasks.find((item) => item.id === id)
      if (!task) throw new Error('未找到对应的场景任务')
      if (task.archivedAt) return
      if (['pending', 'queued', 'generating'].includes(task.status)) {
        throw new Error('请等待任务结束后再移除记录')
      }
      if (db.assets.some((asset) => asset.taskId === id && !asset.archivedAt)) {
        throw new Error('请先在资产库移除该任务生成的场景')
      }
      task.archivedAt = nowISO()
      for (const activity of db.activities) {
        if (activity.link === `/scenes/tasks/${id}` || activity.link === `/scenes/tasks/${id}/result`) {
          activity.link = undefined
        }
      }
      addActivity(db, { type: 'task', title: '场景任务记录已移除', detail: task.sceneName })
      writeDb(db)
    },
    async sync() {
      await mockWait(0.1)
      syncTasks(loadDb())
    },
  },

  assets: {
    async archived() {
      return clone(loadDb().assets.filter(item => item.archivedAt))
    },
    async restore(id) {
      const db = loadDb()
      const row = db.assets.find(item => item.id === id)
      if (!row) throw new Error('找不到该记录')
      row.archivedAt = undefined
      const task = db.tasks.find(item => item.id === row.taskId)
      if (task) task.archivedAt = undefined
      writeDb(db)
      return clone(row)
    },
    async archive(id) {
      const db = loadDb()
      const asset = db.assets.find((item) => item.id === id)
      if (!asset) throw new Error('未找到对应的场景资产')
      if (!asset.archivedAt) {
        asset.archivedAt = asset.updatedAt = nowISO()
        addActivity(db, { type: 'asset', title: '场景资产已移除', detail: asset.name })
        writeDb(db)
      }
      return clone(asset)
    },
    async searchOptions() {
      return sceneSearchGroups(searchableMockAssets())
    },
    async search({ keywords = [], query }) {
      await mockWait(0.3)
      return matchSceneAssets(searchableMockAssets(), keywords, query)
        .map(({ asset: { id, name, sceneType, description }, matchedKeywords }) => ({
          id, name, sceneType, description, matchedKeywords,
        }))
    },
    async getLibrary() {
      throw new Error('场景上架需要连接服务')
    },
    async updateLibrary() {
      throw new Error('场景上架需要连接服务')
    },
    async select() {
      throw new Error('场景资源不可用')
    },
    async getSelection() {
      throw new Error('未找到该场景选用记录')
    },
    async listTaskSelections() {
      return []
    },
    async list() {
      await mockWait()
      return clone(loadDb().assets.filter((asset) => !asset.archivedAt)).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    },
    async get(id) {
      await mockWait(0.2)
      const asset = loadDb().assets.find((item) => item.id === id)
      return asset && !asset.archivedAt ? clone(asset) : null
    },
    async update(id, patch) {
      await mockWait()
      const db = loadDb()
      const asset = db.assets.find((item) => item.id === id)
      if (!asset) throw new Error('未找到对应的场景资产')
      const { scriptVersion, ...changes } = patch
      if (patch.scriptId || patch.learnerId || scriptVersion) {
        const script = db.scripts.find(item => item.id === patch.scriptId)
        if (!script || script.status !== 'confirmed' || !script.steps.length || asset.scriptId ||
          script.version !== scriptVersion || script.learnerId !== patch.learnerId ||
          (asset.learnerId && asset.learnerId !== patch.learnerId) ||
          (asset.trainingGoalId && asset.trainingGoalId !== script.goalId) ||
          !patch.planJson?.steps.length || !db.learners.some(item => item.id === patch.learnerId && item.status !== 'archived')) {
          throw new Error('请核对训练脚本与学员')
        }
        asset.trainingGoalId = script.goalId
      }
      Object.assign(asset, changes, { updatedAt: nowISO() })
      writeDb(db)
      return clone(asset)
    },
  },

  activities: {
    async list() {
      await mockWait(0.2)
      return clone(loadDb().activities).sort(
        (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
      )
    },
  },

  uploads: {
    uploadMedia: uploadMediaMock,
    async uploadImage(file, onProgress) {
      if (!IMAGE_TYPES.includes(file.type)) {
        throw new Error('仅支持 JPG、PNG 或 WebP 格式的图片')
      }
      if (file.size > IMAGE_MAX_SIZE) {
        throw new Error('图片大小不能超过 2 MB')
      }
      const media = await uploadMediaMock(file, undefined, onProgress)
      const reference: ImageReference = {
        id: media.id,
        name: media.name,
        size: media.size,
        type: media.type,
        previewUrl: media.previewUrl,
      }
      return reference
    },
  },

  evidence: evidenceService,
  neuro: neuroService,
  settings: {
    get: getSettings,
    save: saveSettings,
    reset: resetSettings,
    async resetDemoData() {
      await mockWait(0.8)
      resetDb()
      resetSettings()
      imagePreviewCache.clear()
    },
  },
}
