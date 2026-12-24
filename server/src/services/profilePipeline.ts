import { Prisma, type PrismaClient } from '@prisma/client'
import { isRecordedScore } from '../config/profileBasis.js'
import { FUSION_DIMENSION_KEYS, type FusionDimensionKey } from '../config/fusionConfig.js'
import { describeProfileFusion, describeProfileScoreChanges } from '../config/sampleEvidenceText.js'
import { addActivity, requireLearner } from './activities.js'
import { computeFusion } from './evidence.js'
import { readCurrentFusion, type FuseResult } from './fusion.js'

export interface RefreshProfileInput {
  trigger?: string
  actorId?: string
  extraNotes?: string
  /** 覆盖修订 action / 说明与活动文案，用于区分问卷、交互等触发来源 */
  revisionAction?: string
  revisionNote?: string
  activityDetail?: string
  /** 融合衰减时间常数（天），由调用方传入 config.fusionDecayTauDays */
  tauDays?: number
}

export async function lockLearnerProfile(tx: Prisma.TransactionClient, learnerId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`learner-profile:${learnerId}`}, 0))`
}

export async function appendProfileRevision(
  tx: Prisma.TransactionClient,
  profileId: string,
  action: string,
  snapshot: unknown,
  actorId: string | undefined,
  note = '',
) {
  const last = await tx.abilityProfileRevision.findFirst({
    where: { profileId },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  })
  await tx.abilityProfileRevision.create({
    data: {
      profileId,
      revision: (last?.revision ?? 0) + 1,
      action,
      snapshot: snapshot as Prisma.InputJsonValue,
      note,
      createdById: actorId,
    },
    select: { id: true },
  })
}

/** 用新权重刷新当前画像。既有分数来源、修订和个性化文字留档。 */
export async function reweightStoredProfiles(prisma: PrismaClient, tauDays: number): Promise<number> {
  const profiles = await prisma.abilityProfile.findMany({
    distinct: ['learnerId'],
    orderBy: [{ learnerId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, learnerId: true, fusionId: true, fusionSnapshot: true, isDemo: true },
  })
  let count = 0
  for (const profile of profiles) {
    const snapshot = profile.fusionSnapshot as Partial<FuseResult> | null
    const previousFusionId = profile.fusionId
    if (profile.isDemo || !previousFusionId || snapshot?.algorithmVersion !== 'fusion-v3') continue
    const updated = await prisma.$transaction(async (tx) => {
      await lockLearnerProfile(tx, profile.learnerId)
      const latest = await tx.abilityProfile.findFirst({
        where: { id: profile.id, fusionId: previousFusionId },
        select: { learnerId: true },
      })
      if (!latest) return false
      const previous = await tx.assessmentFusion.findUnique({ where: { id: previousFusionId }, select: { assessmentId: true } })
      const overrides: Partial<Record<FusionDimensionKey, number>> = {}
      for (const dimension of Array.isArray(snapshot.dimensions) ? snapshot.dimensions : []) {
        if (FUSION_DIMENSION_KEYS.includes(dimension.key) && isRecordedScore(dimension.override)) {
          overrides[dimension.key] = dimension.override
        }
      }
      const fusion = await computeFusion(
        tx, latest.learnerId, 'SOURCE_WEIGHTS', previousFusionId, undefined,
        previous?.assessmentId ?? undefined,
        { includeManual: Boolean(previous?.assessmentId), overrides, tauDays },
      )
      await tx.abilityProfile.update({
        where: { id: profile.id },
        data: { fusionId: fusion.id, fusionSnapshot: fusion.dimensionScores as Prisma.InputJsonValue },
      })
      if (Object.keys(overrides).length) {
        const originals = await tx.fusionOverride.findMany({ where: { fusionId: previousFusionId } })
        await tx.fusionOverride.createMany({
          data: originals.filter((item) => isRecordedScore(overrides[item.dimensionKey as FusionDimensionKey]))
            .map(({ dimensionKey, score, reason, createdById }) => ({
              fusionId: fusion.id, dimensionKey, score, reason, createdById,
            })),
        })
      }
      return true
    })
    if (updated) count++
  }
  return count
}

/**
 * 只融合 ACTIVE 多模态证据 → 生成/更新该学员最新一条画像并自动确认。
 * 画像原地 upsert，保留反馈计数与历史修订。
 */
export async function refreshProfileFromFusion(
  prisma: PrismaClient,
  learnerId: string,
  input: RefreshProfileInput,
) {
  return prisma.$transaction(async (tx) => {
    await lockLearnerProfile(tx, learnerId)
    return refreshLockedProfileFromFusion(tx, learnerId, input)
  }, { timeout: 30_000 })
}

/** 调用方须持有该学员的画像事务锁。 */
export async function refreshLockedProfileFromFusion(
  tx: Prisma.TransactionClient,
  learnerId: string,
  input: RefreshProfileInput,
) {
  const learner = await requireLearner(tx, learnerId)
  const fusion = await computeFusion(
    tx,
    learnerId,
    input.trigger ?? 'AUTO',
    undefined,
    undefined,
    undefined,
    { includeManual: false, tauDays: input.tauDays },
  )
  const result = fusion.dimensionScores as unknown as FuseResult

  const references = result.dimensions.flatMap((dimension) => dimension.evidenceRefs)
  const observations = await tx.abilityEvidence.findMany({
    where: { learnerId, id: { in: references } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, source: true, summary: true, createdAt: true },
  })
  const generated = describeProfileFusion(result.dimensions, observations)
  const now = new Date()

  const existing = await tx.abilityProfile.findFirst({
    where: { learnerId },
    select: { id: true, fusionSnapshot: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  const changes = describeProfileScoreChanges(readCurrentFusion(existing?.fusionSnapshot)?.dimensions, result.dimensions)
  const content = {
    assessmentId: null,
    summary: generated.summary,
    strengths: generated.strengths,
    developmentAreas: generated.developmentAreas,
    recommendations: generated.recommendations,
    dimensionInsights: generated.dimensionInsights as Prisma.InputJsonValue,
    observationSnapshot: input.extraNotes?.trim() ?? '',
    generatedBy: 'api',
    isDemo: false,
    status: 'CONFIRMED' as const,
    confirmedAt: now,
    confirmedById: null,
    fusionId: fusion.id,
    fusionSnapshot: result as unknown as Prisma.InputJsonValue,
  }

  const profile = existing
    ? await tx.abilityProfile.update({ where: { id: existing.id }, data: content })
    : await tx.abilityProfile.create({
        data: {
          ...content,
          learnerId,
          createdById: input.actorId,
        },
      })

  await appendProfileRevision(
    tx,
    profile.id,
    input.revisionAction ?? (existing ? 'auto_updated' : 'auto_generated'),
    profile,
    input.actorId,
    [input.revisionNote, changes].filter(Boolean).join('\n'),
  )

  await addActivity(tx, {
    type: 'PROFILE',
    title: existing ? '能力画像已更新' : '首次生成能力画像',
    detail: `${learner.name} · ${input.activityDetail ?? changes.split('\n')[0]}`,
    link: `/profiles/${learner.id}`,
    actorId: input.actorId,
  })

  return profile
}
