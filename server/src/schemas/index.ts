import { z } from 'zod'
import { GOAL_SCENE_FIELDS, type GoalSceneField } from '../config/goalSceneOptions.js'
import { FUSION_DIMENSION_KEYS, LEGACY_DIMENSION_KEYS } from '../config/fusionConfig.js'

export const abilityDimensionKeys = LEGACY_DIMENSION_KEYS
export const dimensionKeySchema = z.enum(FUSION_DIMENSION_KEYS)

export const learnerStatusSchema = z.enum(['active', 'paused', 'archived'])
export const profileStatusSchema = z.enum(['unconfirmed', 'confirmed'])
export const goalStatusSchema = z.enum(['planning', 'in_progress', 'completed', 'archived'])
export const goalPrioritySchema = z.enum(['high', 'medium', 'low'])
export const scriptStatusSchema = z.enum(['draft', 'generated', 'confirmed', 'archived'])
export const sceneSourceTypeSchema = z.enum(['text', 'image', 'script'])
export const sceneTaskStatusSchema = z.enum([
  'draft',
  'pending',
  'queued',
  'generating',
  'succeeded',
  'failed',
  'cancelled',
])
export const sceneComplexitySchema = z.enum(['简洁', '适中', '丰富'])

const mediumText = z.string().trim().max(600)
const longText = z.string().trim().max(4000)
const stringArray = z.array(z.string().trim().min(1).max(80)).max(50)

export const paginationQuery = {
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
}

export const idParamsSchema = z.object({ id: z.string().min(1).max(64) })

/* ------------------------------- auth ---------------------------------- */

export const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入账号').max(100),
  password: z.string().min(1, '请输入密码').max(200),
})

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, '账号至少 3 位')
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, '账号只能包含字母、数字、点、下划线和连字符'),
  password: z.string().min(8, '密码至少 8 位').max(200),
  displayName: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'USER']).default('USER'),
})

export const registerUserSchema = createUserSchema.omit({ role: true }).strict()

/* ------------------------------ learner -------------------------------- */

const learnerFields = {
  name: z.string().trim().min(1, '请填写学员姓名或匿名编号').max(80),
  nickname: z.string().trim().max(80).optional(),
  ageGroup: z.string().trim().min(1, '请选择年龄段').max(40),
  status: learnerStatusSchema,
  traits: stringArray,
  interests: stringArray,
  communicationStyle: mediumText,
  promptPreference: mediumText,
  environmentNotes: longText,
  currentGoalText: mediumText,
  notes: longText,
}

export const learnerCreateSchema = z.object({
  ...learnerFields,
  status: z.enum(['active', 'paused']).default('active'),
  traits: learnerFields.traits.default([]),
  interests: learnerFields.interests.default([]),
  communicationStyle: learnerFields.communicationStyle.default(''),
  promptPreference: learnerFields.promptPreference.default(''),
  environmentNotes: learnerFields.environmentNotes.default(''),
  currentGoalText: learnerFields.currentGoalText.default(''),
  notes: learnerFields.notes.default(''),
})

export const learnerUpdateSchema = z.object({ ...learnerFields, status: z.enum(['active', 'paused']) }).partial()

export const learnerListQuery = z.object({
  ...paginationQuery,
  q: z.string().trim().max(120).optional(),
  status: learnerStatusSchema.optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
})

/* ---------------------------- assessment ------------------------------- */

const dimensionEntrySchema = z.object({
  score: z.number().int().min(1).max(5),
  description: z.string().max(2000).default(''),
  strengths: z.string().max(2000).default(''),
  concerns: z.string().max(2000).default(''),
  observation: z.string().max(2000).default(''),
})

export const scoresSchema = z.object({
  communication: dimensionEntrySchema,
  social: dimensionEntrySchema,
  attention: dimensionEntrySchema,
  emotion: dimensionEntrySchema,
  adaptation: dimensionEntrySchema,
  dailyLiving: dimensionEntrySchema,
  cognition: dimensionEntrySchema,
  learning: dimensionEntrySchema,
  // 融合层新增 4 维：人工评分表不录入，允许携带但非必填
  motorCoordination: dimensionEntrySchema.optional(),
  sensoryPerception: dimensionEntrySchema.optional(),
  executiveFunction: dimensionEntrySchema.optional(),
  peerPlay: dimensionEntrySchema.optional(),
})

export const assessmentCreateSchema = z.object({
  scores: scoresSchema,
  generalNotes: z.string().max(6000).default(''),
  author: z.string().trim().max(120).optional(),
})

/* ------------------------------ profile -------------------------------- */

export const profileGenerateSchema = z.object({
  assessmentId: z.string().min(1).optional(),
  extraNotes: z.string().max(6000).optional(),
})

export const profileUpdateSchema = z.object({
  summary: z.string().max(6000).optional(),
  strengths: stringArray.optional(),
  developmentAreas: stringArray.optional(),
  recommendations: stringArray.optional(),
  dimensionInsights: z.record(z.string(), z.string().max(4000)).optional(),
  observationSnapshot: z.string().max(6000).optional(),
})

export const profileListQuery = z.object({
  ...paginationQuery,
  learnerId: z.string().min(1).max(64).optional(),
  status: profileStatusSchema.optional(),
})

/* -------------------------------- goal --------------------------------- */

const targetDateSchema = z.string().trim().max(40).optional()

const sceneOption = (key: GoalSceneField) => {
  const field = GOAL_SCENE_FIELDS.find((entry) => entry.key === key)!
  return z.enum(field.options.map((option) => option.value), { error: `请选择有效的${field.label}` }).optional()
}

const goalSceneOptionsSchema = z.strictObject({
  venue: sceneOption('venue'),
  layout: sceneOption('layout'),
  visualCue: sceneOption('visualCue'),
  stimulation: sceneOption('stimulation'),
})

const goalFields = {
  learnerId: z.string().min(1, '请选择关联学员'),
  profileId: z.string().min(1).max(64).optional(),
  title: z.string().trim().min(1, '请填写训练目标名称').max(160),
  category: z.string().trim().max(60),
  description: z.string().trim().max(4000),
  successCriteria: z.string().trim().max(2000),
  relatedDimensions: z.array(dimensionKeySchema).max(12),
  sceneOptions: goalSceneOptionsSchema.optional(),
  priority: goalPrioritySchema,
  status: goalStatusSchema,
  targetDate: targetDateSchema,
}

export const goalCreateSchema = z.object({
  ...goalFields,
  profileId: goalFields.profileId,
  category: goalFields.category.default(''),
  description: goalFields.description.default(''),
  successCriteria: goalFields.successCriteria.default(''),
  relatedDimensions: goalFields.relatedDimensions.default([]),
  priority: goalFields.priority.default('medium'),
  status: goalFields.status.default('planning'),
})

export const goalUpdateSchema = z.object(goalFields).partial()

export const goalStatusSchemaBody = z.object({ status: goalStatusSchema })

export const goalListQuery = z.object({
  ...paginationQuery,
  learnerId: z.string().min(1).max(64).optional(),
  profileId: z.string().min(1).max(64).optional(),
  status: goalStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
})

/* ------------------------------- script -------------------------------- */

export const scriptStepSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  title: z.string().trim().min(1).max(200),
  trigger: z.string().trim().max(1000),
  prompt: z.string().trim().max(2000),
  expectedBehavior: z.string().trim().max(2000),
  completion: z.string().trim().max(2000),
  observationPoints: z.array(z.string().trim().min(1).max(200)).max(20),
})

export const scriptSceneConfigSchema = z.object({
  theme: z.string().trim().min(1).max(200),
  sceneType: z.string().trim().min(1).max(80),
  complexity: sceneComplexitySchema,
  stepCount: z.number().int().min(2).max(8),
  duration: z.number().int().min(5).max(60),
  promptStyle: z.string().trim().max(80),
  environmentPrefs: z.array(z.string().trim().min(1).max(120)).max(20),
  avoidElements: z.array(z.string().trim().min(1).max(120)).max(20),
})

const legacyScriptGenerateSchema = z.object({
  source: z.never().optional(),
  learnerId: z.string().min(1, '请选择学员'),
  goalId: z.string().min(1, '请选择训练目标'),
  goalTitle: z.string().trim().max(160).default(''),
  sceneConfig: scriptSceneConfigSchema,
  expectedBehavior: z.string().trim().max(2000).default(''),
  completionStandard: z.string().trim().max(2000).default(''),
  observationPoints: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  extraNotes: z.string().trim().max(4000).optional(),
})

export const promptScriptGenerateSchema = z.discriminatedUnion('source', [
  z.object({
    requestId: z.uuid().optional(),
    source: z.literal('goal'),
    learnerId: z.string().min(1, '请选择学员').max(64),
    goalId: z.string().min(1, '请选择训练目标').max(64),
  }).strict(),
  z.object({
    requestId: z.uuid().optional(),
    source: z.literal('profile'),
    learnerId: z.string().min(1, '请选择学员').max(64),
    recommendation: z.object({
      dimension: z.string().trim().min(1).max(80),
      evidenceText: z.string().trim().min(1).max(3000),
      goal: z.string().trim().min(1).max(300),
      layout: z.string().trim().min(1).max(600),
    }).strict().optional(),
  }).strict(),
])

export const scriptProfileEvidenceSchema = z.object({ learnerId: z.string().min(1).max(64) })

export const scriptGenerateSchema = z.union([promptScriptGenerateSchema, legacyScriptGenerateSchema])

const scriptContentFields = {
  name: z.string().trim().min(1).max(200),
  objective: z.string().trim().max(2000),
  scenarioSummary: z.string().trim().max(4000),
  preparation: z.array(z.string().trim().min(1).max(300)).max(30),
  environmentElements: z.array(z.string().trim().min(1).max(200)).max(30),
  steps: z.array(scriptStepSchema).min(1).max(20),
  sceneAdaptation: z.string().trim().max(4000),
  cautions: z.array(z.string().trim().min(1).max(300)).max(30),
  sceneConfig: scriptSceneConfigSchema,
}

export const scriptCreateSchema = z.object({
  learnerId: z.string().min(1),
  goalId: z.string().min(1),
  ...scriptContentFields,
  objective: scriptContentFields.objective.default(''),
  scenarioSummary: scriptContentFields.scenarioSummary.default(''),
  preparation: scriptContentFields.preparation.default([]),
  environmentElements: scriptContentFields.environmentElements.default([]),
  sceneAdaptation: scriptContentFields.sceneAdaptation.default(''),
  cautions: scriptContentFields.cautions.default([]),
  status: z.enum(['draft', 'generated']).default('draft'),
})

// PATCH 只更新传入的字段，不能继承创建时的默认值。
export const scriptUpdateSchema = z.object(scriptContentFields).partial()

export const scriptUpdateQuery = z.object({
  versionNote: z.string().trim().max(200).optional(),
})

export const scriptRegenerateSchema = scriptSceneConfigSchema.partial()

export const scriptListQuery = z.object({
  ...paginationQuery,
  learnerId: z.string().min(1).max(64).optional(),
  goalId: z.string().min(1).max(64).optional(),
  status: scriptStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
})

/* -------------------------------- scene -------------------------------- */

export const imageReferenceSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(260).optional(),
  size: z.number().int().min(0).max(50 * 1024 * 1024).optional(),
  type: z.string().max(100).optional(),
  previewUrl: z.string().max(2000).optional(),
})

export const sceneConfigSchema = z.object({
  theme: z.string().trim().max(200).optional(),
  sceneType: z.string().trim().min(1, '请选择场景类型').max(80),
  visualStyle: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  sensoryPrefs: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  keyElements: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  avoidElements: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  characters: z.string().trim().max(1000).default(''),
  complexity: sceneComplexitySchema.default('适中'),
})

export const sceneTaskCreateSchema = z.object({
  sourceType: sceneSourceTypeSchema,
  sceneName: z.string().trim().min(1, '请填写场景名称').max(200),
  scenePurpose: z.string().trim().max(1000).default(''),
  prompt: z.string().trim().max(6000).default(''),
  promptMode: z.literal('verbatim').optional(),
  learnerId: z.string().min(1).max(64).optional(),
  trainingGoalId: z.string().min(1).max(64).optional(),
  scriptId: z.string().min(1).max(64).optional(),
  imageReferences: z.array(imageReferenceSchema).max(5).default([]),
  sceneConfig: sceneConfigSchema.optional(),
  submit: z.boolean().default(false),
}).superRefine((value, ctx) => {
  if (value.promptMode && !value.prompt) {
    ctx.addIssue({ code: 'custom', path: ['prompt'], message: '请填写要发送的提示词' })
  }
  if (value.sourceType !== 'script' && !value.sceneConfig) {
    ctx.addIssue({ code: 'custom', path: ['sceneConfig'], message: '请填写场景配置' })
  }
})

export const scenePromptPreviewSchema = z.object({
  description: z.string().trim().min(1).max(6000),
  sceneConfig: sceneConfigSchema,
})

export const scenePromptTranslationSchema = z.object({
  prompt: z.string().trim().min(1).max(6000),
})

export const sceneTaskListQuery = z.object({
  archivedOnly: z.enum(['true', 'false']).optional(),
  ...paginationQuery,
  ids: z.string().max(3250).transform((text) => text.split(','))
    .pipe(z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)).min(1).max(50)).optional(),
  q: z.string().trim().max(120).optional(),
  status: sceneTaskStatusSchema.optional(),
  learnerId: z.string().min(1).max(64).optional(),
  scriptId: z.string().min(1).max(64).optional(),
  sourceType: sceneSourceTypeSchema.optional(),
})

export const assetUpdateSchema = z
  .object({
    scriptId: z.string().min(1).max(64),
    learnerId: z.string().min(1).max(64),
    scriptVersion: z.number().int().positive(),
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(4000),
    tags: z.array(z.string().trim().min(1).max(60)).max(30),
    note: z.string().trim().max(4000),
    representation: z.enum(['panorama', '3dgs', 'glb']),
    planJson: z.record(z.string(), z.unknown()).nullable(),
  })
  .partial()

export const assetListQuery = z.object({
  archivedOnly: z.enum(['true', 'false']).optional(),
  ...paginationQuery,
  q: z.string().trim().max(120).optional(),
  learnerId: z.string().min(1).max(64).optional(),
  scriptId: z.string().min(1).max(64).optional(),
  taskId: z.string().min(1).max(64).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
})

/* ------------------------------ activity ------------------------------- */

export const activityListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(80),
})

export type LoginInput = z.infer<typeof loginSchema>
export type LearnerCreateInput = z.infer<typeof learnerCreateSchema>
export type LearnerUpdateInput = z.infer<typeof learnerUpdateSchema>
export type AssessmentCreateInput = z.infer<typeof assessmentCreateSchema>
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>
export type GoalCreateInput = z.infer<typeof goalCreateSchema>
export type GoalUpdateInput = z.infer<typeof goalUpdateSchema>
export type ScriptGenerateInput = z.infer<typeof legacyScriptGenerateSchema>
export type PromptScriptGenerateInput = z.infer<typeof promptScriptGenerateSchema>
export type ScriptCreateInput = z.infer<typeof scriptCreateSchema>
export type ScriptUpdateInput = z.infer<typeof scriptUpdateSchema>
export type SceneTaskCreateInput = z.infer<typeof sceneTaskCreateSchema>
export type ImageReferenceInput = z.infer<typeof imageReferenceSchema>
export type SceneConfigInput = z.infer<typeof sceneConfigSchema>
export type AssetUpdateInput = z.infer<typeof assetUpdateSchema>

/* ------------------------ 多模态证据 / 融合 / 交互反馈 ------------------ */

export const observationKindSchema = z.enum([
  'handwriting_image',
  'speech_audio',
  'motion_video',
  'interaction_log',
])

export const evidenceSourceSchema = z.enum([
  'manual',
  'questionnaire',
  'handwriting',
  'speech',
  'motion',
  'interaction',
  'multimodal',
])

export const analyzerKindSchema = z.enum([
  'handwriting',
  'speech',
  'motion',
  'interaction',
  'multimodal',
])

export const multimodalAssetKindSchema = z.enum([
  'handwriting_image',
  'speech_audio',
  'motion_video',
])

/** 多模态联合样本：先逐个上传证据文件，再用 fileId 创建 2–3 个资产的联合样本。 */
export const multimodalSampleCreateSchema = z
  .object({
    learnerId: z.string().min(1).max(64),
    assessmentId: z.string().max(64).optional(),
    guardianConsent: z.boolean().default(false),
    assets: z
      .array(
        z.object({
          fileId: z.string().min(1).max(64),
          kind: multimodalAssetKindSchema,
        }),
      )
      .min(2)
      .max(3),
  })
  .superRefine((value, ctx) => {
    const kinds = new Set<string>()
    const fileIds = new Set<string>()
    value.assets.forEach((asset, index) => {
      if (kinds.has(asset.kind)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['assets', index, 'kind'],
          message: '每种模态最多上传一个文件',
        })
      }
      kinds.add(asset.kind)
      if (fileIds.has(asset.fileId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['assets', index, 'fileId'],
          message: '同一文件不能重复提交',
        })
      }
      fileIds.add(asset.fileId)
    })
  })

export type MultimodalSampleCreateInput = z.infer<typeof multimodalSampleCreateSchema>

export const handwritingContextSchema = z.object({
  task: z.string().trim().min(1).max(300),
  support: z.enum(['notCompleted', 'partial', 'prompted', 'briefPrompt', 'independent']).optional(),
})

export const observationScoreSchema = z.object({
  key: z.string().trim().min(1).max(120),
  score: z.number().min(1).max(5),
  confidence: z.number().min(0).max(1),
  indicators: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  evidenceText: z.string().max(1000).default(''),
})

/** 保留模型输出的原分。仅校验可展示的一位小数精度。 */
export const analyzerScoreSchema = z.number().min(1).max(5).multipleOf(0.1, '样本评分最多保留一位小数')

export const sampleRatingBasisSchema = z.object({
  method: z.enum(['observedOutcome', 'recordedSupport']),
  task: z.string().trim().min(4).max(180),
  rationale: z.string().trim().min(8).max(360),
  attainment: z.enum(['essentialGap', 'minorDeviation', 'complete']).optional(),
})

/** 外部 Analyzer 服务返回结构（real Provider 用此严格校验） */
export const analyzerDimensionResultSchema = z.object({
  key: dimensionKeySchema,
  score: analyzerScoreSchema,
  confidence: z.number().min(0).max(1),
  indicators: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  evidenceText: z.string().trim().min(8).max(360),
  ratingBasis: sampleRatingBasisSchema,
})

export const analyzerResultSchema = z.object({
  jobId: z.string().min(1).max(200),
  analyzerId: z.string().min(1).max(120),
  analyzerVersion: z.string().min(1).max(40),
  status: z.enum(['succeeded', 'failed']),
  dimensions: z.array(analyzerDimensionResultSchema).max(20).default([]),
  warnings: z.array(z.string().max(300)).max(20).default([]),
  unableToScore: z.string().trim().min(8).max(400).optional(),
  sampleObservation: z.string().trim().min(1).max(500).optional(),
  error: z.object({ code: z.string().max(80), message: z.string().max(500) }).optional(),
})

/** 单次证据写入（mock-inject / Analyzer 结果落库） */
export const evidenceCreateSchema = z.object({
  learnerId: z.string().min(1).max(64),
  source: z.enum([
    'questionnaire',
    'handwriting',
    'speech',
    'motion',
    'interaction',
    'multimodal',
  ]),
  dimensionKey: dimensionKeySchema,
  score: z.number().min(1).max(5),
  confidence: z.number().min(0).max(1).default(0.5),
  summary: z.string().max(1000).default(''),
  sampleId: z.string().max(64).optional(),
  features: z.record(z.string(), z.unknown()).optional(),
  jobId: z.string().max(200).optional(),
})

/** 测试题参考评分提交：同一 resultId 幂等，新结果会替代旧问卷证据 */
export const questionnaireResultCreateSchema = z.object({
  resultId: z.string().min(1).max(120),
  mode: z.enum(['quick', 'full']),
  createdAt: z.string().min(1).max(40).optional(),
  totalPercent: z.number().min(0).max(100),
  dimensions: z
    .array(
      z.object({
        key: dimensionKeySchema,
        percent: z.number().min(0).max(100),
        rating: z.number().min(1).max(5),
      }),
    )
    .min(1)
    .max(12),
})

/** 交互任务完成上报（上报即触发评分 → 画像修订闭环） */
export const interactionEvidenceCreateSchema = z.object({
  expectedUserId: z.string().min(1).max(120).optional(),
  learnerId: z.string().min(1).max(64),
  sessionId: z.string().max(120).optional(),
  scriptId: z.string().max(64).optional(),
  taskId: z.string().max(64).optional(),
  stepId: z.string().max(64).optional(),
  eventType: z
    .enum(['task_completed', 'step_completed', 'prompt_used', 'abandoned'])
    .default('task_completed'),
  metrics: z.object({
    completed: z.boolean().optional(),
    attempts: z.number().int().min(0).max(1000).optional(),
    promptCount: z.number().int().min(0).max(1000).optional(),
    durationMs: z.number().int().min(0).optional(),
    accuracy: z.number().min(0).max(1).optional(),
    latencyMs: z.number().int().min(0).optional(),
    steps: z.array(z.object({
      stepId: z.string().min(1).max(200),
      stepTitle: z.string().max(1000),
      startedAt: z.iso.datetime(),
      endedAt: z.iso.datetime(),
      latencyMs: z.number().int().nonnegative(),
      helpLevel: z.number().int().min(0).max(5),
      result: z.enum(['independent', 'prompted', 'not_completed', 'abandoned']),
      note: z.string().max(300),
    })).min(1).max(1000).optional(),
    // 会话汇总上报平均等级，单步上报实际等级。
    helpLevel: z.number().min(0).max(5).optional(),
    abandoned: z.boolean().optional(),
    emotionEvents: z.array(z.string().max(120)).max(50).optional(),
  }).default({}),
  observationScores: z.array(observationScoreSchema).max(30).default([]),
  idempotencyKey: z.string().min(1).max(200).optional(),
}).superRefine(({ eventType, sessionId, stepId, metrics }, ctx) => {
  const session = !!sessionId && stepId === undefined &&
    (eventType === 'task_completed' || eventType === 'abandoned')
  if (metrics.steps && !session) {
    ctx.addIssue({ code: 'custom', path: ['metrics', 'steps'], message: '逐步记录需要对应的训练会话' })
  }
  if (metrics.helpLevel === undefined) return
  if (!Number.isInteger(metrics.helpLevel * (session ? 10 : 1))) {
    ctx.addIssue({
      code: 'custom',
      path: ['metrics', 'helpLevel'],
      message: session ? '平均提示等级最多保留一位小数' : '单步提示等级必须为整数',
    })
  }
})

export const fusionOverrideSchema = z.object({
  fusionId: z.string().min(1).max(64),
  dimensionKey: dimensionKeySchema,
  score: z.number().min(1).max(5),
  reason: z.string().trim().min(1).max(1000),
})

export const evidenceListQuery = z.object({
  ...paginationQuery,
  learnerId: z.string().min(1).max(64).optional(),
  source: evidenceSourceSchema.optional(),
  status: z.string().max(30).optional(),
})

export type EvidenceCreateInput = z.infer<typeof evidenceCreateSchema>
export type QuestionnaireResultCreateInput = z.infer<typeof questionnaireResultCreateSchema>
export type InteractionEvidenceCreateInput = z.infer<typeof interactionEvidenceCreateSchema>
export type AnalyzerResultInput = z.infer<typeof analyzerResultSchema>
export type FusionOverrideInput = z.infer<typeof fusionOverrideSchema>
