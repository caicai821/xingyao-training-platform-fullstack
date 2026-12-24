import { Prisma, type PrismaClient } from '@prisma/client'
import type { Providers } from '../providers/index.js'
import {
  abilityDimensionKeys,
  type AssessmentCreateInput,
  type ProfileUpdateInput,
} from '../schemas/index.js'
import { notFound } from '../utils/errors.js'
import { readPage, type PageParams } from '../utils/pagination.js'
import { addActivity, requireLearner, type Db } from './activities.js'
import { appendProfileRevision, lockLearnerProfile } from './profilePipeline.js'
import {
  focusDimensions,
  fuseScores,
  hasFusionScore,
  manualScoresFromAssessment,
  strengthDimensions,
} from './fusion.js'

async function profileLearnerId(db: Db, id: string) {
  const profile = await db.abilityProfile.findUnique({ where: { id }, select: { learnerId: true } })
  if (!profile) throw notFound('未找到对应的能力画像')
  return profile.learnerId
}

export async function listAssessments(
  prisma: PrismaClient,
  learnerId: string | undefined,
  page: PageParams,
) {
  const where = { isDemo: false, ...(learnerId ? { learnerId } : {}) }
  return readPage(
    page,
    (range) => prisma.abilityAssessment.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => prisma.abilityAssessment.count({ where }),
  )
}

export async function saveAssessment(
  prisma: PrismaClient,
  learnerId: string,
  input: AssessmentCreateInput,
  actorId: string,
) {
  const learner = await requireLearner(prisma, learnerId)
  return prisma.$transaction(async (tx) => {
    const assessment = await tx.abilityAssessment.create({
      data: {
        learnerId,
        scores: input.scores,
        generalNotes: input.generalNotes,
        author: input.author || '训练指导',
        createdById: actorId,
      },
    })
    await tx.learner.update({
      where: { id: learnerId },
      data: { lastAssessmentAt: assessment.createdAt },
    })
    await addActivity(tx, {
      type: 'ASSESSMENT',
      title: '能力信息已保存',
      detail: `${learner.name} · 新增一次能力记录`,
      link: `/learners/${learner.id}`,
      actorId,
    })
    return assessment
  })
}

export interface ProfileListParams extends PageParams {
  learnerId?: string
  status?: 'unconfirmed' | 'confirmed'
}

export async function listProfiles(prisma: PrismaClient, params: ProfileListParams) {
  const where: Prisma.AbilityProfileWhereInput = {}
  if (params.learnerId) where.learnerId = params.learnerId
  if (params.status) where.status = params.status === 'confirmed' ? 'CONFIRMED' : 'UNCONFIRMED'
  return readPage(
    params,
    (range) => prisma.abilityProfile.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => prisma.abilityProfile.count({ where }),
  )
}

export async function getProfile(prisma: Db, id: string) {
  const profile = await prisma.abilityProfile.findUnique({ where: { id } })
  if (!profile) throw notFound('未找到对应的能力画像')
  return profile
}

export async function generateProfile(
  prisma: PrismaClient,
  providers: Providers,
  learnerId: string,
  input: { assessmentId?: string; extraNotes?: string },
  actorId: string,
  tauDays?: number,
) {
  const learner = await requireLearner(prisma, learnerId)
  const assessment = input.assessmentId
    ? await prisma.abilityAssessment.findFirst({
        where: { id: input.assessmentId, learnerId, isDemo: false },
      })
    : await prisma.abilityAssessment.findFirst({
        where: { learnerId, isDemo: false },
        orderBy: { createdAt: 'desc' },
      })
  if (!assessment) throw notFound('请先完成本次能力信息录入')

  // 人工评分 -> 12 维融合上下文；仅作为可选信息传给 Provider，不落库、不改 8 键契约
  const fusionResult = fuseScores(
    manualScoresFromAssessment(assessment.scores),
    [],
    { tauDays },
  )

  const generated = await providers.profile.analyze({
    learner: {
      id: learner.id,
      name: learner.name,
      nickname: learner.nickname,
      ageGroup: learner.ageGroup,
      traits: learner.traits,
      interests: learner.interests,
      communicationStyle: learner.communicationStyle,
      promptPreference: learner.promptPreference,
      environmentNotes: learner.environmentNotes,
    },
    assessment: {
      scores: assessment.scores as Record<
        string,
        {
          score: number
          description: string
          strengths: string
          concerns: string
          observation: string
        }
      >,
      generalNotes: assessment.generalNotes,
    },
    extraNotes: input.extraNotes,
    fusion: {
      dimensions: fusionResult.dimensions.filter(hasFusionScore).map((dimension) => ({
        key: dimension.key,
        score: dimension.score,
        confidence: dimension.confidence,
      })),
      overallScore: fusionResult.overallScore,
      legacyOverallScore: fusionResult.legacyOverallScore,
      algorithmVersion: fusionResult.algorithmVersion,
      configHash: fusionResult.configHash,
      evidenceCount: fusionResult.evidenceCount,
      focusDimensions: focusDimensions(fusionResult, 3),
      strengthDimensions: strengthDimensions(fusionResult, 2),
    },
    evidenceSummary: {
      evidenceCount: fusionResult.evidenceCount,
      manualOnly: true,
    },
  })

  const insights: Record<string, string> = {}
  for (const key of abilityDimensionKeys) {
    insights[key] = generated.dimensionInsights[key] ?? ''
  }

  const isDemo = providers.profile.mode === 'mock'
  return prisma.$transaction(async (tx) => {
    const profile = await tx.abilityProfile.create({
      data: {
        learnerId,
        assessmentId: assessment.id,
        summary: generated.summary,
        strengths: generated.strengths,
        developmentAreas: generated.developmentAreas,
        recommendations: generated.recommendations,
        dimensionInsights: insights,
        observationSnapshot: generated.observationSnapshot,
        generatedBy: isDemo ? 'mock' : 'api',
        isDemo,
        createdById: actorId,
      },
    })
    await appendProfileRevision(tx, profile.id, 'generated', profile, actorId, '首次生成')
    await addActivity(tx, {
      type: 'PROFILE',
      title: '能力画像已生成',
      detail: `${learner.name} · 待确认`,
      link: `/profiles/${learner.id}`,
      actorId,
    })
    return profile
  })
}

export async function updateProfile(
  prisma: PrismaClient,
  id: string,
  input: ProfileUpdateInput,
  actorId: string,
) {
  const data: Prisma.AbilityProfileUpdateInput = {
    ...input,
    status: 'UNCONFIRMED',
    confirmedBy: { disconnect: true },
    confirmedAt: null,
  }

  return prisma.$transaction(async (tx) => {
    const learnerId = await profileLearnerId(tx, id)
    await lockLearnerProfile(tx, learnerId)
    const existing = await getProfile(tx, id)
    await appendProfileRevision(tx, id, 'updated', existing, actorId, '保存修改')
    const profile = await tx.abilityProfile.update({ where: { id }, data })
    const learner = await tx.learner.findUnique({ where: { id: profile.learnerId }, select: { name: true } })
    await addActivity(tx, {
      type: 'PROFILE',
      title: '能力画像已更新',
      detail: learner?.name ?? '学员',
      link: `/profiles/${profile.learnerId}`,
      actorId,
    })
    return profile
  })
}

export async function confirmProfile(
  prisma: PrismaClient,
  id: string,
  actorId: string,
) {
  return prisma.$transaction(async (tx) => {
    const learnerId = await profileLearnerId(tx, id)
    await lockLearnerProfile(tx, learnerId)
    const existing = await getProfile(tx, id)
    if (existing.status === 'CONFIRMED') return existing
    await appendProfileRevision(tx, id, 'confirmed', existing, actorId, '确认前快照')
    const profile = await tx.abilityProfile.update({
      where: { id },
      data: { status: 'CONFIRMED', confirmedAt: new Date(), confirmedById: actorId },
    })
    const learner = await tx.learner.findUnique({ where: { id: profile.learnerId }, select: { name: true } })
    await addActivity(tx, {
      type: 'PROFILE',
      title: '能力画像已确认',
      detail: learner?.name ?? '学员',
      link: `/profiles/${profile.learnerId}`,
      actorId,
    })
    return profile
  })
}

export async function deleteProfile(prisma: PrismaClient, id: string, actorId: string) {
  await prisma.$transaction(async (tx) => {
    const learnerId = await profileLearnerId(tx, id)
    await lockLearnerProfile(tx, learnerId)
    const deleted = await tx.abilityProfile.deleteMany({ where: { id } })
    if (!deleted.count) throw notFound('未找到对应的能力画像')
    const learner = await tx.learner.findUnique({ where: { id: learnerId }, select: { name: true } })
    await addActivity(tx, {
      type: 'PROFILE',
      title: '能力画像已删除',
      detail: learner?.name ?? '学员',
      link: `/profiles/${learnerId}`,
      actorId,
    })
  })
}

export async function listProfileHistory(
  prisma: PrismaClient,
  id: string,
  page: PageParams,
) {
  await profileLearnerId(prisma, id)
  const where = { profileId: id }
  return readPage(
    page,
    (range) => prisma.abilityProfileRevision.findMany({
      where,
      include: { createdBy: { select: { displayName: true } } },
      orderBy: { revision: 'desc' },
      ...range,
    }),
    () => prisma.abilityProfileRevision.count({ where }),
  )
}
