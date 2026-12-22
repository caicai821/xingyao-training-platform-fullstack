import { Prisma, type PrismaClient } from '@prisma/client'
import { deriveInteractionProfileEvidence } from '../config/interactionProfileEvidence.js'
import { PROFILE_BASIS } from '../config/profileBasis.js'
import { describeProfileFusion, describeProfileScoreChanges } from '../config/sampleEvidenceText.js'
import { hasFusionScore, readCurrentFusion, round1, type FuseResult } from './fusion.js'
import { computeFusion } from './evidence.js'
import { addActivity } from './activities.js'
import { conflict, notFound } from '../utils/errors.js'
import { lockLearnerProfile } from './profilePipeline.js'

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

    const newEvidenceIds: string[] = []
    for (const row of rows) {
      const created = await tx.abilityEvidence.create({
        data: {
          learnerId: evidence.learnerId,
          source: 'interaction',
          dimensionKey: row.dimensionKey,
          score: round1(row.score),
          confidence: round1(row.confidence),
          features: row.features as unknown as Prisma.InputJsonValue,
          summary: row.summary,
          generatedBy: 'device',
          status: 'ACTIVE',
          // 纳入 [learnerId,source,dimensionKey,jobId] 唯一键，重试/并发不产生重复证据
          jobId: `feedback:${evidenceId}:${row.dimensionKey}`,
        },
      })
      newEvidenceIds.push(created.id)
    }

    // 优先更新已确认画像，没有既有画像时创建。
    let profile = await tx.abilityProfile.findFirst({
      where: { learnerId: evidence.learnerId, status: 'CONFIRMED' },
      orderBy: { createdAt: 'desc' },
    })
    if (!profile) {
      profile = await tx.abilityProfile.findFirst({
        where: { learnerId: evidence.learnerId },
        orderBy: { createdAt: 'desc' },
      })
    }
    const beforeFusionId = profile?.fusionId
    const priorProfileId = profile?.id
    const beforeSnapshot = {
      id: profile?.id ?? null,
      status: profile?.status ?? null,
      summary: profile?.summary ?? null,
      dimensionInsights: profile?.dimensionInsights ?? null,
      observationSnapshot: profile?.observationSnapshot ?? null,
      fusionId: profile?.fusionId ?? null,
      feedbackCount: profile?.feedbackCount ?? null,
    }

    const fusion = await computeFusion(
      tx,
      evidence.learnerId,
      'FEEDBACK',
      beforeFusionId ?? undefined,
      newEvidenceIds,
      profile?.assessmentId ?? undefined,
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
    const changes = describeProfileScoreChanges(readCurrentFusion(profile?.fusionSnapshot)?.dimensions, result.dimensions)
    const observed = rows.map(({ dimensionKey }) => PROFILE_BASIS[dimensionKey].shortName).join('、')
    const feedbackLine = `这次训练补充了${observed}的观察。`
    const observationSnapshot = profile?.observationSnapshot
      ? `${profile.observationSnapshot}\n${feedbackLine}`
      : feedbackLine

    const now = new Date()
    const updateData: Prisma.AbilityProfileUpdateInput = {
      ...described,
      dimensionInsights: described.dimensionInsights as Prisma.InputJsonValue,
      observationSnapshot,
      status: 'UNCONFIRMED',
      confirmedBy: { disconnect: true },
      confirmedAt: null,
      fusionId: fusion.id,
      fusionSnapshot: result as unknown as Prisma.InputJsonValue,
      lastFeedbackAt: now,
      feedbackCount: { increment: 1 },
    }
    if (profile) {
      profile = await tx.abilityProfile.update({ where: { id: profile.id }, data: updateData })
    } else {
      profile = await tx.abilityProfile.create({
        data: {
          learnerId: evidence.learnerId,
          createdById: actorId,
          ...described,
          dimensionInsights: described.dimensionInsights as Prisma.InputJsonValue,
          observationSnapshot,
          generatedBy: 'api',
          isDemo: false,
          status: 'UNCONFIRMED',
          fusionId: fusion.id,
          fusionSnapshot: result as unknown as Prisma.InputJsonValue,
          lastFeedbackAt: now,
          feedbackCount: 1,
        },
      })
    }

    // appendRevision 等价实现（profiles.ts 未导出）：max revision + 1
    const lastRevision = await tx.abilityProfileRevision.findFirst({
      where: { profileId: profile.id },
      orderBy: { revision: 'desc' },
    })
    await tx.abilityProfileRevision.create({
      data: {
        profileId: profile.id,
        revision: (lastRevision?.revision ?? 0) + 1,
        action: 'feedback',
        snapshot: (priorProfileId ? beforeSnapshot : profile) as unknown as Prisma.InputJsonValue,
        note: `${feedbackLine}画像待确认。\n${changes}`,
        createdById: actorId,
      },
    })

    await addActivity(tx, {
      type: 'PROFILE',
      title: '训练观察已计入画像',
      detail: `${evidence.learner.name} · ${observed} · 待确认`,
      link: `/profiles/${evidence.learnerId}`,
      actorId,
    })

    const feedback = await tx.profileFeedback.upsert({
      where: { evidenceId },
      create: {
        learnerId: evidence.learnerId,
        profileId: profile.id,
        evidenceId,
        beforeFusionId: beforeFusionId ?? null,
        afterFusionId: fusion.id,
        beforeSnapshot: beforeSnapshot as unknown as Prisma.InputJsonValue,
        afterScores: afterScores as unknown as Prisma.InputJsonValue,
        status: 'APPLIED',
        appliedById: actorId,
        note: feedbackLine,
      },
      update: {
        profileId: profile.id,
        beforeFusionId: beforeFusionId ?? null,
        afterFusionId: fusion.id,
        afterScores: afterScores as unknown as Prisma.InputJsonValue,
        status: 'APPLIED',
        appliedById: actorId,
        note: feedbackLine,
      },
    })

    await tx.interactionEvidence.update({
      where: { id: evidence.id },
      data: { profileFeedbackId: feedback.id },
    })

    return { feedback, evidence, profileId: profile.id, applied: true }
  })
}
