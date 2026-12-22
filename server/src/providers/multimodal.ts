import type { AnalyzerMode } from '../config/env.js'
import {
  DIMENSION_SOURCE_WEIGHTS,
  jointSourceContribution,
  type MediaEvidenceSource,
  type FusionDimensionKey,
} from '../config/fusionConfig.js'
import { formatSampleEvidence, sampleEvidenceSections } from '../config/sampleEvidenceText.js'
import { ANALYZER_DIMENSIONS } from './analyzerDimensions.js'
import { PROFILE_BASIS_VERSION, SAMPLE_SCORING_VERSION } from '../config/profileBasis.js'
import type {
  AnalyzedDimension,
  AnalyzerProvider,
  AnalyzerRequest,
  AnalyzerResultPayload,
  Analyzers,
  MultimodalAssetKind,
} from './types.js'

type SubAnalyzers = Pick<Analyzers, 'handwriting' | 'speech' | 'motion'>

interface AssetMeta {
  assetKind: MultimodalAssetKind
  analyzer: 'handwriting' | 'speech' | 'motion'
  source: MediaEvidenceSource
  label: string
}

const ASSET_META: Record<MultimodalAssetKind, AssetMeta> = {
  handwriting_image: {
    assetKind: 'handwriting_image',
    analyzer: 'handwriting',
    source: 'handwriting',
    label: '手写',
  },
  speech_audio: {
    assetKind: 'speech_audio',
    analyzer: 'speech',
    source: 'speech',
    label: '语音',
  },
  motion_video: {
    assetKind: 'motion_video',
    analyzer: 'motion',
    source: 'motion',
    label: '动作',
  },
}

const ANALYZER_ORDER = ['handwriting', 'speech', 'motion'] as const

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function dedupe(items: string[]): string[] {
  return [...new Set(items.filter((item) => item.trim().length > 0))]
}

/** 保留各模型原始评分依据，说明联合分如何计算。 */
function composeJointEvidenceText(
  contributors: Array<{ label: string; dimension: AnalyzedDimension }>,
): string {
  const observations = contributors.map(({ label, dimension }) => ({
    label, score: dimension.score, ...sampleEvidenceSections(dimension.evidenceText),
  }))
  return formatSampleEvidence(
    observations.map(({ label, description }) => `${label}：${description}`).join('；'),
    observations.length === 1
      ? observations[0].reason || `这个维度采用${observations[0].label}样本的评分。`
      : `${observations.map(({ label, score, reason }) =>
          `${label} ${score}/5${reason ? `（${reason}）` : ''}`,
        ).join('；')}。联合分按来源权重与置信度合成。`,
  )
}

export interface ModalityDimensionSource {
  source: MediaEvidenceSource
  label: string
  dimensions: AnalyzedDimension[]
}

/**
 * 跨模态晚融合：同一维度由 2–3 个模态的识别结果加权合并。
 * 与 fusion.ts 使用同一有效权重式 w*(0.35+0.65c)，但不做时间衰减（融合层统一处理）。
 */
export function mergeMultimodalDimensions(
  modalities: ModalityDimensionSource[],
  expectedModalityCount: number,
): AnalyzedDimension[] {
  const ordered: FusionDimensionKey[] = []
  for (const analyzer of ANALYZER_ORDER) {
    if (!modalities.some((item) => item.source === analyzer)) continue
    for (const key of ANALYZER_DIMENSIONS[analyzer]) {
      if (!ordered.includes(key)) ordered.push(key)
    }
  }

  const merged: AnalyzedDimension[] = []
  for (const key of ordered) {
    const contributors = modalities
      .filter((item) => (DIMENSION_SOURCE_WEIGHTS[key]?.[item.source] ?? 0) > 0)
      .map((item) => {
        const dimension = item.dimensions.find((entry) => entry.key === key && entry.confidence > 0)
        return dimension ? { ...item, dimension } : null
      })
      .filter(
        (item): item is ModalityDimensionSource & { dimension: AnalyzedDimension } =>
          item !== null,
      )
    if (!contributors.length) continue

    const scores = contributors.map((item) => item.dimension.score)
    const agreement =
      contributors.length >= 2
        ? round2(1 - (Math.max(...scores) - Math.min(...scores)) / 4)
        : undefined
    const indicators: Record<string, number | boolean | string> = {
      joint: true,
      modalityCount: contributors.length,
      modalities: contributors.map((item) => item.source).join('+'),
      coverage: round2(contributors.length / Math.max(1, expectedModalityCount)),
    }
    if (contributors.every((item) => item.dimension.indicators.profileBasisVersion === PROFILE_BASIS_VERSION)) {
      indicators.profileBasisVersion = PROFILE_BASIS_VERSION
    }
    if (contributors.every((item) => item.dimension.indicators.sampleScoringVersion === SAMPLE_SCORING_VERSION)) {
      indicators.sampleScoringVersion = SAMPLE_SCORING_VERSION
    }
    for (const item of contributors) {
      indicators[`${item.source}Score`] = round1(item.dimension.score)
      indicators[`${item.source}Confidence`] = round2(item.dimension.confidence)
    }
    if (agreement !== undefined) indicators.agreement = agreement
    const contribution = jointSourceContribution(key, indicators)
    if (!contribution) continue

    merged.push({
      key,
      score: contribution.score,
      confidence: contribution.confidence,
      indicators,
      evidenceText: composeJointEvidenceText(contributors),
    })
  }
  return merged
}

interface ModalityRun {
  meta: AssetMeta
  result?: AnalyzerResultPayload
  error?: string
  latencyMs: number
}

function isSucceeded(
  run: ModalityRun,
): run is ModalityRun & { result: AnalyzerResultPayload } {
  return Boolean(run.result && run.result.status === 'succeeded')
}

/**
 * 多模态联合分析：并行复用三个单模态分析器，再按维度做跨模态晚融合。
 * 不新增外部服务配置：mock/http/llm 由各自 Provider 配置决定。
 */
export class MultimodalAnalyzer implements AnalyzerProvider {
  constructor(private readonly subs: SubAnalyzers) {}

  get mode(): AnalyzerMode {
    const modes = [
      this.subs.handwriting.mode,
      this.subs.speech.mode,
      this.subs.motion.mode,
    ]
    if (modes.every((mode) => mode === 'mock')) return 'mock'
    if (modes.includes('llm')) return 'llm'
    return 'http'
  }

  async analyze(req: AnalyzerRequest): Promise<AnalyzerResultPayload> {
    const startedAt = Date.now()
    const assets = req.assets ?? []
    if (!assets.length) {
      return this.failed(req, startedAt, '联合样本缺少可分析的媒体资产', [])
    }
    const invalidAssets = assets.filter((asset) => !ASSET_META[asset.kind])
    if (invalidAssets.length > 0) {
      const kinds = [...new Set(invalidAssets.map((asset) => String(asset.kind)))]
      return this.failed(req, startedAt, `不支持的资产类型：${kinds.join('、')}`, [])
    }

    const runs: ModalityRun[] = await Promise.all(
      assets.map(async (asset) => {
        const meta = ASSET_META[asset.kind]
        const started = Date.now()
        try {
          const result = await this.subs[meta.analyzer].analyze({
            ...req,
            kind: meta.analyzer,
            jobId: `${req.jobId}:${meta.analyzer}`,
            mimeType: asset.mimeType,
            storageKey: asset.storageKey,
            filePath: asset.filePath,
            contentUrl: asset.contentUrl,
            assets: undefined,
          })
          return { meta, result, latencyMs: Date.now() - started }
        } catch (error) {
          return {
            meta,
            error: error instanceof Error ? error.message : '识别失败',
            latencyMs: Date.now() - started,
          }
        }
      }),
    )

    const succeeded: Array<ModalityRun & { result: AnalyzerResultPayload }> = []
    const failures: string[] = []
    for (const run of runs) {
      if (isSucceeded(run)) {
        succeeded.push(run)
      } else {
        const reason = run.result?.error?.message ?? run.error ?? '识别失败'
        failures.push(`${run.meta.label}样本识别失败：${reason}`)
      }
    }

    if (!succeeded.length) {
      return this.failed(
        req,
        startedAt,
        failures.join('；') || '各模态识别均失败',
        failures,
      )
    }

    const dimensions = mergeMultimodalDimensions(
      succeeded.map((run) => ({
        source: run.meta.source,
        label: run.meta.label,
        dimensions: run.result.dimensions,
      })),
      runs.length,
    )
    const model = succeeded
      .map((run) => run.result.meta?.model)
      .find((value): value is string => typeof value === 'string')
    const transcript = succeeded
      .find((run) => run.meta.source === 'speech')?.result.meta?.transcript
    const sampleObservation = succeeded.flatMap(({ meta, result }) => {
      const text = result.meta?.sampleObservation
      return typeof text === 'string' && text.trim() ? [`${meta.label} · ${text.trim()}`] : []
    }).join('\n')
    if (model) {
      for (const dimension of dimensions) dimension.indicators.model = model
    }
    const warnings = dedupe([
      ...succeeded.flatMap((run) => run.result.warnings),
      ...failures,
      ...(succeeded.length === 1
        ? [`这次只有${succeeded[0].meta.label}样本能评分，联合结果采用该样本的评分。`]
        : []),
    ])

    return {
      jobId: req.jobId,
      analyzerId: `multimodal:${succeeded
        .map((run) => run.result.analyzerId)
        .join('+')}`.slice(0, 120),
      analyzerVersion: SAMPLE_SCORING_VERSION,
      status: 'succeeded',
      dimensions,
      warnings,
      meta: {
        jointVersion: 'multimodal-v1',
        modalities: succeeded.map((run) => run.meta.source),
        ...(sampleObservation ? { sampleObservation } : {}),
        ...(typeof transcript === 'string' ? { transcript } : {}),
        analyses: runs.map((run) => ({
          kind: run.meta.source,
          assetKind: run.meta.assetKind,
          status: run.result?.status ?? 'failed',
          mode: run.result?.mode ?? null,
          analyzerId: run.result?.analyzerId ?? null,
          latencyMs: run.latencyMs,
        })),
        latencyMs: Date.now() - startedAt,
      },
      isDemo: succeeded.every((run) => run.result.isDemo),
      mode: this.mode,
    }
  }

  private failed(
    req: AnalyzerRequest,
    startedAt: number,
    message: string,
    details: string[],
  ): AnalyzerResultPayload {
    return {
      jobId: req.jobId,
      analyzerId: 'multimodal-v1',
      analyzerVersion: SAMPLE_SCORING_VERSION,
      status: 'failed',
      dimensions: [],
      warnings: dedupe([
        ...details,
        '联合分析未产出结果，请检查样本文件或识别服务配置。',
      ]),
      error: {
        code: 'MULTIMODAL_ANALYZERS_FAILED',
        message: message.slice(0, 400),
      },
      meta: {
        jointVersion: 'multimodal-v1',
        latencyMs: Date.now() - startedAt,
      },
      isDemo: this.mode === 'mock',
      mode: this.mode,
    }
  }
}
