import { Prisma, type PrismaClient } from '@prisma/client'
import {
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_DIMENSION_LABELS,
  type FusionDimensionKey,
} from '../config/fusionConfig.js'
import type { Providers } from '../providers/index.js'
import type { QuestionnaireResultCreateInput } from '../schemas/index.js'
import { badRequest } from '../utils/errors.js'
import { requireLearner } from './activities.js'
import { refreshProfileFromFusion } from './profilePipeline.js'

const MODE_LABELS: Record<QuestionnaireResultCreateInput['mode'], string> = {
  quick: '20 题快速版',
  full: '80 题完整版',
}

function parseCreatedAt(value?: string): Date {
  if (!value) return new Date()
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}

function resultIdOf(features: Prisma.JsonValue | null): string | undefined {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return undefined
  const value = (features as Record<string, unknown>).resultId
  return typeof value === 'string' ? value : undefined
}

/**
 * 测试题参考评分 → 八维问卷证据 → 十二维融合 → 自动更新画像。
 * 同一 resultId 幂等；新的结果会把该学员旧的 ACTIVE 问卷证据置为 SUPERSEDED。
 */
export async function applyQuestionnaireResult(
  prisma: PrismaClient,
  providers: Providers,
  learnerId: string,
  input: QuestionnaireResultCreateInput,
  actorId: string,
  tauDays: number,
) {
  await requireLearner(prisma, learnerId)
  const dimensions = input.dimensions.filter(
    (dimension) => (DIMENSION_SOURCE_WEIGHTS[dimension.key]?.questionnaire ?? 0) > 0,
  )
  if (!dimensions.length) {
    throw badRequest('问卷结果未包含可融合的能力维度')
  }

  const modeLabel = MODE_LABELS[input.mode]
  const refresh = async (evidenceCount: number) => {
    try {
      const profile = await refreshProfileFromFusion(prisma, providers, learnerId, {
        trigger: 'QUESTIONNAIRE',
        actorId,
        tauDays,
        revisionAction: 'questionnaire',
        revisionNote: `测试题参考评分（${modeLabel}）已计入融合：关注指数 ${input.totalPercent}/100，更新 ${evidenceCount} 个维度。`,
        activityDetail: `测试题参考评分 · 关注指数 ${input.totalPercent}/100`,
      })
      return { profileId: profile.id, profileWarning: undefined }
    } catch (error) {
      return {
        profileId: undefined,
        profileWarning:
          error instanceof Error ? error.message : '能力画像自动更新失败',
      }
    }
  }

  const existingRows = await prisma.abilityEvidence.findMany({
    where: { learnerId, source: 'questionnaire' },
    orderBy: { createdAt: 'asc' },
  })
  const sameRows = existingRows.filter(
    (row) => resultIdOf(row.features) === input.resultId,
  )
  const activeSame = sameRows.filter((row) => row.status === 'ACTIVE')
  if (activeSame.length > 0) {
    const latestProfile = await prisma.abilityProfile.findFirst({
      where: { learnerId },
      orderBy: { createdAt: 'desc' },
    })
    const snapshot = latestProfile?.fusionSnapshot as
      | { dimensions?: Array<{ evidenceRefs?: string[] }> }
      | null
      | undefined
    const appliedIds = new Set(
      (snapshot?.dimensions ?? []).flatMap(
        (dimension) => dimension.evidenceRefs ?? [],
      ),
    )
    // 证据已存在且已进入画像快照：幂等返回，不重复叠加修订
    if (activeSame.every((row) => appliedIds.has(row.id))) {
      return {
        evidences: activeSame,
        profileId: latestProfile?.id,
        profileWarning: undefined,
        applied: false,
      }
    }
    // 证据已写入但画像更新曾失败：允许重试，只重算画像
    const outcome = await refresh(activeSame.length)
    return { evidences: activeSame, ...outcome, applied: true }
  }

  const createdAt = parseCreatedAt(input.createdAt)
  const confidence = input.mode === 'full' ? 0.85 : 0.7
  const generatedBy = providers.profile.mode === 'mock' ? 'mock' : 'api'
  const sameByKey = new Map<string, (typeof sameRows)[number]>(
    sameRows.map((row) => [row.dimensionKey, row]),
  )

  const evidences = await prisma.$transaction(async (tx) => {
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
        summary: `测试题参考评分（${modeLabel}）· ${label}关注指数 ${dimension.percent}/100，换算评分 ${dimension.rating}/5。`,
        generatedBy,
        status: 'ACTIVE',
        createdAt,
      }
      const existing = sameByKey.get(dimension.key)
      rows.push(
        existing
          ? await tx.abilityEvidence.update({ where: { id: existing.id }, data })
          : await tx.abilityEvidence.create({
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

  const outcome = await refresh(evidences.length)
  return { evidences, ...outcome, applied: true }
}
