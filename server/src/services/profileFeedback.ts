import { Prisma, type PrismaClient } from '@prisma/client'
import { deriveInteractionProfileEvidence } from '../config/interactionProfileEvidence.js'
import { PROFILE_BASIS } from '../config/profileBasis.js'
import { describeProfileFusion, describeProfileScoreChanges } from '../config/sampleEvidenceText.js'
import { hasFusionScore, readCurrentFusion, round1, type FuseResult } from './fusion.js'
import { computeFusion } from './evidence.js'
import { addActivity } from './activities.js'
import { conflict, notFound } from '../utils/errors.js'
import { appendProfileRevision, lockLearnerProfile } from './profilePipeline.js'

/**
 * 将符合观察规则的交互记录纳入融合，更新画像及修订记录。
 * 全部在一个事务内：失败整体回滚，InteractionEvidence 保持可重试。
 * 幂等由 ProfileFeedback.evidenceId 唯一约束 + APPLIED 闸门双重保证。
 */
export async function applyInteractionFeedback(
  prisma: PrismaClient,
  evidenceId: string,
  actorId: string,
  tauDays: number,
) {
  return prisma.$transaction(async (tx) => {
    const evidence = await tx.interactionEvidence.findUnique({
      where: { id: evidenceId },
      include: { learner: { select: { name: true } } },
    })
    if (!evidence) throw notFound('未找到对应的交互证据')
    await lockLearnerProfile(tx, evidence.learnerId)
    if (evidence.status !== 'ACTIVE') {
      throw conflict('该交互证据已失效，无法再次应用')
    }

    // 幂等闸门：已 APPLIED 直接返回既有结果，不重复写证据/叠加/revision
    const existingFeedback = await tx.profileFeedback.findUnique({
      where: { evidenceId },
    })
    if (existingFeedback && existingFeedback.status === 'APPLIED') {
      return {
        feedback: existingFeedback,
        evidence,
        profileId: existingFeedback.profileId,
        applied: false,
      }
    }

    const observationScores = (
      Array.isArray(evidence.observationScores) ? evidence.observationScores : []
    ) as unknown as Parameters<typeof deriveInteractionProfileEvidence>[0]
    const rows = deriveInteractionProfileEvidence(observationScores)
    if (!rows.length) {
      return { feedback: null, evidence, profileId: null, applied: false }
    }

    const inserted = await tx.abilityEvidence.createManyAndReturn({
      data: rows.map((row) => ({
        learnerId: evidence.learnerId,
        source: 'interaction',
        dimensionKey: row.dimensionKey,
        score: round1(row.score),
        confidence: round1(row.confidence),
        features: row.features as unknown as Prisma.InputJsonValue,
        summary: row.summary,
        generatedBy: 'device',
        jobId: `feedback:${evidenceId}:${row.dimensionKey}`,
      })),
      select: { id: true, dimensionKey: true },
    })
    const ids = new Map(inserted.map((item) => [item.dimensionKey, item.id]))

    // PostgreSQL 的 ProfileStatus 枚举中 CONFIRMED 排在 UNCONFIRMED 之后。
    const previous = await tx.abilityProfile.findFirst({
      where: { learnerId: evidence.learnerId },
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    })
    const beforeFusionId = previous?.fusionId
    const beforeSnapshot = {
      id: previous?.id ?? null,
      status: previous?.status ?? null,
      summary: previous?.summary ?? null,
      dimensionInsights: previous?.dimensionInsights ?? null,
      observationSnapshot: previous?.observationSnapshot ?? null,
      fusionId: previous?.fusionId ?? null,
      feedbackCount: previous?.feedbackCount ?? null,
    }

    const fusion = await computeFusion(
      tx,
      evidence.learnerId,
      'FEEDBACK',
      beforeFusionId ?? undefined,
      rows.map((row) => ids.get(row.dimensionKey)!),
      previous?.assessmentId ?? undefined,
      { includeManual: false, tauDays },
    )
    const result = fusion.dimensionScores as unknown as FuseResult
    const afterScores = Object.fromEntries(
      result.dimensions.filter(hasFusionScore)
        .map((dimension) => [dimension.key, dimension.score]),
    )
    const observations = await tx.abilityEvidence.findMany({
      where: { id: { in: result.dimensions.flatMap((dimension) => dimension.evidenceRefs) } },
      select: { id: true, source: true, summary: true, createdAt: true },
    })
    const described = describeProfileFusion(result.dimensions, observations)
    const changes = describeProfileScoreChanges(readCurrentFusion(previous?.fusionSnapshot)?.dimensions, result.dimensions)
    const observed = rows.map(({ dimensionKey }) => PROFILE_BASIS[dimensionKey].shortName).join('、')
    const feedbackLine = `这次训练补充了${observed}的观察。`
    const observationSnapshot = previous?.observationSnapshot
      ? `${previous.observationSnapshot}\n${feedbackLine}`
      : feedbackLine

    const content = {
      ...described,
      dimensionInsights: described.dimensionInsights as Prisma.InputJsonValue,
      observationSnapshot,
      status: 'UNCONFIRMED' as const,
      fusionId: fusion.id,
      fusionSnapshot: result as unknown as Prisma.InputJsonValue,
      lastFeedbackAt: new Date(),
    }
    const profile = previous
      ? await tx.abilityProfile.update({
          where: { id: previous.id },
          data: { ...content, confirmedById: null, confirmedAt: null, feedbackCount: { increment: 1 } },
        })
      : await tx.abilityProfile.create({
          data: {
            ...content,
            learnerId: evidence.learnerId,
            createdById: actorId,
            generatedBy: 'api',
            isDemo: false,
            feedbackCount: 1,
          },
        })

    await appendProfileRevision(
      tx, profile.id, 'feedback', previous ? beforeSnapshot : profile, actorId,
      `${feedbackLine}画像待确认。\n${changes}`,
    )

    await addActivity(tx, {
      type: 'PROFILE',
      title: '训练观察已计入画像',
      detail: `${evidence.learner.name} · ${observed} · 待确认`,
      link: `/profiles/${evidence.learnerId}`,
      actorId,
    })

    const applied = {
      profileId: profile.id,
      beforeFusionId: beforeFusionId ?? null,
      afterFusionId: fusion.id,
      afterScores,
      status: 'APPLIED' as const,
      appliedById: actorId,
      note: feedbackLine,
    }
    const feedback = await tx.profileFeedback.upsert({
      where: { evidenceId },
      create: {
        ...applied,
        learnerId: evidence.learnerId,
        evidenceId,
        beforeSnapshot: beforeSnapshot as unknown as Prisma.InputJsonValue,
      },
      update: applied,
    })

    await tx.interactionEvidence.update({
      where: { id: evidence.id },
      data: { profileFeedbackId: feedback.id },
    })

    return { feedback, evidence, profileId: profile.id, applied: true }
  })
}
