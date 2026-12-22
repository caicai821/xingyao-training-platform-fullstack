import { Prisma, type PrismaClient } from '@prisma/client'
import {
  MONTHLY_DIMENSION_INSIGHT_VERSION, monthlyObservationStart, type MonthlyDimensionInsights,
} from '../config/monthlyDimensionInsights.js'
import { isCurrentProfileEvidence, PROFILE_BASIS, type ProfileBasisKey } from '../config/profileBasis.js'
import { evidenceSourceWeight } from '../config/fusionConfig.js'
import type { MonthlyDimensionGenerator, MonthlyObservation } from '../providers/monthlyDimensions.js'
import type { AnalyzerKind } from '../providers/types.js'

const SOURCE_LABELS = {
  handwriting: '手写',
  speech: '语音',
  motion: '动作视频',
  multimodal: '多模态联合',
  interaction: '场景交互',
} as const

export async function refreshMonthlyDimensionInsights(
  prisma: PrismaClient,
  generator: MonthlyDimensionGenerator,
  input: {
    learnerId: string
    profileId: string
    kind?: AnalyzerKind
    sampleId?: string
    requireConsent: boolean
  },
) {
  const asOf = new Date()
  const start = monthlyObservationStart(asOf)
  const [learner, evidence, sourceProfile] = await Promise.all([
    prisma.learner.findUniqueOrThrow({
      where: { id: input.learnerId },
      select: { name: true, nickname: true },
    }),
    prisma.abilityEvidence.findMany({
      where: {
        learnerId: input.learnerId,
        source: { in: Object.keys(SOURCE_LABELS) },
        status: 'ACTIVE',
        createdAt: { gte: start, lte: asOf },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.abilityProfile.findFirstOrThrow({
      where: { id: input.profileId, learnerId: input.learnerId },
      select: { fusionId: true },
    }),
  ])
  const eligible = evidence.filter((row) =>
    isCurrentProfileEvidence(row) && Object.hasOwn(PROFILE_BASIS, row.dimensionKey) &&
    evidenceSourceWeight(row.dimensionKey, row.source, row.features) > 0,
  )
  const sampleIds = [...new Set(eligible.flatMap((row) => row.sampleId ? [row.sampleId] : []))]
  const samples = sampleIds.length ? await prisma.observationSample.findMany({
    where: {
      id: { in: sampleIds },
      learnerId: input.learnerId,
      createdAt: { gte: start, lte: asOf },
      ...(input.requireConsent ? { guardianConsent: true } : {}),
    },
    select: { id: true, createdAt: true },
  }) : []
  const sampleTimes = new Map(samples.map((sample) => [sample.id, sample.createdAt]))
  const latestAnalysis: MonthlyObservation[] = []
  const history: MonthlyObservation[] = []
  const oldest = new Map<ProfileBasisKey, string>()
  const names = [learner.name, learner.nickname].filter((name): name is string => Boolean(name?.trim()))

  for (const row of eligible) {
    const time = row.sampleId ? sampleTimes.get(row.sampleId) : row.createdAt
    if (!time) continue
    const dimension = row.dimensionKey as ProfileBasisKey
    const observedAt = time.toISOString()
    const source = SOURCE_LABELS[row.source as keyof typeof SOURCE_LABELS]
    const summary = names.reduce((value, name) => value.replaceAll(name, '学员'), row.summary)
    const observations = row.sampleId && row.sampleId === input.sampleId ? latestAnalysis : history
    observations.push({ dimension, observedAt, source, summary })
    if (!oldest.has(dimension) || observedAt < oldest.get(dimension)!) oldest.set(dimension, observedAt)
  }
  const descriptions = oldest.size
    ? await generator({ kind: input.kind ?? 'interaction', latestAnalysis, history })
    : {}
  const insights: MonthlyDimensionInsights = {
    version: MONTHLY_DIMENSION_INSIGHT_VERSION,
    generatedAt: asOf.toISOString(),
    sourceFusionId: sourceProfile.fusionId ?? undefined,
    dimensions: {},
  }
  for (const [dimension, oldestObservationAt] of oldest) {
    const text = descriptions[dimension]?.trim()
    if (!text) throw new Error('近一个月的维度描述生成不完整')
    insights.dimensions[dimension] = { text, oldestObservationAt }
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`monthly-profile:${input.profileId}`}))`
    const profile = await tx.abilityProfile.findFirstOrThrow({
      where: { id: input.profileId, learnerId: input.learnerId },
      select: { monthlyDimensionInsights: true, fusionId: true },
    })
    if (profile.fusionId !== sourceProfile.fusionId) return
    const stored = profile.monthlyDimensionInsights as MonthlyDimensionInsights | null
    if (stored?.generatedAt && stored.sourceFusionId === insights.sourceFusionId &&
      stored.generatedAt >= insights.generatedAt) return
    await tx.abilityProfile.updateMany({
      where: { id: input.profileId, fusionId: sourceProfile.fusionId },
      data: { monthlyDimensionInsights: insights as unknown as Prisma.InputJsonValue },
    })
  })
}
