import type {
  AbilityAssessment,
  AbilityEvidence,
  AbilityProfile,
  Activity,
  AnalyzerKind,
  AnalyzerResult,
  AppSettings,
  AssessmentFusion,
  EvidenceSource,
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
  SceneAsset,
  SceneTask,
  ScriptGenerationInput,
  ScriptStep,
  TrainingGoal,
  TrainingScript,
} from '@/types'
import {
  ABILITY_DIMENSIONS,
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_DIMENSIONS,
  LEGACY_DIMENSION_KEYS,
  OBSERVATION_TO_DIMENSION,
  SOURCE_TYPE_LABELS,
} from '@/lib/constants'
import { fuseScores, round1 } from '@/lib/fusion'
import type { FusionInputRow } from '@/lib/fusion'
import { clamp, delay, hashString, truncate, uid } from '@/lib/utils'
import type { EvidenceService, MediaUploadOptions, TrainingServices } from '../contracts'
import { getSettings, resetSettings, saveSettings } from '../settingsStore'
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

function nextCode(codes: string[], prefix: string) {
  const max = codes.reduce((current, code) => {
    const sequence = Number(code.split('-').pop())
    return Number.isFinite(sequence) ? Math.max(current, sequence) : current
  }, 0)
  return `${prefix}-${String(max + 1).padStart(3, '0')}`
}

function findLearner(db: MockDatabase, id: string): Learner {
  const learner = db.learners.find((item) => item.id === id)
  if (!learner) throw new Error('未找到对应的学员档案')
  return learner
}

function findGoal(db: MockDatabase, id: string): TrainingGoal | null {
  return db.goals.find((item) => item.id === id) ?? null
}

const dimensionRecommendations: Record<string, string> = {
  communication: '从 3–5 秒等待与简短句式提示开始，鼓励在熟悉情境中主动表达。',
  social: '先安排两人一组的结构化互动，再逐步增加同伴数量与轮次。',
  attention: '减少桌面与背景干扰，将任务拆分为 5–8 分钟的小段。',
  emotion: '在情绪出现后使用表情卡帮助命名，避免对情绪作对错评价。',
  adaptation: '活动变化前提前预告，并保留固定的过渡信号与缓冲时间。',
  dailyLiving: '使用视觉流程卡呈现步骤，并在完成后一起检查结果。',
  cognition: '将多步指令拆分为单步或两步，并配合具体图示说明。',
  learning: '优先使用视觉材料与动手活动，并与学员现有兴趣建立联系。',
}

function scoreSentence(score: number) {
  if (score >= 5) return '该维度当前表现稳定且主动，可作为训练中的优势资源。'
  if (score >= 4) return '该维度在多数情境中表现良好，可在此基础上逐步增加难度。'
  if (score >= 3) return '该维度在提示与结构化支持下基本可以完成。'
  if (score >= 2) return '该维度目前需要较多提示与支持。'
  return '该维度目前需要持续支持，建议拆分目标逐步练习。'
}

function buildProfile(
  learner: Learner,
  assessment: AbilityAssessment,
  extraNotes?: string,
): AbilityProfile {
  const entries = ABILITY_DIMENSIONS.map((dimension) => ({
    ...dimension,
    entry: assessment.scores[dimension.key],
  }))
  const strongest = [...entries].sort((a, b) => b.entry.score - a.entry.score).slice(0, 2)
  const focus = [...entries].sort((a, b) => a.entry.score - b.entry.score).slice(0, 2)

  const summary = `从本次能力信息与补充观察看，${learner.name}在${strongest[0].name}、${strongest[1].name}方面表现相对稳定，${focus[0].name}、${focus[1].name}仍有进一步练习空间。${
    learner.traits.length ? `结合“${learner.traits.slice(0, 2).join('、')}”等个人特点，` : ''
  }建议先从结构清晰、干扰较少的情境开始练习。`

  const strengths = Array.from(
    new Set([
      ...strongest.map((item) => item.entry.strengths).filter(Boolean),
      learner.interests.length ? `对${learner.interests.slice(0, 2).join('、')}等活动有兴趣，可作为练习切入点` : '',
    ]),
  )
    .filter(Boolean)
    .slice(0, 4)

  const developmentAreas = Array.from(
    new Set(focus.map((item) => item.entry.concerns).filter(Boolean)),
  ).slice(0, 4)

  const recommendations = Array.from(
    new Set([
      ...focus.map((item) => dimensionRecommendations[item.key]),
      learner.promptPreference ? `提示方式建议：${learner.promptPreference}` : '',
      '记录每次练习中的提示次数与回应方式，按周回顾变化。',
    ]),
  )
    .filter(Boolean)
    .slice(0, 5)

  const dimensionInsights = {} as AbilityProfile['dimensionInsights']
  for (const item of entries) {
    dimensionInsights[item.key] = `${scoreSentence(item.entry.score)}${item.entry.description}`
  }

  return {
    id: uid('profile'),
    learnerId: learner.id,
    assessmentId: assessment.id,
    createdAt: nowISO(),
    updatedAt: nowISO(),
    status: 'unconfirmed',
    summary,
    strengths,
    developmentAreas,
    recommendations,
    dimensionInsights,
    observationSnapshot:
      extraNotes?.trim() ||
      assessment.generalNotes ||
      '本次分析基于能力信息录入记录生成，可作为进一步观察的参考。',
    generatedBy: 'mock',
    isDemo: true,
  }
}

/** 以融合结果构造叙述输入，确保画像文字与十二维分数同源。 */
function assessmentFromFusion(
  learnerId: string,
  fusion: AssessmentFusion,
): AbilityAssessment {
  const scores = {} as AbilityAssessment['scores']
  for (const dimension of ABILITY_DIMENSIONS) {
    const fused = fusion.dimensions.find((item) => item.key === dimension.key)
    scores[dimension.key] = {
      score: Math.min(5, Math.max(1, Math.round(fused?.score ?? 3))),
      description: '',
      strengths: '',
      concerns: '',
      observation: '',
    }
  }
  return {
    id: uid('assessment'),
    learnerId,
    createdAt: fusion.createdAt,
    author: '证据融合',
    scores,
    generalNotes: '根据多模态证据自动生成',
  }
}

/** 自动画像：优先更新该学员最新一条画像，没有则创建；状态自动确认。 */
function upsertAutoProfile(
  db: MockDatabase,
  learnerId: string,
  fusion: AssessmentFusion,
  extraNotes?: string,
): { profile: AbilityProfile; created: boolean } {
  const learner = findLearner(db, learnerId)
  const assessment = assessmentFromFusion(learnerId, fusion)
  const built = buildProfile(learner, assessment, extraNotes)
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
  hydrated.imageReferences = hydrated.imageReferences.map((ref) => ({
    ...ref,
    previewUrl: ref.previewUrl || imagePreviewCache.get(ref.id),
  }))
  return hydrated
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
    name: task.sceneName,
    sceneType: task.sceneConfig.sceneType,
    description: task.scenePurpose || truncate(task.prompt, 90),
    learnerId: task.learnerId,
    trainingGoalId: task.trainingGoalId,
    scriptId: task.scriptId,
    sourceType: task.sourceType,
    createdAt: nowISO(),
    updatedAt: nowISO(),
    tags: [task.sceneConfig.sceneType, SOURCE_TYPE_LABELS[task.sourceType], '演示场景'],
    previewSeed: `${task.id}:${task.sceneName}:${hashString(task.prompt)}`,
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
      progress = 2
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
        previewSeed: `${task.id}:${task.sceneName}:${hashString(task.prompt)}`,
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
}

const OBSERVATION_ANALYZER: Record<ObservationKind, AnalyzerKind> = {
  handwriting_image: 'handwriting',
  speech_audio: 'speech',
  motion_video: 'motion',
  interaction_log: 'interaction',
}

interface AnalyzerRule {
  source: Exclude<EvidenceSource, 'manual'>
  dimensions: FusionDimensionKey[]
  analyzerId: string
}

/** 4 类确定性识别规则（内置 Provider，可替换为外部分析服务）。 */
const ANALYZER_RULES: Record<AnalyzerKind, AnalyzerRule> = {
  handwriting: {
    source: 'handwriting',
    dimensions: ['motorCoordination', 'cognition', 'attention'],
    analyzerId: 'handwriting-heuristic',
  },
  speech: {
    source: 'speech',
    dimensions: ['communication', 'social', 'emotion'],
    analyzerId: 'speech-heuristic',
  },
  motion: {
    source: 'motion',
    dimensions: ['motorCoordination', 'sensoryPerception', 'attention'],
    analyzerId: 'motion-heuristic',
  },
  interaction: {
    source: 'interaction',
    dimensions: ['executiveFunction', 'peerPlay', 'adaptation'],
    analyzerId: 'interaction-heuristic',
  },
}

function byCreatedDesc<T extends { createdAt: string }>(a: T, b: T): number {
  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
}

function deterministicUnit(seed: string, salt: number): number {
  return (Math.abs(hashString(`${seed}:${salt}`)) % 1000) / 1000
}

function analyzeByKind(kind: ObservationKind, sampleId: string): AnalyzerResult {
  const rule = ANALYZER_RULES[OBSERVATION_ANALYZER[kind]]
  const dimensions = rule.dimensions.map((key, index) => {
    const score = round1(2.4 + deterministicUnit(sampleId, index) * 1.9)
    const confidence = round1(0.55 + deterministicUnit(sampleId, index + 7) * 0.3)
    return {
      key,
      score,
      confidence,
      indicators: { sampleId, deterministic: true },
      evidenceText: `识别结果：${key} 维度得分 ${score}（置信度 ${confidence}）。`,
    }
  })
  return {
    jobId: uid('job'),
    analyzerId: rule.analyzerId,
    analyzerVersion: '1.0.0',
    status: 'succeeded',
    dimensions,
    warnings: [],
  }
}

function scoreMapFromDimensions(dimensions: FusionDimensionScore[]): Record<string, number> {
  return Object.fromEntries(
    FUSION_DIMENSIONS.map((dimension) => [
      dimension.key,
      dimensions.find((item) => item.key === dimension.key)?.score ?? 3,
    ]),
  )
}

function collectFusionRows(db: MockDatabase, learnerId: string): FusionInputRow[] {
  return db.abilityEvidences
    .filter((item) => item.learnerId === learnerId && item.status === 'active')
    .map((item) => ({
      source: item.source,
      score: item.score,
      confidence: item.confidence,
      weight: item.weight,
      evidenceId: item.id,
      createdAt: item.createdAt,
      status: item.status,
      dimensionKey: item.dimensionKey,
    }))
}

function latestAssessmentForDb(db: MockDatabase, learnerId: string): AbilityAssessment | undefined {
  return db.assessments
    .filter((item) => item.learnerId === learnerId)
    .sort(byCreatedDesc)[0]
}

function manualScoresFor(db: MockDatabase, learnerId: string): Partial<Record<FusionDimensionKey, number>> {
  const assessment = latestAssessmentForDb(db, learnerId)
  if (!assessment) return {}
  const manual: Partial<Record<FusionDimensionKey, number>> = {}
  for (const key of LEGACY_DIMENSION_KEYS) {
    const score = assessment.scores[key]?.score
    if (score && score >= 1) manual[key] = score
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
    assessmentId: latestAssessmentForDb(db, learnerId)?.id ?? '',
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
    const rule = ANALYZER_RULES[OBSERVATION_ANALYZER[input.kind]]
    const sample: ObservationSample = {
      id: uid('sample'),
      learnerId: input.learnerId,
      assessmentId: input.assessmentId,
      fileName: file.name,
      kind: input.kind,
      status: 'pending',
      analyzerMode: 'mock',
      analyzerId: rule.analyzerId,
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
  async analyzeSample(sampleId) {
    await mockWait(1.2)
    const db = loadDb()
    const sample = db.observationSamples.find((item) => item.id === sampleId)
    if (!sample) throw new Error('未找到对应的观察样本')
    const rule = ANALYZER_RULES[OBSERVATION_ANALYZER[sample.kind]]
    const result = analyzeByKind(sample.kind, sampleId)
    // 重复分析时作废旧证据，保证幂等
    for (const evidence of db.abilityEvidences) {
      if (evidence.sampleId === sampleId) evidence.status = 'superseded'
    }
    const createdAt = nowISO()
    for (const dimension of result.dimensions) {
      db.abilityEvidences.push({
        id: uid('evidence'),
        learnerId: sample.learnerId,
        sampleId: sample.id,
        source: rule.source,
        dimensionKey: dimension.key,
        score: dimension.score,
        confidence: dimension.confidence,
        weight: DIMENSION_SOURCE_WEIGHTS[dimension.key]?.[rule.source] ?? 0.5,
        features: dimension.indicators,
        summary: dimension.evidenceText,
        generatedBy: 'mock',
        status: 'active',
        createdAt,
      })
    }
    sample.status = 'succeeded'
    sample.summary = `已识别 ${result.dimensions.length} 个维度（${rule.analyzerId}）。`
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
      const summary = `测试题参考评分（${modeLabel}）· ${label}关注指数 ${dimension.percent}/100，换算评分 ${dimension.rating}/5。`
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
    const { profile } = upsertAutoProfile(db, input.learnerId, fusion)
    const revision =
      db.profileRevisions.filter((item) => item.profileId === profile.id).length + 1
    db.profileRevisions.push({
      id: uid('revision'),
      profileId: profile.id,
      revision,
      action: 'questionnaire',
      snapshot: { before: beforeScores, after: afterScores },
      note: `测试题参考评分（${modeLabel}）已计入十二维融合：关注指数 ${input.totalPercent}/100，更新 ${created.length} 个维度。`,
      createdAt: fusion.createdAt,
    })
    addActivity(db, {
      type: 'profile',
      title: '测试题参考评分已计入，画像已自动更新',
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

    // 观察要点 → 融合维度 → 写入证据行
    for (const observation of evidence.observationScores) {
      for (const dimensionKey of OBSERVATION_TO_DIMENSION[observation.key] ?? []) {
        db.abilityEvidences.push({
          id: uid('evidence'),
          learnerId: input.learnerId,
          source: 'interaction',
          dimensionKey,
          score: observation.score,
          confidence: observation.confidence,
          weight: DIMENSION_SOURCE_WEIGHTS[dimensionKey]?.interaction ?? 0.5,
          features: { observationKey: observation.key, eventType: input.eventType },
          summary: observation.evidenceText || `交互评分：${observation.key}`,
          generatedBy: 'mock',
          status: 'active',
          createdAt: evidence.createdAt,
        })
      }
    }
    if (evidence.observationScores.length === 0) {
      db.abilityEvidences.push({
        id: uid('evidence'),
        learnerId: input.learnerId,
        source: 'interaction',
        dimensionKey: 'executiveFunction',
        score,
        confidence,
        weight: DIMENSION_SOURCE_WEIGHTS.executiveFunction?.interaction ?? 0.9,
        features: { eventType: input.eventType },
        summary: '场景交互评分（无观察要点明细）。',
        generatedBy: 'mock',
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
      note: '场景交互评分触发画像自动更新。',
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
      note: created
        ? '场景交互自动生成画像。'
        : '交互评分反馈：按融合算法重算十二维，画像自动确认。',
      createdAt: fusion.createdAt,
    })
    addActivity(db, {
      type: 'profile',
      title: '交互评分已应用，画像已自动更新',
      detail: '画像已自动确认',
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
    const override: FusionOverride = {
      id: uid('override'),
      fusionId: fusion.id,
      dimensionKey: input.dimensionKey,
      score: input.score,
      reason: input.reason,
      createdAt: nowISO(),
    }
    db.fusionOverrides.push(override)
    const dimension = fusion.dimensions.find((item) => item.key === input.dimensionKey)
    if (dimension) {
      dimension.score = round1(input.score)
      dimension.override = round1(input.score)
    }
    fusion.overallScore = round1(
      fusion.dimensions.reduce((sum, item) => sum + item.score, 0) / fusion.dimensions.length,
    )
    const legacy = fusion.dimensions.filter((item) =>
      LEGACY_DIMENSION_KEYS.includes(item.key as (typeof LEGACY_DIMENSION_KEYS)[number]),
    )
    fusion.legacyOverallScore = round1(
      legacy.reduce((sum, item) => sum + item.score, 0) / legacy.length,
    )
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

export const mockServices: TrainingServices = {
  learners: {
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
      const learner: Learner = {
        ...input,
        id: uid('learner'),
        code: nextCode(
          db.learners.map((item) => item.code),
          'XS-2026',
        ),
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
      return clone(loadDb().assessments).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    },
    async listByLearner(learnerId) {
      await mockWait(0.25)
      return clone(
        loadDb()
          .assessments.filter((item) => item.learnerId === learnerId)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      )
    },
    async save(input) {
      await mockWait(0.8)
      const db = loadDb()
      const learner = findLearner(db, input.learnerId)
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
      const content = buildScriptContent(input, learner, input.sceneConfig)
      const timestamp = nowISO()
      const script: TrainingScript = {
        id: uid('script'),
        code: nextCode(
          db.scripts.map((item) => item.code),
          'JB-2026',
        ),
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
        code: nextCode(
          db.scripts.map((item) => item.code),
          'JB-2026',
        ),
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
    async list() {
      await mockWait(0.25)
      const db = loadDb()
      syncTasks(db)
      return clone(db.tasks)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(hydrateTask)
    },
    async get(id) {
      await mockWait(0.15)
      const db = loadDb()
      syncTasks(db)
      const task = db.tasks.find((item) => item.id === id)
      return task ? hydrateTask(task) : null
    },
    async create(input, options) {
      await mockWait(0.7)
      const db = loadDb()
      const timestamp = nowISO()
      const submitted = options.submit
      const settings = getSettings()
      const willFail = submitted && settings.simulateFailure
      const sceneConfig = { ...input.sceneConfig }
      const task: SceneTask = {
        id: uid('task'),
        code: nextCode(
          db.tasks.map((item) => item.code),
          'RW-2026',
        ),
        sourceType: input.sourceType,
        sceneName: input.sceneName,
        scenePurpose: input.scenePurpose,
        prompt: input.prompt,
        learnerId: input.learnerId,
        trainingGoalId: input.trainingGoalId,
        scriptId: input.scriptId,
        imageReferences: prepareImageRefs(input.imageReferences),
        sceneConfig,
        status: submitted ? 'pending' : 'draft',
        progress: submitted ? 2 : 0,
        createdAt: timestamp,
        updatedAt: timestamp,
        submittedAt: submitted ? timestamp : undefined,
        isDemo: true,
        willFail,
      }
      db.tasks.unshift(task)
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
      if (!task) throw new Error('未找到对应的场景任务')
      const willFail = getSettings().simulateFailure
      const timestamp = nowISO()
      task.status = 'pending'
      task.progress = 2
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
      const timestamp = nowISO()
      task.status = 'pending'
      task.progress = 2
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
    async sync() {
      await mockWait(0.1)
      syncTasks(loadDb())
    },
  },

  assets: {
    async list() {
      await mockWait()
      return clone(loadDb().assets).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    },
    async get(id) {
      await mockWait(0.2)
      const asset = loadDb().assets.find((item) => item.id === id)
      return asset ? clone(asset) : null
    },
    async update(id, patch) {
      await mockWait()
      const db = loadDb()
      const asset = db.assets.find((item) => item.id === id)
      if (!asset) throw new Error('未找到对应的场景资产')
      Object.assign(asset, patch, { updatedAt: nowISO() })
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
  settings: {
    get(): AppSettings {
      return getSettings()
    },
    save(patch) {
      return saveSettings(patch)
    },
    reset() {
      return resetSettings()
    },
    async resetDemoData() {
      await mockWait(0.8)
      resetDb()
      resetSettings()
      imagePreviewCache.clear()
    },
  },
}
