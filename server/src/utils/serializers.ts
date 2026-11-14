import type { Prisma } from '@prisma/client'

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
    scores: assessment.scores,
    generalNotes: assessment.generalNotes,
  }
}

export function serializeProfile(profile: Prisma.AbilityProfileGetPayload<object>) {
  return {
    id: profile.id,
    learnerId: profile.learnerId,
    assessmentId: profile.assessmentId,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
    status: lower(profile.status),
    summary: profile.summary,
    strengths: profile.strengths,
    developmentAreas: profile.developmentAreas,
    recommendations: profile.recommendations,
    dimensionInsights: profile.dimensionInsights as Record<string, string>,
    observationSnapshot: profile.observationSnapshot,
    generatedBy: (profile.generatedBy === 'mock' ? 'mock' : 'api') as 'mock' | 'api',
    isDemo: profile.isDemo,
    confirmedAt: iso(profile.confirmedAt),
    fusionId: profile.fusionId ?? undefined,
    fusionSnapshot: (profile.fusionSnapshot as unknown) ?? undefined,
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
    priority: lower(goal.priority),
    status: lower(goal.status),
    targetDate: dateOnly(goal.targetDate),
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  }
}

type ScriptWithOptionalVersions = Prisma.TrainingScriptGetPayload<object> & {
  versions?: Prisma.ScriptVersionGetPayload<object>[]
}

export function serializeScript(script: ScriptWithOptionalVersions) {
  // 列表接口不再携带版本历史（按需加载），history 仅在详情场景有值。
  const versions = [...(script.versions ?? [])].sort((a, b) => a.version - b.version)
  return {
    id: script.id,
    code: script.code,
    learnerId: script.learnerId,
    goalId: script.goalId,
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
  task: Prisma.SceneTaskGetPayload<{ include: { asset: true } }>,
  options: SerializerOptions,
) {
  const images = (task.imageReferences as unknown as StoredImageReference[] | null) ?? []
  return {
    id: task.id,
    code: task.code,
    sourceType: lower(task.sourceType),
    sceneName: task.sceneName,
    scenePurpose: task.scenePurpose,
    prompt: task.prompt,
    learnerId: task.learnerId ?? undefined,
    trainingGoalId: task.trainingGoalId ?? undefined,
    scriptId: task.scriptId ?? undefined,
    imageReferences: images.map((image) => ({
      ...image,
      previewUrl: contentUrl(options, image.id),
    })),
    sceneConfig: task.sceneConfig,
    status: lower(task.status),
    progress: task.progress,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    submittedAt: iso(task.submittedAt),
    completedAt: iso(task.completedAt),
    result: task.result ?? undefined,
    error: task.errorCode
      ? { code: task.errorCode, message: task.errorMessage ?? '生成失败' }
      : undefined,
    assetId: task.asset?.id,
    providerMode: task.providerMode,
    isDemo: task.isDemo,
  }
}

export function serializeAsset(
  asset: Prisma.SceneAssetGetPayload<{ include: { previewFile: true } }>,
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
    previewUrl: asset.previewFile
      ? contentUrl(options, asset.previewFile.id)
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
  activity: Prisma.ActivityGetPayload<{ include: { actor: true } }>,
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
  return {
    id: evidence.id,
    learnerId: evidence.learnerId,
    sampleId: evidence.sampleId ?? undefined,
    assessmentId: evidence.assessmentId ?? undefined,
    source: evidence.source,
    dimensionKey: evidence.dimensionKey,
    score: evidence.score,
    confidence: evidence.confidence,
    weight: evidence.weight,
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
    metrics: evidence.metrics,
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
  const stored = (fusion.dimensionScores ?? {}) as { dimensions?: unknown[] }
  return {
    id: fusion.id,
    learnerId: fusion.learnerId,
    assessmentId: fusion.assessmentId ?? undefined,
    dimensions: stored.dimensions ?? [],
    overallScore: fusion.overallScore,
    legacyOverallScore: fusion.legacyOverallScore,
    algorithmVersion: fusion.algorithmVersion,
    configHash: fusion.configHash,
    trigger: lower(fusion.trigger),
    previousFusionId: fusion.previousFusionId ?? undefined,
    sourceEvidenceIds: fusion.sourceEvidenceIds,
    evidenceCount: fusion.evidenceCount,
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
