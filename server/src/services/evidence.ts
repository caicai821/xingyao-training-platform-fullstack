import { randomUUID } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import type { AppConfig } from '../config/env.js'
import {
  FUSION_DECAY_TAU_DAYS,
  type EvidenceSource,
  type FusionDimensionKey,
} from '../config/fusionConfig.js'
import type { Providers } from '../providers/index.js'
import type { AnalyzerKind } from '../providers/index.js'
import type {
  EvidenceCreateInput,
  FusionOverrideInput,
  InteractionEvidenceCreateInput,
} from '../schemas/index.js'
import {
  fuseScores,
  manualScoresFromAssessment,
  type FusionInputRow,
} from './fusion.js'
import { notFound, forbidden } from '../utils/errors.js'
import type { PageParams } from '../utils/pagination.js'
import { createSignedContentUrl, resolveUploadPath } from './uploads.js'
import type { Db } from './activities.js'

export interface EvidenceQuery {
  learnerId?: string
  source?: string
  status?: string
}

export interface CreateSampleInput {
  learnerId: string
  kind: string
  fileId?: string
  guardianConsent?: boolean
  assessmentId?: string
}

export interface ComputeFusionOptions {
  tauDays?: number
  overrides?: Partial<Record<FusionDimensionKey, number>>
  includeManual?: boolean
}

const KIND_TO_ANALYZER: Record<string, AnalyzerKind> = {
  handwriting_image: 'handwriting',
  speech_audio: 'speech',
  motion_video: 'motion',
  interaction_log: 'interaction',
}

function kindToAnalyzer(kind: string): AnalyzerKind {
  return KIND_TO_ANALYZER[kind] ?? 'interaction'
}

/* ----------------------------- 观察样本 ----------------------------- */

export async function listSamples(db: Db, learnerId: string | undefined, page: PageParams) {
  const where = learnerId ? { learnerId } : undefined
  const [total, items] = await Promise.all([
    db.observationSample.count({ where }),
    db.observationSample.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
  ])
  return { items, total }
}

export async function getSample(db: Db, id: string) {
  const sample = await db.observationSample.findUnique({ where: { id } })
  if (!sample) throw notFound('未找到对应的观察样本')
  return sample
}

export async function createSample(
  db: Db,
  config: AppConfig,
  actorId: string,
  input: CreateSampleInput,
) {
  const now = new Date()
  const consent = input.guardianConsent ?? false
  return db.observationSample.create({
    data: {
      learnerId: input.learnerId,
      assessmentId: input.assessmentId ?? null,
      fileId: input.fileId ?? null,
      kind: input.kind,
      status: 'PENDING',
      guardianConsent: consent,
      consentAt: consent ? now : null,
      consentById: consent ? actorId : null,
      retentionUntil: new Date(
        now.getTime() + config.evidenceRetentionDays * 86_400_000,
      ),
      isDemo: true,
      createdById: actorId,
    },
  })
}

/**
 * 调对应 Analyzer → 每个维度写一行 AbilityEvidence（status ACTIVE）
 * → 更新样本 status / rawFeatures / warnings。mock 模式结果确定性。
 */
export async function analyzeSample(
  prisma: PrismaClient,
  providers: Providers,
  config: AppConfig,
  sampleId: string,
) {
  const sample = await getSample(prisma, sampleId)
  if (config.guardianConsentRequired && !sample.guardianConsent) {
    throw forbidden('该样本缺少监护人授权，无法进行识别分析')
  }
  const kind = kindToAnalyzer(sample.kind)
  const analyzer = providers.analyzers[kind]
  const jobId = `analysis:${sample.id}:${kind}`
  const file = sample.fileId
    ? await prisma.uploadFile.findUnique({ where: { id: sample.fileId } })
    : null
  const learner = await prisma.learner.findUnique({
    where: { id: sample.learnerId },
    select: { ageGroup: true },
  })
  const result = await analyzer.analyze({
    jobId,
    kind,
    sampleId: sample.id,
    learnerId: sample.learnerId,
    ageGroup: learner?.ageGroup,
    mimeType: file?.mimeType,
    storageKey: file?.storageKey,
    filePath: file ? resolveUploadPath(config, file.storageKey) : undefined,
    contentUrl: file ? createSignedContentUrl(config, file.id) : undefined,
  })

  const evidenceIds: string[] = []
  if (result.status === 'succeeded') {
    for (const dimension of result.dimensions) {
      const evidence = await createEvidence(prisma, {
        learnerId: sample.learnerId,
        source: kind,
        dimensionKey: dimension.key,
        score: dimension.score,
        confidence: dimension.confidence,
        summary: dimension.evidenceText,
        sampleId: sample.id,
        features: {
          ...dimension.indicators,
          jobId: result.jobId,
          analyzerId: result.analyzerId,
        },
        jobId: result.jobId,
      }, analyzer.mode === 'mock' ? 'mock' : 'api')
      evidenceIds.push(evidence.id)
    }
  }

  const updated = await prisma.observationSample.update({
    where: { id: sampleId },
    data: {
      status: result.status === 'succeeded' ? 'SUCCEEDED' : 'FAILED',
      analyzerMode: analyzer.mode,
      analyzerId: result.analyzerId,
      analyzerVersion: result.analyzerVersion,
      rawFeatures: {
        dimensions: result.dimensions,
        warnings: result.warnings,
        ...(result.meta ? { meta: result.meta } : {}),
      } as unknown as Prisma.InputJsonValue,
      warnings: result.warnings,
      summary:
        result.status === 'succeeded'
          ? `已生成 ${result.dimensions.length} 条能力证据`
          : (result.error?.message ?? '分析失败'),
      isDemo: result.isDemo,
    },
  })
  return { sample: updated, result, evidenceIds }
}

/* ----------------------------- 能力证据 ----------------------------- */

export async function listEvidences(db: Db, query: EvidenceQuery, page: PageParams) {
  const where: Prisma.AbilityEvidenceWhereInput = {}
  if (query.learnerId) where.learnerId = query.learnerId
  if (query.source) where.source = query.source
  if (query.status) where.status = query.status.toUpperCase()
  const [total, items] = await Promise.all([
    db.abilityEvidence.count({ where }),
    db.abilityEvidence.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
  ])
  return { items, total }
}

/** jobId 幂等：同一学员 + 来源 + 维度 + jobId 由数据库唯一键保证不重复 */
export async function createEvidence(
  db: Db,
  input: EvidenceCreateInput,
  generatedBy: 'mock' | 'api' = 'mock',
) {
  const data: Prisma.AbilityEvidenceUncheckedCreateInput = {
    learnerId: input.learnerId,
    sampleId: input.sampleId ?? null,
    source: input.source,
    dimensionKey: input.dimensionKey,
    score: input.score,
    confidence: input.confidence,
    features: {
      ...(input.features ?? {}),
      ...(input.jobId ? { jobId: input.jobId } : {}),
    } as unknown as Prisma.InputJsonValue,
    summary: input.summary,
    generatedBy,
    status: 'ACTIVE',
    jobId: input.jobId ?? null,
  }

  if (input.jobId) {
    const where = {
      learnerId_source_dimensionKey_jobId: {
        learnerId: input.learnerId,
        source: input.source,
        dimensionKey: input.dimensionKey,
        jobId: input.jobId,
      },
    }
    try {
      return await db.abilityEvidence.upsert({
        where,
        create: data,
        update: {},
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return await db.abilityEvidence.findUniqueOrThrow({ where })
      }
      throw error
    }
  }

  return db.abilityEvidence.create({ data })
}

/* ----------------------------- 融合评分 ----------------------------- */

/**
 * 读最新人工评分 + 全部 ACTIVE 证据 → fuseScores → 落一条 AssessmentFusion。
 * 返回融合行；dimensionScores 存整份 FuseResult 便于画像快照复用。
 */
export async function computeFusion(
  db: Db,
  learnerId: string,
  trigger: string,
  previousFusionId?: string,
  sourceEvidenceIds?: string[],
  assessmentId?: string,
  options: ComputeFusionOptions = {},
) {
  const includeManual = options.includeManual !== false
  const assessment = includeManual
    ? assessmentId
      ? await db.abilityAssessment.findUnique({ where: { id: assessmentId } })
      : await db.abilityAssessment.findFirst({
          where: { learnerId },
          orderBy: { createdAt: 'desc' },
        })
    : null
  const manual = manualScoresFromAssessment(assessment?.scores)

  const evidences = await db.abilityEvidence.findMany({
    where: { learnerId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
  })
  const rows: FusionInputRow[] = evidences.map((row) => ({
    source: row.source as EvidenceSource,
    dimensionKey: row.dimensionKey as FusionDimensionKey,
    score: row.score,
    confidence: row.confidence,
    weight: row.weight > 0 ? row.weight : undefined,
    evidenceId: row.id,
    createdAt: row.createdAt,
    // fuseScores 内部按小写 'active' 过滤，这里显式归一化
    status: 'active',
  }))

  const result = fuseScores(manual, rows, {
    tauDays: options.tauDays ?? FUSION_DECAY_TAU_DAYS,
    overrides: options.overrides,
  })

  return db.assessmentFusion.create({
    data: {
      learnerId,
      assessmentId: assessment?.id ?? null,
      dimensionScores: result as unknown as Prisma.InputJsonValue,
      overallScore: result.overallScore,
      legacyOverallScore: result.legacyOverallScore,
      algorithmVersion: result.algorithmVersion,
      configHash: result.configHash,
      trigger,
      previousFusionId: previousFusionId ?? null,
      sourceEvidenceIds: sourceEvidenceIds ?? [],
      evidenceCount: result.evidenceCount,
      insufficientCount: result.insufficientCount,
      conflictCount: result.conflictCount,
    },
  })
}

export async function listFusions(db: Db, learnerId: string, page: PageParams) {
  const where = { learnerId }
  const [total, items] = await Promise.all([
    db.assessmentFusion.count({ where }),
    db.assessmentFusion.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
  ])
  return { items, total }
}

/** 写 FusionOverride，并以该融合的全部 override 重算一条新融合 */
export async function applyOverride(
  db: Db,
  input: FusionOverrideInput,
  actorId: string,
  tauDays: number,
) {
  const fusion = await db.assessmentFusion.findUnique({
    where: { id: input.fusionId },
  })
  if (!fusion) throw notFound('未找到对应的融合记录')

  const override = await db.fusionOverride.upsert({
    where: {
      fusionId_dimensionKey: {
        fusionId: input.fusionId,
        dimensionKey: input.dimensionKey,
      },
    },
    create: {
      fusionId: input.fusionId,
      dimensionKey: input.dimensionKey,
      score: input.score,
      reason: input.reason,
      createdById: actorId,
    },
    update: { score: input.score, reason: input.reason, createdById: actorId },
  })

  const all = await db.fusionOverride.findMany({
    where: { fusionId: input.fusionId },
  })
  const overrides: Partial<Record<FusionDimensionKey, number>> = {}
  for (const item of all) {
    overrides[item.dimensionKey as FusionDimensionKey] = item.score
  }

  const recomputed = await computeFusion(
    db,
    fusion.learnerId,
    'MANUAL_OVERRIDE',
    input.fusionId,
    fusion.sourceEvidenceIds,
    fusion.assessmentId ?? undefined,
    { overrides, tauDays },
  )
  return { override, fusion: recomputed }
}

/* --------------------------- 交互证据 / 反馈 --------------------------- */

export async function createInteractionEvidence(
  db: Db,
  input: InteractionEvidenceCreateInput,
) {
  const idempotencyKey = input.idempotencyKey ?? `auto:${randomUUID()}`
  const existing = await db.interactionEvidence.findUnique({
    where: { idempotencyKey },
  })
  if (existing) return { evidence: existing, created: false }

  const data = {
    learnerId: input.learnerId,
    sessionId: input.sessionId ?? null,
    scriptId: input.scriptId ?? null,
    taskId: input.taskId ?? null,
    stepId: input.stepId ?? null,
    eventType: input.eventType.toUpperCase(),
    metrics: input.metrics as unknown as Prisma.InputJsonValue,
    observationScores:
      input.observationScores as unknown as Prisma.InputJsonValue,
    source: 'device',
    idempotencyKey,
    status: 'ACTIVE',
  }
  try {
    const evidence = await db.interactionEvidence.create({ data })
    return { evidence, created: true }
  } catch (error) {
    // 并发同 idempotencyKey：唯一约束冲突时幂等返回既有行，而非 409
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const evidence = await db.interactionEvidence.findUniqueOrThrow({
        where: { idempotencyKey },
      })
      return { evidence, created: false }
    }
    throw error
  }
}

export async function listProfileFeedbacks(db: Db, learnerId: string, page: PageParams) {
  const where = { learnerId }
  const [total, items] = await Promise.all([
    db.profileFeedback.count({ where }),
    db.profileFeedback.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
  ])
  return { items, total }
}
