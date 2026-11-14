import { Prisma, type PrismaClient } from '@prisma/client'
import {
  FUSION_DIMENSION_LABELS,
  LEGACY_DIMENSION_KEYS,
} from '../config/fusionConfig.js'
import type { Providers } from '../providers/index.js'
import { addActivity, requireLearner } from './activities.js'
import { computeFusion } from './evidence.js'
import { focusDimensions, strengthDimensions, type FuseResult } from './fusion.js'

type ScoreEntry = {
  score: number
  description: string
  strengths: string
  concerns: string
  observation: string
}

/** 12 维融合分 → Provider 需要的 legacy 8 维叙述输入，不落人工评分记录 */
export function scoresFromFusion(result: FuseResult): Record<string, ScoreEntry> {
  const scores: Record<string, ScoreEntry> = {}
  for (const key of LEGACY_DIMENSION_KEYS) {
    const dimension = result.dimensions.find((item) => item.key === key)
    const score = Math.min(5, Math.max(1, Math.round(dimension?.score ?? 3)))
    const label = FUSION_DIMENSION_LABELS[key] ?? key
    scores[key] = {
      score,
      description:
        score < 3
          ? `建议把${label}任务拆成更短步骤，并增加明确提示。`
          : score >= 4
            ? `${label}可作为练习中的优势支点，逐步迁移到更难情境。`
            : `${label}基本稳定，可结合熟悉情境逐步增加难度。`,
      strengths: score >= 3.5 ? `${label}可作为练习切入点` : '',
      concerns: score < 3 ? `${label}建议增加提示与分步练习` : '',
      observation: '',
    }
  }
  return scores
}

export interface RefreshProfileInput {
  trigger?: string
  actorId: string
  extraNotes?: string
  /** 覆盖修订 action / 说明与活动文案，用于区分问卷、交互等触发来源 */
  revisionAction?: string
  revisionNote?: string
  activityDetail?: string
  /** 融合衰减时间常数（天），由调用方传入 config.fusionDecayTauDays */
  tauDays?: number
}

/**
 * 只融合 ACTIVE 多模态证据 → 生成/更新该学员最新一条画像并自动确认。
 * Provider 调用在事务外；画像原地 upsert，保留反馈计数与历史修订。
 */
export async function refreshProfileFromFusion(
  prisma: PrismaClient,
  providers: Providers,
  learnerId: string,
  input: RefreshProfileInput,
) {
  const learner = await requireLearner(prisma, learnerId)
  const fusion = await computeFusion(
    prisma,
    learnerId,
    input.trigger ?? 'AUTO',
    undefined,
    undefined,
    undefined,
    { includeManual: false, tauDays: input.tauDays },
  )
  const result = fusion.dimensionScores as unknown as FuseResult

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
      scores: scoresFromFusion(result),
      generalNotes: '根据多模态样本与场景交互自动生成',
    },
    extraNotes: input.extraNotes,
    fusion: {
      dimensions: result.dimensions.map((dimension) => ({
        key: dimension.key,
        score: dimension.score,
        confidence: dimension.confidence,
      })),
      overallScore: result.overallScore,
      legacyOverallScore: result.legacyOverallScore,
      algorithmVersion: result.algorithmVersion,
      configHash: result.configHash,
      evidenceCount: result.evidenceCount,
      focusDimensions: focusDimensions(result, 3),
      strengthDimensions: strengthDimensions(result, 2),
    },
    evidenceSummary: {
      evidenceCount: result.evidenceCount,
      manualOnly: false,
    },
  })

  const insights: Record<string, string> = {}
  for (const key of LEGACY_DIMENSION_KEYS) {
    insights[key] = generated.dimensionInsights[key] ?? ''
  }
  const isDemo = providers.profile.mode === 'mock'
  const now = new Date()

  return prisma.$transaction(async (tx) => {
    const existing = await tx.abilityProfile.findFirst({
      where: { learnerId },
      orderBy: { createdAt: 'desc' },
    })
    const content = {
      assessmentId: null,
      summary: generated.summary,
      strengths: generated.strengths,
      developmentAreas: generated.developmentAreas,
      recommendations: generated.recommendations,
      dimensionInsights: insights as Prisma.InputJsonValue,
      observationSnapshot: generated.observationSnapshot,
      generatedBy: isDemo ? 'mock' : 'api',
      isDemo,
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

    const last = await tx.abilityProfileRevision.findFirst({
      where: { profileId: profile.id },
      orderBy: { revision: 'desc' },
    })
    await tx.abilityProfileRevision.create({
      data: {
        profileId: profile.id,
        revision: (last?.revision ?? 0) + 1,
        action:
          input.revisionAction ?? (existing ? 'auto_updated' : 'auto_generated'),
        snapshot: profile as unknown as Prisma.InputJsonValue,
        note:
          input.revisionNote ??
          (existing ? '多模态证据更新画像' : '多模态证据自动生成画像'),
        createdById: input.actorId,
      },
    })

    await addActivity(tx, {
      type: 'PROFILE',
      title: existing ? '能力画像已自动更新' : '能力画像已自动生成',
      detail: `${learner.name} · ${input.activityDetail ?? '12 维融合'}`,
      link: `/profiles/${learner.id}`,
      actorId: input.actorId,
    })

    return profile
  })
}
