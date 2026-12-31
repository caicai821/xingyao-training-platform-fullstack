import type {
  AbilityAssessment,
  AbilityEvidence,
  AbilityProfile,
  AbilityScores,
  Activity,
  AnalyzerResult,
  AssessmentFusion,
  FusionOverride,
  InteractionEvidence,
  Learner,
  LearnerInput,
  MediaUploadResult,
  NeuroFindingDefinition,
  NeuroRecord,
  NeuroRecordUpdateInput,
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
  NeuroService,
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
        ...(input.handwritingContext ? {
          handwritingTask: input.handwritingContext.task,
          ...(input.handwritingContext.support ? { handwritingSupport: input.handwritingContext.support } : {}),
        } : {}),
        ...(input.assessmentId ? { assessmentId: input.assessmentId } : {}),
      },
      onProgress,
      signal: input.signal,
    }),
  uploadMultimodalSample: async (assets, input, onProgress) => {
    if (assets.length < 2) throw new Error('多模态样本至少需要两种模态')
    const uploaded: Array<{ fileId: string; kind: string }> = []
    for (let index = 0; index < assets.length; index += 1) {
      const asset = assets[index]
      const existing = input.uploadedFiles?.get(asset.file)
      if (existing) {
        uploaded.push({ fileId: existing, kind: asset.kind })
        continue
      }
      const file = await apiUpload<{ id: string }>(asset.file, {
        url: '/uploads',
        fields: {
          purpose: 'EVIDENCE',
          guardianConsent: String(input.guardianConsent),
          category: asset.kind,
        },
        signal: input.signal,
        onProgress: (progress) => {
          onProgress?.(
            Math.min(99, Math.round(((index + progress / 100) / assets.length) * 100)),
          )
        },
      })
      input.uploadedFiles?.set(asset.file, file.id)
      uploaded.push({ fileId: file.id, kind: asset.kind })
    }
    // 文件已全部传完：100% 表示进入联合分析阶段，而不是继续显示"正在上传"
    onProgress?.(100)
    return apiRequest<ObservationSample>('/observation-samples/multimodal', {
      ...post({
        learnerId: input.learnerId,
        guardianConsent: input.guardianConsent,
        ...(input.assessmentId ? { assessmentId: input.assessmentId } : {}),
        assets: uploaded,
      }),
      signal: input.signal,
    })
  },
  // 解包评分结果，同时保留画像更新状态。
  analyzeSample: (sampleId) =>
    apiRequest<{
      sample: ObservationSample
      result: AnalyzerResult
      profileId?: string
      profileWarning?: string
    }>(
      `/observation-samples/${encode(sampleId)}/analyze`,
      { method: 'POST' },
      // 同步等待样本评分和近一个月的画像文字综合
      { timeoutMs: 600_000 },
    ).then(({ result, profileId, profileWarning }) => ({ ...result, profileId, profileWarning })),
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
  listTrainingSessions: () => listAll<InteractionEvidence>('/training-sessions'),
  // 后端返回 { evidence, feedback }：已触发画像修订，调用方刷新画像即可
  submitInteraction: (input) =>
    apiRequest<{ evidence: InteractionEvidence; feedback: ProfileFeedback | null }>(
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

const neuroService: NeuroService = {
  listAll: (modality) =>
    apiRequest<NeuroRecord[]>(
      `/neuro-records${modality ? `?modality=${encode(modality)}` : ''}`,
      { cache: 'no-store' },
    ),
  listByLearner: (learnerId, modality) =>
    apiRequest<NeuroRecord[]>(
      `/learners/${encode(learnerId)}/neuro-records${modality ? `?modality=${encode(modality)}` : ''}`,
      { cache: 'no-store' },
    ),
  get: (id) => apiRequestOrNull<NeuroRecord>(`/neuro-records/${encode(id)}`, { cache: 'no-store' }),
  listFindingDefinitions: () =>
    apiRequest<NeuroFindingDefinition[]>('/neuro/finding-definitions', { cache: 'no-store' }),
  uploadReport: (file, guardianConsent, onProgress) =>
    apiUpload<{
      id: string
      name: string
      size: number
      type: string
      url?: string
      previewUrl?: string
    }>(file, {
      url: '/uploads',
      fields: { purpose: 'NEURO_REPORT', guardianConsent },
      onProgress,
    }).then((payload) => ({
      id: payload.id,
      name: payload.name,
      mimeType: payload.type,
      size: payload.size,
      url: payload.url ?? payload.previewUrl,
    })),
  createDraft: (learnerId, input) =>
    apiRequest<NeuroRecord>(`/learners/${encode(learnerId)}/neuro-records`, post(input)),
  update: (id, input: NeuroRecordUpdateInput) =>
    apiRequest<NeuroRecord>(`/neuro-records/${encode(id)}`, patch(input)),
  activate: (id) =>
    apiRequest<NeuroRecord>(`/neuro-records/${encode(id)}/activate`, { method: 'POST' }),
  voidRecord: (id, reason = '') =>
    apiRequest<NeuroRecord>(`/neuro-records/${encode(id)}/void`, post({ reason })),
}

export const apiServices: TrainingServices = {
  todos: {
    list: () => apiRequest('/workspace/todos', { cache: 'no-store' }),
  },
  learners: {
    restore: (id) => apiRequest<Learner>('/learners/' + encode(id) + '/restore', { method: 'POST' }),
    archive: (id) => apiRequest<Learner>(`/learners/${encode(id)}`, { method: 'DELETE' }),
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
    delete: (id) => apiRequest<void>(`/profiles/${encode(id)}`, { method: 'DELETE' }),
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
    scenePrompt: (id, signal) => apiRequest(`/training-scripts/${encode(id)}/scene-prompt`, { signal }),
    profileEvidence: (learnerId) => apiRequest('/training-scripts/profile-evidence', post({ learnerId })),
    delete: (id) => apiRequest<void>(`/training-scripts/${encode(id)}`, { method: 'DELETE' }),
    list: () => listAll<TrainingScript>('/training-scripts'),
    get: (id) => apiRequestOrNull<TrainingScript>(`/training-scripts/${encode(id)}`),
    generate: (input: ScriptGenerationInput) =>
      apiRequest<TrainingScript>('/training-scripts/generate', post(input), input.source ? { timeoutMs: 600_000 } : undefined),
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
    archived: () => listAll<SceneTask>('/scene-tasks?archivedOnly=true'),
    restore: id => apiRequest<SceneTask>('/scene-tasks/' + encode(id) + '/restore', { method: 'POST' }),
    providerStatus: (probe) => apiRequest(`/health/scene-provider${probe ? '?probe=1' : ''}`),
    list: () => listAll<SceneTask>('/scene-tasks'),
    async listByIds(ids) {
      const tasks: SceneTask[] = []
      for (let offset = 0; offset < ids.length; offset += 50) {
        const batch = ids.slice(offset, offset + 50).join(',')
        tasks.push(...await apiRequest<SceneTask[]>(`/scene-tasks?ids=${encode(batch)}&pageSize=50`))
      }
      return tasks
    },
    get: (id) => apiRequestOrNull<SceneTask>(`/scene-tasks/${encode(id)}`),
    create: (input: SceneGenerationInput, options: SceneTaskSubmitOptions) =>
      options.draftId
        ? apiRequest<SceneTask>('/scene-tasks/' + encode(options.draftId) + '/draft', patch({ ...input, submit: options.submit }))
        : apiRequest<SceneTask>('/scene-tasks', post({ ...input, submit: options.submit })),
    submit: (id) =>
      apiRequest<SceneTask>(`/scene-tasks/${encode(id)}/submit`, { method: 'POST' }),
    retry: (id) =>
      apiRequest<SceneTask>(`/scene-tasks/${encode(id)}/retry`, { method: 'POST' }),
    cancel: (id) =>
      apiRequest<SceneTask>(`/scene-tasks/${encode(id)}/cancel`, { method: 'POST' }),
    archive: (id) => apiRequest<void>(`/scene-tasks/${encode(id)}`, { method: 'DELETE' }),
    previewPrompt: (description, sceneConfig, signal) =>
      apiRequest('/scene-tasks/prompt-preview', { ...post({ description, sceneConfig }), signal }, { timeoutMs: 125_000 }),
    translatePrompt: (prompt, signal) =>
      apiRequest('/scene-tasks/prompt-translation', { ...post({ prompt }), signal }, { timeoutMs: 65_000 }),
    // live 模式下任务状态由后端 Runner 推进，list() 已覆盖同步语义，无需额外请求。
    sync: async () => {},
  },
  assets: {
    archived: () => listAll<SceneAsset>('/scene-assets?archivedOnly=true'),
    restore: id => apiRequest<SceneAsset>('/scene-assets/' + encode(id) + '/restore', { method: 'POST' }),
    list: () => listAll<SceneAsset>('/scene-assets'),
    get: (id) => apiRequestOrNull<SceneAsset>(`/scene-assets/${encode(id)}`),
    archive: (id) => apiRequest<SceneAsset>(`/scene-assets/${encode(id)}`, { method: 'DELETE' }),
    searchOptions: (signal) => apiRequest('/scene-assets/search-options', { signal }),
    search: (input, signal) => apiRequest('/scene-assets/search', { ...post(input), signal }),
    getLibrary: (id) => apiRequest(`/scene-assets/${encode(id)}/library`),
    updateLibrary: (id, input) => apiRequest(`/scene-assets/${encode(id)}/library`, patch(input)),
    select: (id, input) => apiRequest(`/scene-assets/${encode(id)}/select`, post(input)),
    getSelection: (id, signal) => apiRequest(`/scene-asset-selections/${encode(id)}`, { signal }),
    listTaskSelections: (taskId, signal) => apiRequest(`/scene-asset-selections?taskId=${encode(taskId)}`, { signal }),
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
  neuro: neuroService,
  settings: {
    get: getSettings,
    save: saveSettings,
    reset: resetSettings,
    async resetDemoData() {
      throw new Error('演示数据重置仅在演示模式下可用')
    },
  },
}
