import { Prisma, type PrismaClient } from '@prisma/client'
import {
  FUSION_DIMENSION_LABELS,
  OBSERVATION_TO_DIMENSION,
  type FusionDimensionKey,
} from '../config/fusionConfig.js'
import type { Providers } from '../providers/index.js'
import { abilityDimensionKeys } from '../schemas/index.js'
import {
  focusDimensions,
  round1,
  strengthDimensions,
  type FuseResult,
} from './fusion.js'
import { computeFusion } from './evidence.js'
import { addActivity } from './activities.js'
import { conflict, notFound } from '../utils/errors.js'

interface InteractionMetricValues {
  completed?: boolean
  attempts?: number
  promptCount?: number
  durationMs?: number
  accuracy?: number
  latencyMs?: number
  helpLevel?: number
  abandoned?: boolean
  emotionEvents?: string[]
}

interface ObservationScoreInput {
  key: string
  score: number
  confidence: number
  indicators: Record<string, number | boolean | string>
  evidenceText: string
}

interface DerivedRow {
  dimensionKey: FusionDimensionKey
  score: number
  confidence: number
  features: Record<string, unknown>
  summary: string
}

/** metrics → 确定性 1–5 基线分 */
function metricsBaseScore(metrics: InteractionMetricValues): number {
  let base = 3
  if (metrics.completed === true) base += 0.6
  if (metrics.completed === false) base -= 0.6
  if (metrics.abandoned) base -= 0.8
  if (typeof metrics.accuracy === 'number') base += (metrics.accuracy - 0.5) * 2
  if (typeof metrics.promptCount === 'number') {
    base -= Math.min(1.5, metrics.promptCount * 0.2)
  }
  if (typeof metrics.helpLevel === 'number') base -= metrics.helpLevel * 0.15
  return round1(Math.min(5, Math.max(1, base)))
}

/**
 * observationScores[].key 经 OBSERVATION_TO_DIMENSION 映射到 12 维，
 * 配合 metrics 做确定性规则打分，按维度聚合为一行。
 */
function deriveRows(
  observationScores: ObservationScoreInput[],
  metrics: InteractionMetricValues,
): DerivedRow[] {
  const base = metricsBaseScore(metrics)
  const delta = (base - 3) * 0.4
  const byDimension = new Map<
    FusionDimensionKey,
    {
      scores: number[]
      confidences: number[]
      texts: string[]
      indicators: Record<string, unknown>
    }
  >()

  for (const observation of observationScores) {
    const dimensions = OBSERVATION_TO_DIMENSION[observation.key] ?? []
    for (const dimension of dimensions) {
      const score = round1(
        Math.min(5, Math.max(1, observation.score + delta)),
      )
      const entry = byDimension.get(dimension) ?? {
        scores: [],
        confidences: [],
        texts: [],
        indicators: {},
      }
      entry.scores.push(score)
      entry.confidences.push(observation.confidence)
      if (observation.evidenceText) entry.texts.push(observation.evidenceText)
      Object.assign(entry.indicators, observation.indicators)
      byDimension.set(dimension, entry)
    }
  }

  // 无可映射观察点时，用 metrics 基线兜底到一组默认维度
  if (byDimension.size === 0) {
    const fallback: FusionDimensionKey[] = [
      'attention',
      'executiveFunction',
      'adaptation',
    ]
    for (const dimension of fallback) {
      byDimension.set(dimension, {
        scores: [base],
        confidences: [0.5],
        texts: [],
        indicators: {},
      })
    }
  }

  const rows: DerivedRow[] = []
  for (const [dimension, entry] of byDimension) {
    const score = round1(
      entry.scores.reduce((sum, value) => sum + value, 0) / entry.scores.length,
    )
    const confidence = round1(
      entry.confidences.reduce((sum, value) => sum + value, 0) /
        entry.confidences.length,
    )
    rows.push({
      dimensionKey: dimension,
      score,
      confidence,
      features: { ...entry.indicators, metrics: { ...metrics } },
      summary:
        entry.texts[0] ??
        `交互反馈：${FUSION_DIMENSION_LABELS[dimension] ?? dimension}得分 ${score}`,
    })
  }
  return rows
}

/**
 * 交互证据 → 能力证据 → 融合 → 原地更新画像 → 修订 → 活动 → ProfileFeedback。
 * 全部在一个事务内：失败整体回滚，InteractionEvidence 保持可重试。
 * 幂等由 ProfileFeedback.evidenceId 唯一约束 + APPLIED 闸门双重保证。
 */
export async function applyInteractionFeedback(
  prisma: PrismaClient,
  providers: Providers,
  evidenceId: string,
  actorId: string,
  tauDays: number,
) {
  return prisma.$transaction(async (tx) => {
    // 同一 evidenceId 的并发应用串行化，避免 APPLIED 闸门读后写竞态
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${evidenceId}))`
    const evidence = await tx.interactionEvidence.findUnique({
      where: { id: evidenceId },
    })
    if (!evidence) throw notFound('未找到对应的交互证据')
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
    ) as unknown as ObservationScoreInput[]
    const metrics = (
      evidence.metrics &&
      typeof evidence.metrics === 'object' &&
      !Array.isArray(evidence.metrics)
        ? evidence.metrics
        : {}
    ) as unknown as InteractionMetricValues
    const rows = deriveRows(observationScores, metrics)

    const generatedBy =
      providers.analyzers.interaction.mode === 'mock' ? 'mock' : 'api'
    const newEvidenceIds: string[] = []
    for (const row of rows) {
      const created = await tx.abilityEvidence.create({
        data: {
          learnerId: evidence.learnerId,
          source: 'interaction',
          dimensionKey: row.dimensionKey,
          score: row.score,
          confidence: row.confidence,
          features: row.features as unknown as Prisma.InputJsonValue,
          summary: row.summary,
          generatedBy,
          status: 'ACTIVE',
          // 纳入 [learnerId,source,dimensionKey,jobId] 唯一键，重试/并发不产生重复证据
          jobId: `feedback:${evidenceId}:${row.dimensionKey}`,
        },
      })
      newEvidenceIds.push(created.id)
    }

    // 目标画像：CONFIRMED 优先，否则最新 UNCONFIRMED；原地更新不新建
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
    if (!profile) throw notFound('该学员尚无能力画像，无法应用交互反馈')

    const beforeFusionId = profile.fusionId
    const beforeSnapshot = {
      id: profile.id,
      status: profile.status,
      summary: profile.summary,
      dimensionInsights: profile.dimensionInsights,
      observationSnapshot: profile.observationSnapshot,
      fusionId: profile.fusionId,
      feedbackCount: profile.feedbackCount,
    }

    const fusion = await computeFusion(
      tx,
      evidence.learnerId,
      'FEEDBACK',
      beforeFusionId ?? undefined,
      newEvidenceIds,
      profile.assessmentId ?? undefined,
      { tauDays },
    )
    const result = fusion.dimensionScores as unknown as FuseResult
    const focus = focusDimensions(result, 3)
    const strengths = strengthDimensions(result, 2)
    const afterScores: Record<string, number> = {}
    for (const dimension of result.dimensions) {
      afterScores[dimension.key] = dimension.score
    }

    const label = (key: FusionDimensionKey): string =>
      FUSION_DIMENSION_LABELS[key] ?? key
    const focusLabels = focus.map(label)

    // dimensionInsights 必须先读旧 8 键再合并，保持 8 键
    const oldInsights =
      (profile.dimensionInsights as Record<string, string> | null) ?? {}
    const insights: Record<string, string> = {}
    for (const key of abilityDimensionKeys) {
      insights[key] = oldInsights[key] ?? ''
    }
    for (const row of rows) {
      const key = row.dimensionKey
      if ((abilityDimensionKeys as readonly string[]).includes(key)) {
        const line = `交互反馈观察：${label(key)}得分 ${row.score}。`
        insights[key] = `${insights[key]}${insights[key] ? ' ' : ''}${line}`.trim()
      }
    }

    const developmentAreas = focus.map(
      (key) => `${label(key)}：建议加强结构化支持与分步练习`,
    )
    const recommendations = [
      ...focus.map((key) =>
        `针对${label(key)}安排短时、可重复的练习，并记录提示次数`,
      ),
      ...(strengths.length
        ? [`可借助${strengths.map(label).join('、')}作为练习切入点`]
        : []),
      '定期回顾交互反馈，必要时重新确认画像后再生成脚本',
    ]
    const summary = `依据交互反馈更新：当前重点关注${focusLabels.join('、')}；优势维度为${
      strengths.map(label).join('、') || '暂无'
    }。整体融合得分 ${result.overallScore}（legacy ${result.legacyOverallScore}）。`
    const feedbackLine = `[${new Date().toISOString()}] 交互反馈：命中 ${rows.length} 个维度，融合 ${fusion.id}，重点 ${focusLabels.join('、')}。`
    const observationSnapshot = profile.observationSnapshot
      ? `${profile.observationSnapshot}\n${feedbackLine}`
      : feedbackLine

    const now = new Date()
    const updateData: Prisma.AbilityProfileUpdateInput = {
      summary,
      strengths: strengths.map(label),
      developmentAreas,
      recommendations,
      dimensionInsights: insights as unknown as Prisma.InputJsonValue,
      observationSnapshot,
      status: 'UNCONFIRMED',
      confirmedBy: { disconnect: true },
      confirmedAt: null,
      fusionId: fusion.id,
      fusionSnapshot: result as unknown as Prisma.InputJsonValue,
      lastFeedbackAt: now,
      feedbackCount: { increment: 1 },
    }
    await tx.abilityProfile.update({
      where: { id: profile.id },
      data: updateData,
    })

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
        snapshot: beforeSnapshot as unknown as Prisma.InputJsonValue,
        note: `交互反馈闭环，融合 ${fusion.id}`,
        createdById: actorId,
      },
    })

    await addActivity(tx, {
      type: 'PROFILE',
      title: '交互反馈已应用，画像待重新确认',
      detail: `${evidence.learnerId} · ${focusLabels.join('、')}`,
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
        note: `命中 ${rows.length} 个维度`,
      },
      update: {
        profileId: profile.id,
        beforeFusionId: beforeFusionId ?? null,
        afterFusionId: fusion.id,
        afterScores: afterScores as unknown as Prisma.InputJsonValue,
        status: 'APPLIED',
        appliedById: actorId,
      },
    })

    await tx.interactionEvidence.update({
      where: { id: evidence.id },
      data: { profileFeedbackId: feedback.id },
    })

    return { feedback, evidence, profileId: profile.id, applied: true }
  })
}
