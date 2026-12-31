import { readCurrentFusion, type FuseResult } from '../services/fusion.js'
import { evidenceSourceWeight, jointSourceContribution, type FusionDimensionKey } from '../config/fusionConfig.js'
import type { TaskWithAsset } from '../services/tasks.js'
import type { Prisma, SceneAsset } from '@prisma/client'

type ScriptStep = {
  id: string
  title: string
  trigger: string
  prompt: string
  expectedBehavior: string
  completion: string
  observationPoints: string[]
}

const iso = (value: Date | null | undefined): string | undefined => value?.toISOString()
// 按服务器本地时区取日期：UTC 截断会把东八区凌晨的日期错推前一天
const dateOnly = (value: Date | null | undefined): string | undefined => {
  if (!value) return undefined
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
const lower = (value: string) => value.toLowerCase()

export interface SerializerOptions {
  publicBaseUrl: string
  sceneTaskRunnerEnabled?: boolean
}

export function contentUrl(options: SerializerOptions, fileId: string): string {
  return `${options.publicBaseUrl}/api/v1/uploads/${fileId}/content`
}

export function serializeUser(user: {
  id: string
  username: string
  displayName: string
  role: string
  status: string
  createdAt?: Date
}) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: lower(user.status),
    createdAt: user.createdAt?.toISOString(),
  }
}

export function serializeLearner(learner: Prisma.LearnerGetPayload<object>) {
  return {
    id: learner.id,
    code: learner.code,
    name: learner.name,
    nickname: learner.nickname ?? undefined,
    ageGroup: learner.ageGroup,
    status: lower(learner.status),
    traits: learner.traits,
    interests: learner.interests,
    communicationStyle: learner.communicationStyle,
    promptPreference: learner.promptPreference,
    environmentNotes: learner.environmentNotes,
    currentGoalText: learner.currentGoalText,
    notes: learner.notes,
    createdAt: learner.createdAt.toISOString(),
    updatedAt: learner.updatedAt.toISOString(),
    lastAssessmentAt: iso(learner.lastAssessmentAt),
  }
}

export function serializeAssessment(assessment: Prisma.AbilityAssessmentGetPayload<object>) {
  return {
    id: assessment.id,
    learnerId: assessment.learnerId,
    createdAt: assessment.createdAt.toISOString(),
    author: assessment.author,
    isDemo: assessment.isDemo,
    scores: assessment.scores,
    generalNotes: assessment.generalNotes,
  }
}

export function serializeProfile(profile: Prisma.AbilityProfileGetPayload<object>) {
  const fusionSnapshot = readCurrentFusion(profile.fusionSnapshot)
  const suppressNarrative = profile.generatedBy === 'seed' || Boolean(profile.fusionSnapshot && !fusionSnapshot)
  return {
    id: profile.id,
    learnerId: profile.learnerId,
    assessmentId: profile.assessmentId,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
    status: lower(profile.status),
    summary: suppressNarrative ? '' : profile.summary,
    strengths: suppressNarrative ? [] : profile.strengths,
    developmentAreas: suppressNarrative ? [] : profile.developmentAreas,
    recommendations: suppressNarrative ? [] : profile.recommendations,
    dimensionInsights: suppressNarrative ? {} : profile.dimensionInsights as Record<string, string>,
    monthlyDimensionInsights: suppressNarrative ? undefined : profile.monthlyDimensionInsights ?? undefined,
    observationSnapshot: suppressNarrative ? '' : profile.observationSnapshot,
    generatedBy: (profile.generatedBy === 'mock' ? 'mock' : 'api') as 'mock' | 'api',
    isDemo: profile.isDemo,
    confirmedAt: iso(profile.confirmedAt),
    fusionId: profile.fusionId ?? undefined,
    fusionSnapshot: fusionSnapshot ?? undefined,
    lastFeedbackAt: iso(profile.lastFeedbackAt),
    feedbackCount: profile.feedbackCount,
  }
}

export function serializeGoal(goal: Prisma.TrainingGoalGetPayload<object>) {
  return {
    id: goal.id,
    learnerId: goal.learnerId,
    profileId: goal.profileId ?? undefined,
    title: goal.title,
    category: goal.category,
    description: goal.description,
    successCriteria: goal.successCriteria,
    relatedDimensions: goal.relatedDimensions,
    sceneOptions: goal.sceneOptions ?? undefined,
    priority: lower(goal.priority),
    status: lower(goal.status),
    targetDate: dateOnly(goal.targetDate),
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  }
}

type ScriptWithOptionalVersions = Omit<Prisma.TrainingScriptGetPayload<object>, 'scenePrompt' | 'sourceDetails'> & {
  sourceDetails?: Prisma.JsonValue
  versions?: Prisma.ScriptVersionGetPayload<object>[]
}

export function serializeScript(script: ScriptWithOptionalVersions, includeSourceDetails = false) {
  // 列表接口不再携带版本历史（按需加载），history 仅在详情场景有值。
  const versions = [...(script.versions ?? [])].sort((a, b) => a.version - b.version)
  return {
    id: script.id,
    code: script.code,
    learnerId: script.learnerId,
    goalId: script.goalId ?? undefined,
    source: lower(script.source),
    ...(includeSourceDetails && script.sourceDetails ? { sourceDetails: script.sourceDetails } : {}),
    profileWindowStart: iso(script.profileWindowStart),
    profileWindowEnd: iso(script.profileWindowEnd),
    name: script.name,
    objective: script.objective,
    scenarioSummary: script.scenarioSummary,
    status: lower(script.status),
    version: script.version,
    preparation: script.preparation,
    environmentElements: script.environmentElements,
    steps: script.steps as unknown as ScriptStep[],
    sceneAdaptation: script.sceneAdaptation,
    cautions: script.cautions,
    sceneConfig: script.sceneConfig,
    createdAt: script.createdAt.toISOString(),
    updatedAt: script.updatedAt.toISOString(),
    confirmedAt: iso(script.confirmedAt),
    history: versions.map((version) => ({
      id: version.id,
      version: version.version,
      savedAt: version.savedAt.toISOString(),
      name: version.name,
      objective: version.objective,
      scenarioSummary: version.scenarioSummary,
      steps: version.steps as unknown as ScriptStep[],
      note: version.note,
    })),
    generatedBy: (script.generatedBy === 'mock' ? 'mock' : 'api') as 'mock' | 'api',
    isDemo: script.isDemo,
  }
}

interface StoredImageReference {
  id: string
  name?: string
  size?: number
  type?: string
}

export function serializeTask(
  task: TaskWithAsset,
  options: SerializerOptions,
) {
  const images = (task.imageReferences as unknown as StoredImageReference[] | null) ?? []
  const active = task.status === 'PENDING' || task.status === 'QUEUED' || task.status === 'GENERATING'
  const idleMs = Date.now() - (task.lastProgressAt ?? task.updatedAt).getTime()
  let notice: { code: string; message: string } | undefined
  if (task.status === 'PENDING' && options.sceneTaskRunnerEnabled === false && idleMs >= 30_000) {
    notice = { code: 'TASK_RUNNER_DISABLED', message: '当前 API 未启用场景任务处理器，请联系管理员确认后台任务服务是否运行。' }
  } else if ((active || task.status === 'CANCELLED') && task.errorCode && task.errorMessage) {
    notice = {
      code: task.errorCode,
      message: active ? `${task.errorMessage.replace(/[。！]$/, '')}。系统正在自动重试。` : task.errorMessage,
    }
  } else if (task.status === 'PENDING' && idleMs >= 30_000) {
    notice = { code: 'WAITING_FOR_SUBMISSION', message: '尚未收到生成服务的接单确认，任务可能仍在本地排队或准备输入。' }
  } else if (task.status === 'QUEUED' && idleMs >= 120_000) {
    notice = { code: 'QUEUE_DELAY', message: '生成服务已接单，仍在等待计算资源，可以继续等待或取消任务。' }
  } else if (task.status === 'GENERATING' && idleMs >= 120_000) {
    notice = { code: 'PROGRESS_DELAY', message: '生成服务仍在处理，但已有两分钟或更久没有报告新进度。达到任务时限后会自动结束。' }
  }
  return {
    id: task.id,
    code: task.code,
    sourceType: lower(task.sourceType),
    sceneName: task.sceneName,
    verbatimPrompt: task.verbatimPrompt,
    scenePurpose: task.scenePurpose,
    ...(task.sourceType === 'SCRIPT' ? {} : { prompt: task.prompt }),
    learnerId: task.learnerId ?? undefined,
    trainingGoalId: task.trainingGoalId ?? undefined,
    scriptId: task.scriptId ?? undefined,
    imageReferences: images.map((image) => ({
      ...image,
      previewUrl: contentUrl(options, image.id),
    })),
    sceneConfig: task.sceneConfig,
    status: lower(task.status),
    progress: !task.providerJobId && task.progress === 2 ? 0 : task.progress,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    submittedAt: iso(task.submittedAt),
    completedAt: iso(task.completedAt),
    result: task.result ?? undefined,
    notice,
    error: task.status === 'FAILED' && task.errorCode
      ? { code: task.errorCode, message: task.errorMessage ?? '生成失败' }
      : undefined,
    assetId: task.asset?.archivedAt ? undefined : task.asset?.id,
    assetArchived: task.asset?.archivedAt ? true : undefined,
    archivedAt: iso(task.archivedAt),
    providerMode: task.providerMode,
    isDemo: task.isDemo,
  }
}

export function serializeAsset(
  asset: Omit<SceneAsset, 'libraryDraft' | 'libraryMetadata'>,
  options: SerializerOptions,
) {
  return {
    id: asset.id,
    taskId: asset.taskId,
    name: asset.name,
    sceneType: asset.sceneType,
    description: asset.description,
    learnerId: asset.learnerId ?? undefined,
    trainingGoalId: asset.trainingGoalId ?? undefined,
    scriptId: asset.scriptId ?? undefined,
    sourceType: lower(asset.sourceType),
    createdAt: asset.createdAt.toISOString(),
    updatedAt: asset.updatedAt.toISOString(),
    tags: asset.tags,
    previewSeed: asset.previewSeed,
    previewUrl: asset.previewFileId
      ? contentUrl(options, asset.previewFileId)
      : (asset.previewUrl ?? undefined),
    sceneFileUrl: asset.sceneFileUrl ?? undefined,
    sceneUrl: asset.sceneUrl ?? undefined,
    representation: asset.representation ?? 'panorama',
    planJson: asset.planJson ?? undefined,
    isDemo: asset.isDemo,
    note: asset.note,
    archivedAt: iso(asset.archivedAt),
  }
}

export function serializeActivity(
  activity: Prisma.ActivityGetPayload<{ include: { actor: { select: { displayName: true } } } }>,
) {
  return {
    id: activity.id,
    type: lower(activity.type),
    title: activity.title,
    detail: activity.detail,
    at: activity.at.toISOString(),
    link: activity.link ?? undefined,
    actorName: activity.actor?.displayName ?? undefined,
  }
}

export function serializeUpload(
  file: Prisma.UploadFileGetPayload<object>,
  options: SerializerOptions,
) {
  const url = contentUrl(options, file.id)
  return {
    id: file.id,
    name: file.originalName,
    size: file.size,
    type: file.mimeType,
    previewUrl: url,
    url,
    createdAt: file.createdAt.toISOString(),
    uploadedById: file.uploadedById ?? undefined,
    category: file.category,
    purpose: file.purpose,
    guardianConsent: file.guardianConsent,
    retentionUntil: iso(file.retentionUntil),
  }
}

/* ------------------- 多模态证据 / 融合 / 交互反馈 ------------------- */

export function serializeObservationSample(
  sample: Prisma.ObservationSampleGetPayload<object>,
) {
  return {
    id: sample.id,
    learnerId: sample.learnerId,
    assessmentId: sample.assessmentId ?? undefined,
    fileId: sample.fileId ?? undefined,
    assets: (sample.assets as unknown) ?? undefined,
    kind: sample.kind,
    status: lower(sample.status),
    analyzerMode: sample.analyzerMode,
    analyzerId: sample.analyzerId,
    analyzerVersion: sample.analyzerVersion,
    guardianConsent: sample.guardianConsent,
    consentAt: iso(sample.consentAt),
    consentById: sample.consentById ?? undefined,
    retentionUntil: iso(sample.retentionUntil),
    rawFeatures: sample.rawFeatures ?? undefined,
    warnings: sample.warnings,
    summary: sample.summary,
    isDemo: sample.isDemo,
    createdAt: sample.createdAt.toISOString(),
    updatedAt: sample.updatedAt.toISOString(),
  }
}

export function serializeAbilityEvidence(
  evidence: Prisma.AbilityEvidenceGetPayload<object>,
) {
  const joint = evidence.source === 'multimodal' && evidence.status === 'ACTIVE'
    ? jointSourceContribution(evidence.dimensionKey as FusionDimensionKey, evidence.features)
    : null
  return {
    id: evidence.id,
    learnerId: evidence.learnerId,
    sampleId: evidence.sampleId ?? undefined,
    assessmentId: evidence.assessmentId ?? undefined,
    source: evidence.source,
    dimensionKey: evidence.dimensionKey,
    score: joint?.score ?? evidence.score,
    confidence: joint?.confidence ?? evidence.confidence,
    weight: evidenceSourceWeight(evidence.dimensionKey, evidence.source, evidence.features),
    features: evidence.features ?? undefined,
    summary: evidence.summary,
    generatedBy: evidence.generatedBy,
    status: lower(evidence.status),
    createdAt: evidence.createdAt.toISOString(),
  }
}

export function serializeInteractionEvidence(
  evidence: Prisma.InteractionEvidenceGetPayload<object>,
) {
  return {
    id: evidence.id,
    learnerId: evidence.learnerId,
    sessionId: evidence.sessionId ?? undefined,
    scriptId: evidence.scriptId ?? undefined,
    taskId: evidence.taskId ?? undefined,
    stepId: evidence.stepId ?? undefined,
    eventType: lower(evidence.eventType),
    metrics: Object.fromEntries(Object.entries(evidence.metrics ?? {}).filter(([key]) => key !== 'recordedBy')),
    observationScores: evidence.observationScores,
    score: evidence.score,
    confidence: evidence.confidence,
    source: evidence.source,
    idempotencyKey: evidence.idempotencyKey,
    status: lower(evidence.status),
    profileFeedbackId: evidence.profileFeedbackId ?? undefined,
    createdAt: evidence.createdAt.toISOString(),
  }
}

export function serializeFusion(fusion: Prisma.AssessmentFusionGetPayload<object>) {
  const historical = fusion.algorithmVersion === 'fusion-v3'
    ? fusion.dimensionScores as unknown as FuseResult
    : null
  const stored = readCurrentFusion(fusion.dimensionScores) ||
    (historical && Array.isArray(historical.dimensions) ? historical : null)
  return {
    id: fusion.id,
    learnerId: fusion.learnerId,
    assessmentId: fusion.assessmentId ?? undefined,
    dimensions: stored?.dimensions ?? [],
    overallScore: stored?.overallScore ?? null,
    legacyOverallScore: stored?.legacyOverallScore ?? null,
    algorithmVersion: fusion.algorithmVersion,
    configHash: fusion.configHash,
    trigger: lower(fusion.trigger),
    previousFusionId: fusion.previousFusionId ?? undefined,
    sourceEvidenceIds: fusion.sourceEvidenceIds,
    evidenceCount: stored?.evidenceCount ?? 0,
    insufficientCount: fusion.insufficientCount,
    conflictCount: fusion.conflictCount,
    createdAt: fusion.createdAt.toISOString(),
  }
}

export function serializeFusionOverride(
  override: Prisma.FusionOverrideGetPayload<object>,
) {
  return {
    id: override.id,
    fusionId: override.fusionId,
    dimensionKey: override.dimensionKey,
    score: override.score,
    reason: override.reason,
    createdAt: override.createdAt.toISOString(),
  }
}

export function serializeProfileFeedback(
  feedback: Prisma.ProfileFeedbackGetPayload<object>,
) {
  return {
    id: feedback.id,
    learnerId: feedback.learnerId,
    profileId: feedback.profileId,
    evidenceId: feedback.evidenceId,
    beforeFusionId: feedback.beforeFusionId ?? undefined,
    afterFusionId: feedback.afterFusionId ?? undefined,
    beforeSnapshot: feedback.beforeSnapshot,
    afterScores: feedback.afterScores,
    status: lower(feedback.status),
    note: feedback.note,
    createdAt: feedback.createdAt.toISOString(),
  }
}
