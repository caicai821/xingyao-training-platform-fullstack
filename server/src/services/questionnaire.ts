import { readCurrentFusion } from './fusion.js'
import { questionnaireRating } from '../config/profileBasis.js'
import { Prisma, type PrismaClient } from '@prisma/client'
import {
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_DIMENSION_LABELS,
  type FusionDimensionKey,
} from '../config/fusionConfig.js'
import type { QuestionnaireResultCreateInput } from '../schemas/index.js'
import { badRequest } from '../utils/errors.js'
import { requireLearner } from './activities.js'
import { lockLearnerProfile, refreshLockedProfileFromFusion } from './profilePipeline.js'

const MODE_LABELS: Record<QuestionnaireResultCreateInput['mode'], string> = {
  quick: '20 题快速版',
  full: '80 题完整版',
}

function parseCreatedAt(value?: string): Date {
  if (!value) return new Date()
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}

/**
 * 测试题参考评分 → 八维问卷证据 → 十二维融合 → 自动更新画像。
 * 同一 resultId 幂等；新的结果会把该学员旧的 ACTIVE 问卷证据置为 SUPERSEDED。
 */
export async function applyQuestionnaireResult(
  prisma: PrismaClient,
  learnerId: string,
  input: QuestionnaireResultCreateInput,
  actorId: string,
  tauDays: number,
) {
  await requireLearner(prisma, learnerId)
  const dimensions = input.dimensions.filter(
    (dimension) => (DIMENSION_SOURCE_WEIGHTS[dimension.key]?.questionnaire ?? 0) > 0,
  )
  const distinctKeys = new Set(dimensions.map((item) => item.key))
  if (distinctKeys.size !== dimensions.length ||
      dimensions.some((item) => item.rating !== questionnaireRating(item.percent))) {
    throw badRequest('问卷维度或换算评分无效，请重新提交作答结果')
  }
  if (!dimensions.length) {
    throw badRequest('问卷结果未包含可融合的能力维度')
  }

  const modeLabel = MODE_LABELS[input.mode]
  const createdAt = parseCreatedAt(input.createdAt)
  const confidence = input.mode === 'full' ? 0.85 : 0.7
  const jobId = `questionnaire:${input.resultId}`

  const evidences = await prisma.$transaction(async (tx) => {
    await lockLearnerProfile(tx, learnerId)
    const sameRows = await tx.abilityEvidence.findMany({
      where: {
        learnerId,
        source: 'questionnaire',
        OR: [{ jobId }, { features: { path: ['resultId'], equals: input.resultId } }],
      },
      orderBy: { createdAt: 'asc' },
    })
    if (sameRows.length) return sameRows

    await tx.abilityEvidence.updateMany({
      where: { learnerId, source: 'questionnaire', status: 'ACTIVE' },
      data: { status: 'SUPERSEDED' },
    })

    const rows = []
    for (const dimension of dimensions) {
      const key = dimension.key as FusionDimensionKey
      const label = FUSION_DIMENSION_LABELS[key] ?? key
      const data = {
        score: dimension.rating,
        confidence,
        features: {
          resultId: input.resultId,
          mode: input.mode,
          totalPercent: input.totalPercent,
          percent: dimension.percent,
        } as Prisma.InputJsonValue,
        summary: `${modeLabel} · ${label}关注指数 ${dimension.percent}/100，对应参考分 ${dimension.rating}/5。`,
        generatedBy: 'api',
        jobId,
        status: 'ACTIVE',
        createdAt,
      }
      rows.push(
        await tx.abilityEvidence.create({
          data: {
            learnerId,
            source: 'questionnaire',
            dimensionKey: dimension.key,
            ...data,
          },
        }),
      )
    }
    return rows
  })

  try {
    return await prisma.$transaction(async (tx) => {
      await lockLearnerProfile(tx, learnerId)
      const latestProfile = await tx.abilityProfile.findFirst({
        where: { learnerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      const activeRows = await tx.abilityEvidence.findMany({
        where: { id: { in: evidences.map((row) => row.id) }, status: 'ACTIVE' },
      })
      const snapshot = readCurrentFusion(latestProfile?.fusionSnapshot)
      const appliedIds = new Set(snapshot?.dimensions.flatMap((dimension) => dimension.evidenceRefs) ?? [])
      if (activeRows.every((row) => appliedIds.has(row.id))) {
        return { evidences, profileId: latestProfile?.id, profileWarning: undefined, applied: false }
      }
      const profile = await refreshLockedProfileFromFusion(tx, learnerId, {
        trigger: 'QUESTIONNAIRE',
        actorId,
        tauDays,
        revisionAction: 'questionnaire',
        revisionNote: `${modeLabel}答题结果已计入画像，关注指数 ${input.totalPercent}/100。`,
        activityDetail: `已计入${modeLabel}的参考评分`,
      })
      return { evidences, profileId: profile.id, profileWarning: undefined, applied: true }
    }, { timeout: 30_000 })
  } catch (error) {
    return {
      evidences,
      profileId: undefined,
      profileWarning: error instanceof Error ? error.message : '能力画像自动更新失败',
      applied: true,
    }
  }
}
