import { isCurrentProfileEvidence, SAMPLE_SCORING_VERSION, type HandwritingContext } from '../config/profileBasis.js'
import { randomUUID } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import type { AppConfig } from '../config/env.js'
import {
  FUSION_DECAY_TAU_DAYS,
  type EvidenceSource,
  type FusionDimensionKey,
} from '../config/fusionConfig.js'
import type { Providers } from '../providers/index.js'
import type { AnalyzerKind, MultimodalAssetKind } from '../providers/index.js'
import { handwritingContextSchema } from '../schemas/index.js'
import type {
  EvidenceCreateInput,
  FusionOverrideInput,
  InteractionEvidenceCreateInput,
  MultimodalSampleCreateInput,
} from '../schemas/index.js'
import {
  fuseScores,
  hasFusionScore,
  readCurrentFusion,
  manualScoresFromAssessment,
  type FusionInputRow,
} from './fusion.js'
import {
  badRequest,
  conflict,
  guardianConsentRequired,
  notFound,
  forbidden,
} from '../utils/errors.js'
import { readPage, type PageParams } from '../utils/pagination.js'
import { createSignedContentUrl, resolveUploadPath } from './uploads.js'
import { requireLearner, type Db } from './activities.js'

export interface EvidenceQuery {
  learnerId?: string
  source?: string
  status?: string
}

export interface SampleAssetPayload {
  fileId: string
  kind: MultimodalAssetKind
  fileName?: string
  mimeType?: string
  size?: number
}

export interface CreateSampleInput {
  learnerId: string
  kind: string
  fileId?: string
  assets?: SampleAssetPayload[]
  guardianConsent?: boolean
  assessmentId?: string
  handwritingContext?: HandwritingContext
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
  multimodal_sample: 'multimodal',
}

const MIME_PREFIX_BY_KIND: Record<MultimodalAssetKind, string> = {
  handwriting_image: 'image/',
  speech_audio: 'audio/',
  motion_video: 'video/',
}

const ASSET_KIND_LABELS: Record<MultimodalAssetKind, string> = {
  handwriting_image: '手写图片',
  speech_audio: '语音片段',
  motion_video: '动作视频',
}

const MODALITY_LABELS: Record<string, string> = {
  handwriting: '手写',
  speech: '语音',
  motion: '动作',
}

function sampleSummaryOf(result: {
  dimensions: unknown[]
  meta?: Record<string, unknown>
}): string {
  const observation = result.meta?.sampleObservation
  if (typeof observation === 'string' && observation.trim()) return observation.trim()
  const modalities = Array.isArray(result.meta?.modalities)
    ? result.meta.modalities.filter((item): item is string => typeof item === 'string')
    : []
  const labels = modalities
    .map((item) => MODALITY_LABELS[item] ?? item)
    .join('、')
  return labels
    ? `${labels}样本共评了 ${result.dimensions.length} 个维度。`
    : `这次样本评了 ${result.dimensions.length} 个维度。`
}

function kindToAnalyzer(kind: string): AnalyzerKind {
  const analyzer = KIND_TO_ANALYZER[kind]
  if (!analyzer) throw badRequest(`不支持的样本类型：${kind}`)
  return analyzer
}

/* ----------------------------- 观察样本 ----------------------------- */

export async function listSamples(db: Db, learnerId: string | undefined, page: PageParams) {
  const where = learnerId ? { learnerId } : undefined
  return readPage(
    page,
    (range) => db.observationSample.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => db.observationSample.count({ where }),
  )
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
  await requireLearner(db, input.learnerId)
  return db.observationSample.create({
    data: {
      learnerId: input.learnerId,
      assessmentId: input.assessmentId ?? null,
      fileId: input.fileId ?? input.assets?.[0]?.fileId ?? null,
      ...(input.assets
        ? { assets: input.assets as unknown as Prisma.InputJsonValue }
        : {}),
      kind: input.kind,
      ...(input.handwritingContext ? { rawFeatures: { handwritingContext: { ...input.handwritingContext } } } : {}),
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

function parseSampleAssets(raw: unknown): SampleAssetPayload[] {
  if (!Array.isArray(raw)) return []
  const result: SampleAssetPayload[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const fileId = typeof record.fileId === 'string' ? record.fileId : ''
    const kind = record.kind
    if (
      !fileId ||
      (kind !== 'handwriting_image' &&
        kind !== 'speech_audio' &&
        kind !== 'motion_video')
    ) {
      continue
    }
    result.push({
      fileId,
      kind,
      fileName: typeof record.fileName === 'string' ? record.fileName : undefined,
      mimeType: typeof record.mimeType === 'string' ? record.mimeType : undefined,
      size: typeof record.size === 'number' ? record.size : undefined,
    })
  }
  return result
}

/** 创建 2–3 个模态资产的联合样本：校验文件归属、保留期、授权与类型匹配。 */
export async function createMultimodalSample(
  db: Db,
  config: AppConfig,
  actorId: string,
  input: MultimodalSampleCreateInput,
) {
  const learner = await db.learner.findUnique({ where: { id: input.learnerId } })
  if (!learner) throw notFound('未找到对应的学员')
  if (config.guardianConsentRequired && !input.guardianConsent) {
    throw guardianConsentRequired()
  }

  const files = await db.uploadFile.findMany({
    where: { id: { in: input.assets.map((asset) => asset.fileId) } },
  })
  const fileById = new Map(files.map((file) => [file.id, file]))
  const now = Date.now()
  const assets: SampleAssetPayload[] = input.assets.map((asset) => {
    const file = fileById.get(asset.fileId)
    if (!file) throw badRequest('样本文件不存在，请重新上传')
    if (file.purpose !== 'EVIDENCE') {
      throw badRequest('样本文件必须通过证据上传通道提交')
    }
    if (file.uploadedById !== actorId) {
      throw forbidden('只能提交当前账号上传的样本文件')
    }
    if (file.purgedAt) throw badRequest('样本文件已被清理，请重新上传')
    if (file.retentionUntil && file.retentionUntil.getTime() <= now) {
      throw badRequest('样本文件已超过保留期，请重新上传')
    }
    if (config.guardianConsentRequired && !file.guardianConsent) {
      throw badRequest('样本文件缺少监护人授权，请重新上传')
    }
    const prefix = MIME_PREFIX_BY_KIND[asset.kind]
    if (!file.mimeType.toLowerCase().startsWith(prefix)) {
      throw badRequest(`${ASSET_KIND_LABELS[asset.kind]}请上传 ${prefix} 类型的文件`)
    }
    return {
      fileId: file.id,
      kind: asset.kind,
      fileName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
    }
  })

  return createSample(db, config, actorId, {
    learnerId: input.learnerId,
    kind: 'multimodal_sample',
    assets,
    guardianConsent: input.guardianConsent,
    assessmentId: input.assessmentId,
  })
}

/** 同一进程内防止同一样本被并发分析：避免重复调用识别服务与画像修订冲突。 */
const analyzingSampleIds = new Set<string>()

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
  if (analyzingSampleIds.has(sampleId)) {
    throw conflict('该样本正在分析中，请稍后再试')
  }
  analyzingSampleIds.add(sampleId)
  try {
    return await analyzeSampleInternal(prisma, providers, config, sampleId)
  } finally {
    analyzingSampleIds.delete(sampleId)
  }
}

async function analyzeSampleInternal(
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
  const assets =
    sample.kind === 'multimodal_sample' ? parseSampleAssets(sample.assets) : []
  if (sample.kind === 'multimodal_sample' && assets.length < 2) {
    throw badRequest('多模态样本缺少资产记录，请重新采集')
  }
  const primaryFileId = sample.fileId ?? assets[0]?.fileId
  const file = primaryFileId
    ? await prisma.uploadFile.findUnique({ where: { id: primaryFileId } })
    : null
  const assetFiles = assets.length
    ? await prisma.uploadFile.findMany({
        where: { id: { in: assets.map((asset) => asset.fileId) } },
      })
    : []
  const assetFileById = new Map(assetFiles.map((item) => [item.id, item]))
  const analyzerAssets = assets.flatMap((asset) => {
    const assetFile = assetFileById.get(asset.fileId)
    if (!assetFile) return []
    return [
      {
        kind: asset.kind,
        mimeType: assetFile.mimeType,
        storageKey: assetFile.storageKey,
        filePath: resolveUploadPath(config, assetFile.storageKey),
        contentUrl: createSignedContentUrl(config, assetFile.id),
      },
    ]
  })
  if (sample.kind === 'multimodal_sample' && analyzerAssets.length < 2) {
    throw badRequest('多模态样本的原始文件已缺失或过期，请重新采集')
  }
  const learner = await prisma.learner.findUnique({
    where: { id: sample.learnerId },
    select: { ageGroup: true },
  })
  const previousFeatures = sample.rawFeatures as { handwritingContext?: unknown } | null
  const parsedContext = handwritingContextSchema.safeParse(previousFeatures?.handwritingContext)
  const handwritingContext = kind === 'handwriting' && parsedContext.success ? parsedContext.data : undefined
  let result = await analyzer.analyze({
    jobId: `${jobId}:${randomUUID()}`,
    kind,
    sampleId: sample.id,
    learnerId: sample.learnerId,
    ageGroup: learner?.ageGroup,
    ...(handwritingContext ? { handwritingContext } : {}),
    mimeType: file?.mimeType,
    storageKey: file?.storageKey,
    filePath: file ? resolveUploadPath(config, file.storageKey) : undefined,
    contentUrl: file ? createSignedContentUrl(config, file.id) : undefined,
    ...(analyzerAssets.length ? { assets: analyzerAssets } : {}),
  })

  if (result.status === 'succeeded') {
    result.dimensions = result.isDemo ? [] : result.dimensions.filter((dimension) =>
      dimension.indicators.sampleScoringVersion === SAMPLE_SCORING_VERSION &&
      isCurrentProfileEvidence({
        source: kind,
        score: dimension.score,
        confidence: dimension.confidence,
        generatedBy: 'api',
        features: dimension.indicators,
        sampleId: sample.id,
        summary: dimension.evidenceText,
      }),
    )
    if (!result.dimensions.length) {
      result = {
        ...result,
        status: 'failed',
        error: { code: 'SAMPLE_UNSCORABLE', message: '外接分析未生成有依据的维度评分，请检查样本或重新分析。' },
      }
    }
  }

  return prisma.$transaction(async (tx) => {
    const evidenceIds: string[] = []
    if (result.status === 'succeeded') {
      for (const dimension of result.dimensions) {
        const evidence = await createEvidence(tx, {
          learnerId: sample.learnerId,
          source: kind,
          dimensionKey: dimension.key,
          score: dimension.score,
          confidence: dimension.confidence,
          summary: dimension.evidenceText,
          sampleId: sample.id,
          features: {
            ...dimension.indicators,
            analysisRunId: result.jobId,
            analyzerId: result.analyzerId,
          },
          jobId,
        }, 'api')
        evidenceIds.push(evidence.id)
      }
      // 重新分析后，本次未再产出的旧维度证据置为已替代，避免旧分数继续参与融合
      await tx.abilityEvidence.updateMany({
        where: {
          sampleId: sample.id,
          status: 'ACTIVE',
          id: { notIn: evidenceIds },
        },
        data: { status: 'SUPERSEDED' },
      })
    }

    const storedFeatures = sample.rawFeatures as { dimensions?: unknown; meta?: unknown } | null
    const updated = await tx.observationSample.update({
      where: { id: sampleId },
      data: {
        status: result.status === 'succeeded' ? 'SUCCEEDED' : 'FAILED',
        analyzerMode: analyzer.mode,
        analyzerId: result.analyzerId,
        analyzerVersion: result.analyzerVersion,
        rawFeatures: {
          // 重试失败时继续保留上一次成功评分，便于追溯仍在使用的证据
          dimensions: result.status === 'succeeded' ? result.dimensions : (storedFeatures?.dimensions ?? []),
          warnings: result.warnings,
          ...(handwritingContext ? { handwritingContext } : {}),
          ...((result.meta ?? storedFeatures?.meta) ? { meta: result.meta ?? storedFeatures?.meta } : {}),
        } as unknown as Prisma.InputJsonValue,
        warnings: result.warnings,
        summary:
          result.status === 'succeeded'
            ? sampleSummaryOf(result)
            : (result.error?.message ?? '分析失败'),
        isDemo: result.isDemo,
      },
    })
    return { sample: updated, kind, result, evidenceIds, evidenceChanged: evidenceIds.length > 0 }
  })
}

/* ----------------------------- 能力证据 ----------------------------- */

export async function listEvidences(db: Db, query: EvidenceQuery, page: PageParams) {
  const where: Prisma.AbilityEvidenceWhereInput = {}
  if (query.learnerId) where.learnerId = query.learnerId
  if (query.source) where.source = query.source
  if (query.status) where.status = query.status.toUpperCase()
  return readPage(
    page,
    (range) => db.abilityEvidence.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => db.abilityEvidence.count({ where }),
  )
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
        // 同一 jobId 再次分析（如换 Provider 重跑）时应刷新结果，而不是沿用首次证据
        update: {
          sampleId: data.sampleId,
          score: data.score,
          confidence: data.confidence,
          features: data.features,
          summary: data.summary,
          generatedBy,
          status: 'ACTIVE',
        },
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
      ? await db.abilityAssessment.findUnique({ where: { id: assessmentId, learnerId, isDemo: false } })
      : await db.abilityAssessment.findFirst({
          where: { learnerId, isDemo: false },
          orderBy: { createdAt: 'desc' },
        })
    : null
  const manual = manualScoresFromAssessment(assessment?.scores)

  const evidences = await db.abilityEvidence.findMany({
    where: { learnerId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
  })
  const rows: FusionInputRow[] = evidences
    .filter(isCurrentProfileEvidence)
    .map((row) => ({
    source: row.source as EvidenceSource,
    dimensionKey: row.dimensionKey as FusionDimensionKey,
    score: row.score,
    confidence: row.confidence,
    features: row.features,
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
      sourceEvidenceIds: sourceEvidenceIds ?? [...new Set(result.dimensions.flatMap((item) => item.evidenceRefs))],
      evidenceCount: result.evidenceCount,
      insufficientCount: result.insufficientCount,
      conflictCount: result.conflictCount,
    },
  })
}

export async function listFusions(db: Db, learnerId: string, page: PageParams) {
  const where = { learnerId }
  return readPage(
    page,
    (range) => db.assessmentFusion.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => db.assessmentFusion.count({ where }),
  )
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

  const current = readCurrentFusion(fusion.dimensionScores)
  const original = current?.dimensions.find((item) => item.key === input.dimensionKey)
  if (!original || !hasFusionScore(original) || !input.reason.trim()) {
    throw badRequest('校正评分须有原始评分依据，并填写校正原因')
  }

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
    { includeManual: fusion.assessmentId !== null, overrides, tauDays },
  )
  return { override, fusion: recomputed }
}

/* --------------------------- 交互证据 / 反馈 --------------------------- */

export async function createInteractionEvidence(
  db: Db,
  input: InteractionEvidenceCreateInput,
  actorId: string,
) {
  if (input.expectedUserId && input.expectedUserId !== actorId) throw forbidden('登录账号已变更，请切回原账号同步')
  const replay = (evidence: Prisma.InteractionEvidenceGetPayload<object>) => {
    const owner = (evidence.metrics as Prisma.JsonObject)?.recordedBy
    if (evidence.learnerId !== input.learnerId || (owner && owner !== actorId)) {
      throw conflict('会话编号已被使用，请核对训练记录')
    }
    return { evidence, created: false }
  }
  const idempotencyKey = input.idempotencyKey ?? `auto:${randomUUID()}`
  const existing = await db.interactionEvidence.findUnique({
    where: { idempotencyKey },
  })
  if (existing) return replay(existing)
  await requireLearner(db, input.learnerId)

  const data = {
    learnerId: input.learnerId,
    sessionId: input.sessionId ?? null,
    scriptId: input.scriptId ?? null,
    taskId: input.taskId ?? null,
    stepId: input.stepId ?? null,
    eventType: input.eventType.toUpperCase(),
    // 原始观察与记录人一起落库，画像计算只读取 observationScores。
    metrics: (input.metrics.steps ? { ...input.metrics, recordedBy: actorId } : input.metrics) as Prisma.InputJsonValue,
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
      return replay(evidence)
    }
    throw error
  }
}

export async function listTrainingSessions(db: Db, actorId: string, page: PageParams) {
  const where = { metrics: { path: ['recordedBy'], equals: actorId }, status: 'ACTIVE' }
  return readPage(
    page,
    range => db.interactionEvidence.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => db.interactionEvidence.count({ where }),
  )
}

export async function listProfileFeedbacks(db: Db, learnerId: string, page: PageParams) {
  const where = { learnerId }
  return readPage(
    page,
    (range) => db.profileFeedback.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...range,
    }),
    () => db.profileFeedback.count({ where }),
  )
}
