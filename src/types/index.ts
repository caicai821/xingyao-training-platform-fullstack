import type { GoalSceneOptions } from '../../server/src/config/goalSceneOptions'
import type { SceneRepresentation, SceneTrainingPlan } from './training'
import type { MonthlyDimensionInsights } from '../../server/src/config/monthlyDimensionInsights'
import type { SceneRoamPreview } from '../../server/src/schemas/sceneLibrary'

export type AbilityDimensionKey =
  | 'communication'
  | 'social'
  | 'attention'
  | 'emotion'
  | 'adaptation'
  | 'dailyLiving'
  | 'cognition'
  | 'learning'

export type LearnerStatus = 'active' | 'paused' | 'archived'

export interface Learner {
  id: string
  code: string
  name: string
  nickname?: string
  ageGroup: string
  status: LearnerStatus
  traits: string[]
  interests: string[]
  communicationStyle: string
  promptPreference: string
  environmentNotes: string
  currentGoalText: string
  notes: string
  createdAt: string
  updatedAt: string
  lastAssessmentAt?: string
}

export type LearnerInput = Omit<
  Learner,
  'id' | 'code' | 'createdAt' | 'updatedAt' | 'lastAssessmentAt'
>

export interface DimensionEntry {
  score: number
  description: string
  strengths: string
  concerns: string
  observation: string
}

export type AbilityScores = Record<AbilityDimensionKey, DimensionEntry>

export interface AbilityAssessment {
  id: string
  learnerId: string
  createdAt: string
  author: string
  isDemo?: boolean
  scores: AbilityScores
  generalNotes: string
}

export type ProfileStatus = 'unconfirmed' | 'confirmed'

export interface AbilityProfile {
  id: string
  learnerId: string
  assessmentId: string | null
  createdAt: string
  updatedAt: string
  status: ProfileStatus
  summary: string
  strengths: string[]
  developmentAreas: string[]
  recommendations: string[]
  dimensionInsights: Partial<Record<FusionDimensionKey, string>>
  monthlyDimensionInsights?: MonthlyDimensionInsights
  observationSnapshot: string
  generatedBy: 'mock' | 'api'
  isDemo: boolean
  confirmedAt?: string
  /** 融合层快照（12 维）；旧画像为 undefined，前端需回退到 8 维人工分 */
  fusionId?: string
  fusionSnapshot?: AssessmentFusion
  feedbackCount?: number
  lastFeedbackAt?: string
}

export interface AbilityProfileInput {
  learnerId: string
  assessmentId?: string
  extraNotes?: string
}

export type GoalStatus = 'planning' | 'in_progress' | 'completed' | 'archived'
export type GoalPriority = 'high' | 'medium' | 'low'

export interface TrainingGoal {
  id: string
  learnerId: string
  title: string
  category: string
  description: string
  successCriteria: string
  relatedDimensions: FusionDimensionKey[]
  sceneOptions?: GoalSceneOptions
  priority: GoalPriority
  status: GoalStatus
  targetDate?: string
  createdAt: string
  updatedAt: string
  profileId?: string
}

export type TrainingGoalInput = Omit<TrainingGoal, 'id' | 'createdAt' | 'updatedAt'>

export type ScriptStatus = 'draft' | 'generated' | 'confirmed' | 'archived'
export type SceneComplexity = '简洁' | '适中' | '丰富'

export interface ScriptSceneConfig {
  theme: string
  sceneType: string
  complexity: SceneComplexity
  stepCount: number
  duration: number
  promptStyle: string
  environmentPrefs: string[]
  avoidElements: string[]
}

export interface ScriptStep {
  id: string
  title: string
  trigger: string
  prompt: string
  expectedBehavior: string
  completion: string
  observationPoints: string[]
}

export interface ScriptVersion {
  id: string
  version: number
  savedAt: string
  name: string
  objective: string
  scenarioSummary: string
  steps: ScriptStep[]
  note: string
}

export type ScriptSourceDetails =
  | (Pick<TrainingGoal, 'title' | 'category' | 'description' | 'successCriteria' | 'relatedDimensions' | 'sceneOptions'> & { kind: 'goal' })
  | { kind: 'profile'; descriptions: { name: string; text: string }[]; recommendation?: ScriptSceneRecommendation }

export interface ScriptSceneRecommendation {
  dimension: string
  evidenceText: string
  goal: string
  layout: string
}

export interface TrainingScript {
  id: string
  code: string
  learnerId: string
  goalId?: string
  source?: 'legacy' | 'goal' | 'profile'
  sourceDetails?: ScriptSourceDetails
  profileWindowStart?: string
  profileWindowEnd?: string
  name: string
  objective: string
  scenarioSummary: string
  status: ScriptStatus
  version: number
  preparation: string[]
  environmentElements: string[]
  steps: ScriptStep[]
  sceneAdaptation: string
  cautions: string[]
  sceneConfig: ScriptSceneConfig
  createdAt: string
  updatedAt: string
  history: ScriptVersion[]
  generatedBy: 'mock' | 'api'
  isDemo: boolean
  confirmedAt?: string
  /** 生成脚本时所用画像融合快照，用于提示「画像已更新，建议重新生成」 */
  profileFusionId?: string
}

export type PromptScriptGenerationInput =
  | { source: 'goal'; learnerId: string; goalId: string }
  | { source: 'profile'; learnerId: string; recommendation?: ScriptSceneRecommendation }

export interface ScriptGenerationInput {
  source?: undefined
  learnerId: string
  goalId: string
  goalTitle: string
  sceneConfig: ScriptSceneConfig
  expectedBehavior: string
  completionStandard: string
  observationPoints: string[]
  extraNotes?: string
}

export type SceneSourceType = 'text' | 'image' | 'script'
export type SceneTaskStatus =
  | 'draft'
  | 'pending'
  | 'queued'
  | 'generating'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export interface ImageReference {
  id: string
  name: string
  size: number
  type: string
  previewUrl?: string
}

export interface SceneConfig {
  theme?: string
  sceneType: string
  visualStyle: string[]
  sensoryPrefs: string[]
  keyElements: string[]
  avoidElements: string[]
  characters: string
  complexity: SceneComplexity
}

export interface SceneGenerationInput {
  sourceType: SceneSourceType
  sceneName: string
  scenePurpose?: string
  prompt?: string
  promptMode?: 'verbatim'
  learnerId?: string
  trainingGoalId?: string
  scriptId?: string
  imageReferences?: ImageReference[]
  sceneConfig?: SceneConfig
}

export interface SceneTaskResult {
  previewSeed: string
  resolution: string
  previewUrl?: string
  panoramaUrl?: string
  sceneFileUrl?: string
  modelUrl?: string
  sceneUrl?: string
  roamPreview?: SceneRoamPreview
  notes: string
  isDemo: boolean
}

export interface SceneTask {
  archivedAt?: string
  assetArchived?: boolean
  id: string
  code: string
  sourceType: SceneSourceType
  sceneName: string
  scenePurpose: string
  prompt?: string
  learnerId?: string
  trainingGoalId?: string
  scriptId?: string
  imageReferences: ImageReference[]
  sceneConfig: SceneConfig
  status: SceneTaskStatus
  progress: number
  createdAt: string
  updatedAt: string
  submittedAt?: string
  completedAt?: string
  result?: SceneTaskResult
  error?: { code: string; message: string }
  notice?: { code: string; message: string }
  assetId?: string
  providerMode?: 'mock' | 'real'
  isDemo: boolean
  willFail?: boolean
}

export interface SceneTaskSubmitOptions {
  submit: boolean
}

export interface SceneAsset {
  id: string
  taskId: string
  name: string
  sceneType: string
  description: string
  learnerId?: string
  trainingGoalId?: string
  scriptId?: string
  sourceType: SceneSourceType
  createdAt: string
  updatedAt: string
  tags: string[]
  previewSeed: string
  previewUrl?: string
  sceneFileUrl?: string
  sceneUrl?: string
  /** 场景渲染表示：全景 / 3DGS / GLB；旧资产缺省按 panorama 处理 */
  representation?: SceneRepresentation
  /** 训练编排计划：锚点、热区、步骤映射；为空表示尚未编排 */
  planJson?: SceneTrainingPlan
  isDemo: boolean
  note: string
  archivedAt?: string
}

export type ActivityType =
  | 'learner'
  | 'assessment'
  | 'profile'
  | 'goal'
  | 'script'
  | 'task'
  | 'asset'

export interface Activity {
  id: string
  type: ActivityType
  title: string
  detail: string
  at: string
  link?: string
}

export interface AppSettings {
  apiMode: 'mock' | 'live'
  apiBaseUrl: string
  uploadUrl: string
  requestTimeout: number
  /** 上传独立超时（毫秒）：大文件不走 30s 的普通请求超时 */
  uploadTimeout: number
  simulateFailure: boolean
  simulateDelay: number
  showDemoBadge: boolean
}

export interface MockDatabase {
  learners: Learner[]
  assessments: AbilityAssessment[]
  profiles: AbilityProfile[]
  goals: TrainingGoal[]
  scripts: TrainingScript[]
  tasks: SceneTask[]
  assets: SceneAsset[]
  activities: Activity[]
  observationSamples: ObservationSample[]
  abilityEvidences: AbilityEvidence[]
  interactionEvidences: InteractionEvidence[]
  fusions: AssessmentFusion[]
  fusionOverrides: FusionOverride[]
  profileFeedbacks: ProfileFeedback[]
  profileRevisions: ProfileRevision[]
}

/* ==========================================================================
 * 多模态能力证据 / 融合评分 / 交互反馈
 * 说明：AbilityDimensionKey 保持 legacy 8 键不变（人工评分、dimensionInsights、
 * ability_assessments.scores 的既有契约）；新增维度只存在于「融合层」。
 * ========================================================================== */

export type FusionDimensionKey =
  | AbilityDimensionKey
  | 'motorCoordination'
  | 'sensoryPerception'
  | 'executiveFunction'
  | 'peerPlay'

export type EvidenceSource =
  | 'manual'
  | 'questionnaire'
  | 'handwriting'
  | 'speech'
  | 'motion'
  | 'interaction'
  | 'multimodal'

export type AnalyzerKind = 'handwriting' | 'speech' | 'motion' | 'interaction' | 'multimodal'
export type ObservationKind =
  | 'handwriting_image'
  | 'speech_audio'
  | 'motion_video'
  | 'interaction_log'
  | 'multimodal_sample'

/** 联合样本可携带的媒体模态（不含交互记录）。 */
export type MultimodalAssetKind = 'handwriting_image' | 'speech_audio' | 'motion_video'

export interface SampleAsset {
  fileId: string
  kind: MultimodalAssetKind
  fileName?: string
  mimeType?: string
  size?: number
}

export interface ObservationScore {
  key: string
  score: number
  confidence: number
  indicators: Record<string, number | boolean | string>
  evidenceText: string
}

export interface ObservationSample {
  id: string
  learnerId: string
  assessmentId?: string
  fileId?: string
  fileName?: string
  assets?: SampleAsset[]
  kind: ObservationKind
  status: 'pending' | 'analyzing' | 'succeeded' | 'failed' | 'expired'
  analyzerMode: 'mock' | 'real' | 'http' | 'llm'
  analyzerId: string
  analyzerVersion: string
  guardianConsent: boolean
  retentionUntil?: string
  /** 分析审计信息：meta.model / latencyMs / transcript / frameCount 等 */
  rawFeatures?: Record<string, unknown>
  warnings: string[]
  summary: string
  isDemo: boolean
  createdAt: string
}

export interface AbilityEvidence {
  id: string
  learnerId: string
  sampleId?: string
  assessmentId?: string
  source: Exclude<EvidenceSource, 'manual'>
  dimensionKey: FusionDimensionKey
  score: number
  confidence: number
  weight: number
  features: Record<string, unknown>
  summary: string
  generatedBy: 'mock' | 'api' | 'device' | 'provider'
  status: 'active' | 'superseded' | 'void'
  createdAt: string
}

export interface FusionDimensionScore {
  key: FusionDimensionKey
  score: number | null
  baseScore: number | null
  confidence: number
  coverage: number
  insufficient: boolean
  conflict: boolean
  override?: number
  evidenceRefs: string[]
}

export interface AssessmentFusion {
  id: string
  learnerId: string
  assessmentId?: string
  dimensions: FusionDimensionScore[]
  overallScore: number | null
  legacyOverallScore: number | null
  algorithmVersion: string
  configHash: string
  trigger: string
  previousFusionId?: string
  sourceEvidenceIds: string[]
  evidenceCount: number
  insufficientCount: number
  conflictCount: number
  createdAt: string
}

export interface FusionOverride {
  id: string
  fusionId: string
  dimensionKey: FusionDimensionKey
  score: number
  reason: string
  createdAt: string
}

export interface InteractionMetrics {
  completed?: boolean
  attempts?: number
  promptCount?: number
  durationMs?: number
  accuracy?: number
  latencyMs?: number
  helpLevel?: number
  abandoned?: boolean
  emotionEvents?: string[]
}

export interface InteractionEvidence {
  id: string
  learnerId: string
  sessionId?: string
  scriptId?: string
  taskId?: string
  stepId?: string
  eventType: 'task_completed' | 'step_completed' | 'prompt_used' | 'abandoned'
  metrics: InteractionMetrics
  observationScores: ObservationScore[]
  score: number
  confidence: number
  source: 'mock' | 'device' | 'imported'
  idempotencyKey: string
  status: 'active' | 'void'
  profileFeedbackId?: string
  createdAt: string
}

export interface ProfileFeedback {
  id: string
  learnerId: string
  profileId: string
  evidenceId: string
  beforeFusionId?: string
  afterFusionId?: string
  beforeSnapshot: Record<string, unknown>
  afterScores: Record<string, number>
  status: 'pending' | 'applied' | 'discarded'
  note: string
  createdAt: string
}

export interface ProfileRevision {
  id: string
  profileId: string
  revision: number
  action: string
  snapshot: Record<string, unknown>
  note: string
  createdAt: string
}

export interface MediaUploadResult {
  id: string
  name: string
  size: number
  type: string
  previewUrl?: string
  guardianConsent: boolean
}

export interface EvidenceInput {
  learnerId: string
  source: Exclude<EvidenceSource, 'manual'>
  dimensionKey: FusionDimensionKey
  score: number
  confidence: number
  summary: string
  sampleId?: string
  features?: Record<string, unknown>
}

export interface AnalyzerDimensionResult {
  key: FusionDimensionKey
  score: number
  confidence: number
  indicators: Record<string, number | boolean | string>
  evidenceText: string
}

export interface AnalyzerResult {
  jobId: string
  analyzerId: string
  analyzerVersion: string
  status: 'succeeded' | 'failed'
  dimensions: AnalyzerDimensionResult[]
  warnings: string[]
  error?: { code: string; message: string }
  /** mock / http / llm；旧接口可能不返回 */
  mode?: 'mock' | 'real' | 'http' | 'llm'
  /** 审计信息：模型、耗时、转写、帧数等 */
  meta?: Record<string, unknown>
}
