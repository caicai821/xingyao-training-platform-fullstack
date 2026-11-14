import type {
  AbilityAssessment,
  AbilityEvidence,
  AbilityProfile,
  AbilityProfileInput,
  AbilityScores,
  Activity,
  AnalyzerResult,
  AppSettings,
  AssessmentFusion,
  EvidenceInput,
  FusionDimensionKey,
  FusionOverride,
  ImageReference,
  InteractionEvidence,
  InteractionMetrics,
  Learner,
  LearnerInput,
  MediaUploadResult,
  ObservationKind,
  ObservationSample,
  ObservationScore,
  ProfileFeedback,
  ProfileRevision,
  SceneAsset,
  SceneGenerationInput,
  SceneTask,
  SceneTaskSubmitOptions,
  ScriptGenerationInput,
  TrainingGoal,
  TrainingGoalInput,
  TrainingScript,
} from '@/types'

export interface LearnerService {
  list(): Promise<Learner[]>
  get(id: string): Promise<Learner | null>
  create(input: LearnerInput): Promise<Learner>
  update(id: string, input: Partial<LearnerInput>): Promise<Learner>
}

export interface AssessmentService {
  listByLearner(learnerId: string): Promise<AbilityAssessment[]>
  list(): Promise<AbilityAssessment[]>
  save(input: {
    learnerId: string
    scores: AbilityScores
    generalNotes: string
    author?: string
  }): Promise<AbilityAssessment>
}

export interface AbilityProfileService {
  list(): Promise<AbilityProfile[]>
  listByLearner(learnerId: string): Promise<AbilityProfile[]>
  generate(input: AbilityProfileInput): Promise<AbilityProfile>
  update(
    id: string,
    patch: Pick<
      AbilityProfile,
      'summary' | 'strengths' | 'developmentAreas' | 'recommendations' | 'dimensionInsights' | 'observationSnapshot'
    >,
  ): Promise<AbilityProfile>
  confirm(id: string): Promise<AbilityProfile>
  /** 画像修订历史（含交互反馈 / 确认动作），用于「反馈时间线」。 */
  listHistory(id: string): Promise<ProfileRevision[]>
}

export interface TrainingGoalService {
  list(): Promise<TrainingGoal[]>
  get(id: string): Promise<TrainingGoal | null>
  create(input: TrainingGoalInput): Promise<TrainingGoal>
  update(id: string, input: Partial<TrainingGoalInput>): Promise<TrainingGoal>
}

export interface TrainingScriptService {
  list(): Promise<TrainingScript[]>
  get(id: string): Promise<TrainingScript | null>
  generate(input: ScriptGenerationInput): Promise<TrainingScript>
  update(id: string, patch: Partial<TrainingScript>, versionNote?: string): Promise<TrainingScript>
  confirm(id: string): Promise<TrainingScript>
  regenerate(id: string, overrides?: Partial<SceneConfigInput>): Promise<TrainingScript>
  duplicate(id: string): Promise<TrainingScript>
}

export type SceneConfigInput = {
  theme?: string
  sceneType?: string
  complexity?: TrainingScript['sceneConfig']['complexity']
  stepCount?: number
  duration?: number
  promptStyle?: string
  environmentPrefs?: string[]
  avoidElements?: string[]
}

export interface SceneTaskService {
  list(): Promise<SceneTask[]>
  get(id: string): Promise<SceneTask | null>
  create(input: SceneGenerationInput, options: SceneTaskSubmitOptions): Promise<SceneTask>
  submit(id: string): Promise<SceneTask>
  retry(id: string): Promise<SceneTask>
  sync(): Promise<void>
}

export interface SceneAssetService {
  list(): Promise<SceneAsset[]>
  get(id: string): Promise<SceneAsset | null>
  update(
    id: string,
    patch: Partial<
      Pick<SceneAsset, 'name' | 'description' | 'tags' | 'note' | 'planJson' | 'representation'>
    >,
  ): Promise<SceneAsset>
}

export interface ActivityService {
  list(): Promise<Activity[]>
}

/** multipart 上传的额外 form 字段与目标路径（相对 apiBaseUrl），缺省沿用 uploadUrl。 */
export interface MediaUploadOptions {
  fields?: Record<string, string | number | boolean>
  path?: string
  /** 取消上传：abort 后请求终止并抛出 UPLOAD_CANCELLED */
  signal?: AbortSignal
}

export interface UploadService {
  uploadImage(file: File, onProgress?: (progress: number) => void): Promise<ImageReference>
  uploadMedia(
    file: File,
    opts?: MediaUploadOptions,
    onProgress?: (progress: number) => void,
  ): Promise<MediaUploadResult>
}

/** 上传一份观察样本（手写图片 / 语音 / 动作视频）时携带的元数据。 */
export interface SampleUploadInput {
  learnerId: string
  kind: ObservationKind
  guardianConsent: boolean
  assessmentId?: string
  /** 取消上传：abort 后请求终止并抛出 UPLOAD_CANCELLED */
  signal?: AbortSignal
}

/** 场景交互评分输入；idempotencyKey 保证重复提交不会产生重复反馈。 */
export interface InteractionInput {
  learnerId: string
  sessionId?: string
  scriptId?: string
  taskId?: string
  stepId?: string
  eventType: InteractionEvidence['eventType']
  metrics: InteractionMetrics
  observationScores?: ObservationScore[]
  idempotencyKey: string
}

/** 人工复核：对某个融合维度写入覆盖分。 */
export interface OverrideInput {
  fusionId: string
  dimensionKey: FusionDimensionKey
  score: number
  reason: string
}

/** 测试题参考评分结果提交；同一 resultId 幂等，新结果替代旧问卷证据。 */
export interface QuestionnaireResultInput {
  learnerId: string
  resultId: string
  mode: 'quick' | 'full'
  createdAt: string
  totalPercent: number
  dimensions: Array<{
    key: FusionDimensionKey
    percent: number
    rating: number
  }>
}

export interface QuestionnaireSyncResult {
  evidences: AbilityEvidence[]
  profileId?: string
  profileWarning?: string
  applied?: boolean
}

/**
 * 多模态证据 / 融合评分 / 交互反馈。
 * 数据不进入全局 AppDataContext，由页面按需懒加载调用。
 */
export interface EvidenceService {
  listByLearner(learnerId: string): Promise<AbilityEvidence[]>
  listSamples(learnerId: string): Promise<ObservationSample[]>
  uploadSample(
    file: File,
    input: SampleUploadInput,
    onProgress?: (progress: number) => void,
  ): Promise<ObservationSample>
  /** 分析样本；画像自动更新失败时通过 profileWarning 透出，不阻断分析结果 */
  analyzeSample(sampleId: string): Promise<AnalyzerResult & { profileWarning?: string }>
  createEvidence(input: EvidenceInput): Promise<AbilityEvidence>
  /** 提交测试题参考评分：写入问卷证据、重算融合并自动更新十二维画像 */
  submitQuestionnaire(input: QuestionnaireResultInput): Promise<QuestionnaireSyncResult>
  listFusions(learnerId: string): Promise<AssessmentFusion[]>
  listFeedbacks(learnerId: string): Promise<ProfileFeedback[]>
  submitInteraction(input: InteractionInput): Promise<InteractionEvidence>
  saveOverride(input: OverrideInput): Promise<FusionOverride>
}

export interface TrainingServices {
  learners: LearnerService
  assessments: AssessmentService
  profiles: AbilityProfileService
  goals: TrainingGoalService
  scripts: TrainingScriptService
  tasks: SceneTaskService
  assets: SceneAssetService
  activities: ActivityService
  uploads: UploadService
  evidence: EvidenceService
  settings: {
    get(): AppSettings
    save(patch: Partial<AppSettings>): AppSettings
    reset(): AppSettings
    resetDemoData(): Promise<void>
  }
}
