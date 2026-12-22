import type { HandwritingContext } from '../config/profileBasis.js'
import type { AnalyzerMode, ProviderMode } from '../config/env.js'
import type { FusionDimensionKey } from '../config/fusionConfig.js'

export interface LearnerContext {
  id: string
  name: string
  nickname?: string | null
  ageGroup: string
  traits: string[]
  interests: string[]
  communicationStyle: string
  promptPreference: string
  environmentNotes: string
}

export interface ScriptSceneConfig {
  theme: string
  sceneType: string
  complexity: '简洁' | '适中' | '丰富'
  stepCount: number
  duration: number
  promptStyle: string
  environmentPrefs: string[]
  avoidElements: string[]
}

export interface ScriptStepContent {
  id: string
  title: string
  trigger: string
  prompt: string
  expectedBehavior: string
  completion: string
  observationPoints: string[]
}

/** 画像融合快照传给脚本 Provider 的精简结构（用于画像驱动规则生成） */
export interface ProfileSnapshotForScript {
  id: string
  status: string
  summary: string
  strengths: string[]
  developmentAreas: string[]
  recommendations: string[]
  focusDimensions: string[]
  strengthDimensions: string[]
  dimensionScores: Array<{ key: string; score: number; confidence: number }>
  fusionId?: string
}

export interface ScriptGenerationRequest {
  learner: LearnerContext
  goalTitle: string
  sceneConfig: ScriptSceneConfig
  expectedBehavior: string
  completionStandard: string
  observationPoints: string[]
  extraNotes?: string
  // 新增字段全部 optional：未注入时保持既有行为
  profileSnapshot?: ProfileSnapshotForScript
  focusDimensions?: string[]
  strengthDimensions?: string[]
  sensoryPrefs?: string[]
  avoidElements?: string[]
}

export interface GeneratedScriptContent {
  name: string
  objective: string
  scenarioSummary: string
  preparation: string[]
  environmentElements: string[]
  steps: ScriptStepContent[]
  sceneAdaptation: string
  cautions: string[]
}

export interface DimensionEntryContent {
  score: number
  description: string
  strengths: string
  concerns: string
  observation: string
}

/** generateProfile 传给能力分析 Provider 的融合上下文（纯可选） */
export interface ProfileFusionContext {
  dimensions: Array<{ key: string; score: number; confidence: number }>
  overallScore: number | null
  legacyOverallScore: number | null
  algorithmVersion: string
  configHash?: string
  evidenceCount?: number
  focusDimensions?: string[]
  strengthDimensions?: string[]
}

export interface ProfileGenerationRequest {
  learner: LearnerContext
  assessment: {
    scores: Record<string, DimensionEntryContent>
    generalNotes: string
  }
  extraNotes?: string
  fusion?: ProfileFusionContext
  evidenceSummary?: Record<string, unknown>
}

export interface GeneratedProfileContent {
  summary: string
  strengths: string[]
  developmentAreas: string[]
  recommendations: string[]
  dimensionInsights: Record<string, string>
  observationSnapshot: string
}

export interface SceneJobRequest {
  taskId: string
  attempt: number
  sourceType: 'text' | 'image' | 'script'
  sceneName: string
  scenePurpose: string
  prompt: string
  promptMode?: 'verbatim'
  sceneConfig: Record<string, unknown>
  imageUrls: string[]
  uploadIds?: string[]
  learner?: LearnerContext
  script?: {
    id: string
    name: string
    objective: string
    scenarioSummary: string
    steps: ScriptStepContent[]
  }
}

export interface SceneJobSubmission {
  jobId: string
}

export interface SceneJobResult {
  previewSeed?: string
  previewUrl?: string
  panoramaUrl?: string
  sceneFileUrl?: string
  sceneUrl?: string
  modelUrl?: string
  resolution?: string
  notes?: string
}

export type SceneJobStatus = 'queued' | 'generating' | 'succeeded' | 'failed'

export interface SceneJobState {
  status: SceneJobStatus
  progress: number
  result?: SceneJobResult
  error?: { code: string; message: string }
}

export interface ScriptProvider {
  mode: ProviderMode
  generate(request: ScriptGenerationRequest): Promise<GeneratedScriptContent>
}

export interface ProfileProvider {
  mode: ProviderMode
  analyze(request: ProfileGenerationRequest): Promise<GeneratedProfileContent>
}

export interface SceneProvider {
  mode: ProviderMode
  submit(request: SceneJobRequest): Promise<SceneJobSubmission>
  poll(input: { jobId: string; submittedAt: Date; now?: Date }): Promise<SceneJobState>
  cancel?(input: { taskId: string; attempt: number }): Promise<{ stopped: boolean }>
}

/* ------------------------- 多模态证据 Analyzer ------------------------- */

export type AnalyzerKind = 'handwriting' | 'speech' | 'motion' | 'interaction' | 'multimodal'

export type MultimodalAssetKind = 'handwriting_image' | 'speech_audio' | 'motion_video'

export interface AnalyzerAssetRequest {
  kind: MultimodalAssetKind
  mimeType?: string
  storageKey?: string
  /** 本地绝对路径；LLM 模式直接读文件编码，避免依赖可公网访问的签名 URL */
  filePath?: string
  contentUrl?: string
}

export interface AnalyzedDimension {
  key: FusionDimensionKey
  score: number
  confidence: number
  indicators: Record<string, number | boolean | string>
  evidenceText: string
}

export interface AnalyzerRequest {
  jobId: string
  kind: AnalyzerKind
  sampleId: string
  learnerId: string
  /** 用于评分基线，不传儿童姓名等身份信息 */
  ageGroup?: string
  handwritingContext?: HandwritingContext
  mimeType?: string
  storageKey?: string
  /** 本地绝对路径；LLM 模式直接读文件编码，避免依赖可公网访问的签名 URL */
  filePath?: string
  contentUrl?: string
  /** 多模态联合样本的资产列表；单模态分析不传 */
  assets?: AnalyzerAssetRequest[]
}

export interface AnalyzerResultPayload {
  jobId: string
  analyzerId: string
  analyzerVersion: string
  status: 'succeeded' | 'failed'
  dimensions: AnalyzedDimension[]
  warnings: string[]
  error?: { code: string; message: string }
  /** 审计信息：模型、耗时、转写文本、帧数等；不包含 base64 */
  meta?: Record<string, unknown>
  isDemo: boolean
  mode: AnalyzerMode
}

export interface AnalyzerProvider {
  mode: AnalyzerMode
  analyze(req: AnalyzerRequest): Promise<AnalyzerResultPayload>
}

export interface Analyzers {
  handwriting: AnalyzerProvider
  speech: AnalyzerProvider
  motion: AnalyzerProvider
  interaction: AnalyzerProvider
  multimodal: AnalyzerProvider
}

export interface Providers {
  script: ScriptProvider
  profile: ProfileProvider
  scene: SceneProvider
  analyzers: Analyzers
  monthlyDimensions: import('./monthlyDimensions.js').MonthlyDimensionGenerator
  sceneScript: (brief: string) => Promise<string>
}
