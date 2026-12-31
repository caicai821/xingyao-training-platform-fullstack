import type { HandwritingContext } from '../../server/src/config/profileBasis'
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
  MultimodalAssetKind,
  NeuroFindingDefinition,
  NeuroModality,
  NeuroRecord,
  NeuroRecordInput,
  NeuroRecordUpdateInput,
  NeuroReportFile,
  ObservationKind,
  ObservationSample,
  ObservationScore,
  ProfileFeedback,
  ProfileRevision,
  SceneAsset,
  SceneGenerationInput,
  SceneTask,
  SceneTaskSubmitOptions,
  PromptScriptGenerationInput,
  ScriptGenerationInput,
  TrainingGoal,
  TrainingGoalInput,
  TrainingScript,
} from '@/types'
import type {
  SceneCandidate,
  SceneLibraryAdmin,
  SceneLibrarySearch,
  SceneSearchGroup,
  SceneLibrarySelectionInput,
  SceneLibraryUpdate,
  SceneSelection,
  SelectedScene,
} from '@/types/sceneLibrary'

export interface LearnerService {
  restore(id: string): Promise<Learner>
  archive(id: string): Promise<Learner>
  list(): Promise<Learner[]>
  get(id: string): Promise<Learner | null>
  create(input: LearnerInput): Promise<Learner>
  update(id: string, input: Partial<LearnerInput>): Promise<Learner>
}

export interface WorkspaceTodoService {
  list(): Promise<WorkspaceTodo[]>
}

export type WorkspaceTodo =
  | { kind: 'profile'; id: string; title: string; status: 'unconfirmed' }
  | { kind: 'script'; id: string; title: string; status: 'generated' }
  | { kind: 'task'; id: string; title: string; status: 'pending' | 'queued' | 'generating' }

export interface SceneProviderStatus {
  status: 'mock' | 'unconfigured' | 'configured' | 'unverified' | 'unauthorized' | 'online' | 'offline'
  capabilities?: {
    verbatimText?: boolean
    originalPanorama?: boolean
  }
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
  delete(id: string): Promise<void>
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
  scenePrompt(id: string, signal?: AbortSignal): Promise<{ prompt: string }>
  profileEvidence(learnerId: string): Promise<{ descriptions: { name: string; text: string }[] }>
  generate(input: ScriptGenerationInput | PromptScriptGenerationInput): Promise<TrainingScript>
  update(id: string, patch: Partial<TrainingScript>, versionNote?: string): Promise<TrainingScript>
  confirm(id: string): Promise<TrainingScript>
  regenerate(id: string, overrides?: Partial<SceneConfigInput>): Promise<TrainingScript>
  duplicate(id: string): Promise<TrainingScript>
  delete(id: string): Promise<void>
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
  archived(): Promise<SceneTask[]>
  restore(id: string): Promise<SceneTask>
  providerStatus(probe?: boolean): Promise<SceneProviderStatus>
  list(): Promise<SceneTask[]>
  listByIds(ids: readonly string[]): Promise<SceneTask[]>
  get(id: string): Promise<SceneTask | null>
  create(input: SceneGenerationInput, options: SceneTaskSubmitOptions): Promise<SceneTask>
  submit(id: string): Promise<SceneTask>
  retry(id: string): Promise<SceneTask>
  cancel(id: string): Promise<SceneTask>
  archive(id: string): Promise<void>
  sync(): Promise<void>
  previewPrompt(description: string, sceneConfig: NonNullable<SceneGenerationInput['sceneConfig']>, signal?: AbortSignal): Promise<{ prompt: string }>
  translatePrompt(prompt: string, signal?: AbortSignal): Promise<{ translation: string }>
}

export interface SceneAssetService {
  archived(): Promise<SceneAsset[]>
  restore(id: string): Promise<SceneAsset>
  list(): Promise<SceneAsset[]>
  get(id: string): Promise<SceneAsset | null>
  archive(id: string): Promise<SceneAsset>
  searchOptions(signal?: AbortSignal): Promise<SceneSearchGroup[]>
  search(input: SceneLibrarySearch, signal?: AbortSignal): Promise<SceneCandidate[]>
  getLibrary(id: string): Promise<SceneLibraryAdmin>
  updateLibrary(id: string, input: SceneLibraryUpdate): Promise<SceneLibraryAdmin>
  select(id: string, input: SceneLibrarySelectionInput): Promise<SceneSelection>
  getSelection(id: string, signal?: AbortSignal): Promise<SelectedScene>
  listTaskSelections(taskId: string, signal?: AbortSignal): Promise<SceneSelection[]>
  update(
    id: string,
    patch: Partial<
      Pick<SceneAsset, 'name' | 'description' | 'tags' | 'note' | 'planJson' | 'representation' | 'learnerId' | 'scriptId'> & { scriptVersion: number }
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
  handwritingContext?: HandwritingContext
  /** 取消上传：abort 后请求终止并抛出 UPLOAD_CANCELLED */
  signal?: AbortSignal
}

/** 多模态联合样本：一次携带 2–3 个不同模态的文件。 */
export interface MultimodalSampleAssetInput {
  kind: MultimodalAssetKind
  file: File
}

export interface MultimodalSampleInput {
  uploadedFiles?: WeakMap<File, string>
  learnerId: string
  guardianConsent: boolean
  assessmentId?: string
  signal?: AbortSignal
}

/** 场景交互评分输入；idempotencyKey 保证重复提交不会产生重复反馈。 */
export interface InteractionInput {
  /** 离线重试前核对账号，服务端仍从登录会话确定记录人。 */
  expectedUserId?: string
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

export interface SampleAnalysisResult extends AnalyzerResult {
  profileId?: string
  profileWarning?: string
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
  /** 联合样本：逐个上传 2–3 个模态文件，再创建一条多模态样本 */
  uploadMultimodalSample(
    assets: MultimodalSampleAssetInput[],
    input: MultimodalSampleInput,
    onProgress?: (progress: number) => void,
  ): Promise<ObservationSample>
  /** 评分和画像的更新状态分别返回。 */
  analyzeSample(sampleId: string): Promise<SampleAnalysisResult>
  createEvidence(input: EvidenceInput): Promise<AbilityEvidence>
  /** 提交测试题参考评分：写入问卷证据、重算融合并自动更新十二维画像 */
  submitQuestionnaire(input: QuestionnaireResultInput): Promise<QuestionnaireSyncResult>
  listFusions(learnerId: string): Promise<AssessmentFusion[]>
  listFeedbacks(learnerId: string): Promise<ProfileFeedback[]>
  listTrainingSessions(): Promise<InteractionEvidence[]>
  submitInteraction(input: InteractionInput): Promise<InteractionEvidence>
  saveOverride(input: OverrideInput): Promise<FusionOverride>
}

/**
 * 神经功能评估与训练方案（近红外 / 脑机接口）。
 * 一期只归档、展示机构报告并沉淀标准化发现项，不参与十二维评分。
 */
export interface NeuroService {
  listAll(modality?: NeuroModality): Promise<NeuroRecord[]>
  listByLearner(learnerId: string, modality?: NeuroModality): Promise<NeuroRecord[]>
  get(id: string): Promise<NeuroRecord | null>
  listFindingDefinitions(): Promise<NeuroFindingDefinition[]>
  uploadReport(
    file: File,
    guardianConsent: boolean,
    onProgress?: (progress: number) => void,
  ): Promise<NeuroReportFile>
  createDraft(learnerId: string, input: NeuroRecordInput): Promise<NeuroRecord>
  update(id: string, input: NeuroRecordUpdateInput): Promise<NeuroRecord>
  activate(id: string): Promise<NeuroRecord>
  voidRecord(id: string, reason?: string): Promise<NeuroRecord>
}

export interface TrainingServices {
  todos: WorkspaceTodoService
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
  neuro: NeuroService
  settings: {
    get(): AppSettings
    save(patch: Partial<AppSettings>): AppSettings
    reset(): AppSettings
    resetDemoData(): Promise<void>
  }
}
