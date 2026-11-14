import type {
  AbilityAssessment,
  AbilityEvidence,
  AbilityProfile,
  AbilityScores,
  Activity,
  AnalyzerResult,
  AppSettings,
  AssessmentFusion,
  FusionOverride,
  InteractionEvidence,
  Learner,
  LearnerInput,
  MediaUploadResult,
  ObservationSample,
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
import type {
  EvidenceService,
  MediaUploadOptions,
  QuestionnaireSyncResult,
  SceneConfigInput,
  TrainingServices,
} from '../contracts'
import { apiRequest, apiRequestOrNull, apiRequestPage, apiUpload } from '../http'
import { getSettings, resetSettings, saveSettings } from '../settingsStore'

const encode = encodeURIComponent

/**
 * 按分页 meta 逐页取完整个列表。
 * 旧实现固定 ?pageSize=200 且不翻页，数据超过 200 条会被静默截断；
 * 这里保持「返回完整数组」的服务契约，由客户端续取后续页。
 * 50 页（1 万条）为安全上限，防止异常 meta 导致死循环。
 */
async function listAll<T>(basePath: string): Promise<T[]> {
  const separator = basePath.includes('?') ? '&' : '?'
  const items: T[] = []
  for (let page = 1; page <= 50; page += 1) {
    const { data, meta } = await apiRequestPage<T[]>(
      `${basePath}${separator}page=${page}&pageSize=200`,
    )
    items.push(...data)
    if (!meta || page >= meta.totalPages) break
  }
  return items
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
})

const patch = (body: unknown): RequestInit => ({
  method: 'PATCH',
  body: JSON.stringify(body),
})

/** 通用 multipart 上传：默认走 uploadUrl，可通过 opts.path 指向其它 /api/v1 端点。 */
async function uploadMediaLive(
  file: File,
  opts?: MediaUploadOptions,
  onProgress?: (progress: number) => void,
): Promise<MediaUploadResult> {
  const payload = await apiUpload<MediaUploadResult & { url?: string }>(file, {
    fields: opts?.fields,
    url: opts?.path,
    onProgress,
    signal: opts?.signal,
  })
  return {
    id: payload.id,
    name: payload.name,
    size: payload.size,
    type: payload.type,
    previewUrl: payload.previewUrl ?? payload.url,
    guardianConsent: payload.guardianConsent ?? false,
  }
}

const evidenceService: EvidenceService = {
  listByLearner: (learnerId) =>
    listAll<AbilityEvidence>(`/evidence?learnerId=${encode(learnerId)}`),
  listSamples: (learnerId) =>
    listAll<ObservationSample>(`/observation-samples?learnerId=${encode(learnerId)}`),
  uploadSample: (file, input, onProgress) =>
    apiUpload<ObservationSample>(file, {
      url: '/observation-samples',
      fields: {
        learnerId: input.learnerId,
        kind: input.kind,
        guardianConsent: input.guardianConsent,
        ...(input.assessmentId ? { assessmentId: input.assessmentId } : {}),
      },
      onProgress,
      signal: input.signal,
    }),
  // 后端返回 { sample, result, profileWarning? }；解包后与 mock 实现保持同一契约
  analyzeSample: (sampleId) =>
    apiRequest<{
      sample: ObservationSample
      result: AnalyzerResult
      profileWarning?: string
    }>(
      `/observation-samples/${encode(sampleId)}/analyze`,
      { method: 'POST' },
      // 大模型视觉/ASR + 视频抽帧通常远超全局 30s 超时
      { timeoutMs: 240_000 },
    ).then((payload) => ({ ...payload.result, profileWarning: payload.profileWarning })),
  createEvidence: (input) => apiRequest<AbilityEvidence>('/evidence', post(input)),
  submitQuestionnaire: (input) =>
    apiRequest<QuestionnaireSyncResult>(
      `/learners/${encode(input.learnerId)}/questionnaire-results`,
      post({
        resultId: input.resultId,
        mode: input.mode,
        createdAt: input.createdAt,
        totalPercent: input.totalPercent,
        dimensions: input.dimensions,
      }),
    ),
  listFusions: (learnerId) =>
    listAll<AssessmentFusion>(`/learners/${encode(learnerId)}/fusions`),
  listFeedbacks: (learnerId) =>
    listAll<ProfileFeedback>(`/learners/${encode(learnerId)}/profile-feedbacks`),
  // 后端返回 { evidence, feedback }：已触发画像修订，调用方刷新画像即可
  submitInteraction: (input) =>
    apiRequest<{ evidence: InteractionEvidence; feedback: ProfileFeedback }>(
      '/interaction-evidence',
      post(input),
    ).then((payload) => payload.evidence),
  // 后端返回 { override, fusion }：解包后与 mock 实现保持同一契约
  saveOverride: (input) =>
    apiRequest<{ override: FusionOverride; fusion: AssessmentFusion }>(
      `/fusions/${encode(input.fusionId)}/overrides`,
      post({
        dimensionKey: input.dimensionKey,
        score: input.score,
        reason: input.reason,
      }),
    ).then((payload) => payload.override),
}

export const apiServices: TrainingServices = {
  learners: {
    list: () => listAll<Learner>('/learners'),
    get: (id) => apiRequestOrNull<Learner>(`/learners/${encode(id)}`),
    create: (input: LearnerInput) => apiRequest<Learner>('/learners', post(input)),
    update: (id, input) =>
      apiRequest<Learner>(`/learners/${encode(id)}`, patch(input)),
  },
  assessments: {
    list: () => listAll<AbilityAssessment>('/assessments'),
    listByLearner: (learnerId) =>
      listAll<AbilityAssessment>(`/learners/${encode(learnerId)}/assessments`),
    save: (input: { learnerId: string; scores: AbilityScores; generalNotes: string; author?: string }) =>
      apiRequest<AbilityAssessment>(
        `/learners/${encode(input.learnerId)}/assessments`,
        post({
          scores: input.scores,
          generalNotes: input.generalNotes,
          author: input.author,
        }),
      ),
  },
  profiles: {
    list: () => listAll<AbilityProfile>('/profiles'),
    listByLearner: (learnerId) =>
      listAll<AbilityProfile>(`/learners/${encode(learnerId)}/profiles`),
    generate: (input) =>
      apiRequest<AbilityProfile>(
        `/learners/${encode(input.learnerId)}/profiles`,
        post({ assessmentId: input.assessmentId, extraNotes: input.extraNotes }),
      ),
    update: (id, input) =>
      apiRequest<AbilityProfile>(`/profiles/${encode(id)}`, patch(input)),
    confirm: (id) =>
      apiRequest<AbilityProfile>(`/profiles/${encode(id)}/confirm`, { method: 'POST' }),
    listHistory: (id) => listAll<ProfileRevision>(`/profiles/${encode(id)}/history`),
  },
  goals: {
    list: () => listAll<TrainingGoal>('/training-goals'),
    get: (id) => apiRequestOrNull<TrainingGoal>(`/training-goals/${encode(id)}`),
    create: (input: TrainingGoalInput) =>
      apiRequest<TrainingGoal>('/training-goals', post(input)),
    update: (id, input) =>
      apiRequest<TrainingGoal>(`/training-goals/${encode(id)}`, patch(input)),
  },
  scripts: {
    list: () => listAll<TrainingScript>('/training-scripts'),
    get: (id) => apiRequestOrNull<TrainingScript>(`/training-scripts/${encode(id)}`),
    generate: (input: ScriptGenerationInput) =>
      apiRequest<TrainingScript>('/training-scripts/generate', post(input)),
    update: (id, input, versionNote) => {
      const query = versionNote ? `?versionNote=${encode(versionNote)}` : ''
      return apiRequest<TrainingScript>(
        `/training-scripts/${encode(id)}${query}`,
        patch(input),
      )
    },
    confirm: (id) =>
      apiRequest<TrainingScript>(`/training-scripts/${encode(id)}/confirm`, {
        method: 'POST',
      }),
    regenerate: (id, overrides?: Partial<SceneConfigInput>) =>
      apiRequest<TrainingScript>(
        `/training-scripts/${encode(id)}/regenerate`,
        post(overrides ?? {}),
      ),
    duplicate: (id) =>
      apiRequest<TrainingScript>(`/training-scripts/${encode(id)}/duplicate`, {
        method: 'POST',
      }),
  },
  tasks: {
    list: () => listAll<SceneTask>('/scene-tasks'),
    get: (id) => apiRequestOrNull<SceneTask>(`/scene-tasks/${encode(id)}`),
    create: (input: SceneGenerationInput, options: SceneTaskSubmitOptions) =>
      apiRequest<SceneTask>('/scene-tasks', post({ ...input, submit: options.submit })),
    submit: (id) =>
      apiRequest<SceneTask>(`/scene-tasks/${encode(id)}/submit`, { method: 'POST' }),
    retry: (id) =>
      apiRequest<SceneTask>(`/scene-tasks/${encode(id)}/retry`, { method: 'POST' }),
    // live 模式下任务状态由后端 Runner 推进，list() 已覆盖同步语义，无需额外请求。
    sync: async () => {},
  },
  assets: {
    list: () => listAll<SceneAsset>('/scene-assets'),
    get: (id) => apiRequestOrNull<SceneAsset>(`/scene-assets/${encode(id)}`),
    update: (id, input) =>
      apiRequest<SceneAsset>(`/scene-assets/${encode(id)}`, patch(input)),
  },
  activities: {
    list: () => apiRequest<Activity[]>('/activities'),
  },
  uploads: {
    uploadMedia: uploadMediaLive,
    async uploadImage(file, onProgress) {
      const media = await uploadMediaLive(file, undefined, onProgress)
      return {
        id: media.id,
        name: media.name,
        size: media.size,
        type: media.type,
        previewUrl: media.previewUrl,
      }
    },
  },
  evidence: evidenceService,
  settings: {
    get(): AppSettings {
      return getSettings()
    },
    save(patchValue) {
      return saveSettings(patchValue)
    },
    reset() {
      return resetSettings()
    },
    async resetDemoData() {
      throw new Error('演示数据重置仅在演示模式下可用')
    },
  },
}
