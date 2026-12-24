import { isRecordedScore } from '../config/profileBasis.js'
import type { EvidenceSource, FusionDimensionKey } from '../config/fusionConfig.js'
import {
  DIMENSION_SOURCE_WEIGHTS,
  effectiveSourceWeight,
  jointSourceContribution,
  FUSION_ALGORITHM_VERSION,
  FUSION_DECAY_TAU_DAYS,
  FUSION_DIMENSION_KEYS,
  LEGACY_DIMENSION_KEYS,
} from '../config/fusionConfig.js'

/**
 * 前后端共用的确定性多源证据融合。
 */

const legacyKeys = new Set<FusionDimensionKey>(LEGACY_DIMENSION_KEYS)

export interface FusionInputRow {
  source: EvidenceSource
  score: number
  confidence: number
  features?: unknown
  evidenceId?: string
  createdAt?: Date | string
  status?: string
  dimensionKey?: FusionDimensionKey
}

export interface FuseOptions {
  now?: Date
  tauDays?: number
  overrides?: Partial<Record<FusionDimensionKey, number>>
  algorithmVersion?: string
}

export interface FusionDimensionScore {
  key: FusionDimensionKey
  score: number | null
  baseScore: number | null
  confidence: number
  coverage: number
  insufficient: boolean
  conflict: boolean
  override?: number
  evidenceRefs: string[]
}

export interface FuseResult {
  dimensions: FusionDimensionScore[]
  overallScore: number | null
  legacyOverallScore: number | null
  algorithmVersion: string
  configHash: string
  evidenceCount: number
  insufficientCount: number
  conflictCount: number
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** FNV-1a 32bit，前后端一致的可审计配置指纹 */
export function fnv1a(input: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function fusionConfigHash(tauDays: number): string {
  return fnv1a(
    `${FUSION_ALGORITHM_VERSION}|${tauDays}|${JSON.stringify(DIMENSION_SOURCE_WEIGHTS)}`,
  )
}

function decayFactor(createdAt: Date | string | undefined, now: number, tauDays: number): number {
  if (!createdAt) return 1
  const timestamp = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime()
  if (!Number.isFinite(timestamp)) return 1
  const days = Math.max(0, (now - timestamp) / 86_400_000)
  return Math.max(0.3, Math.exp(-days / Math.max(1, tauDays)))
}

export function fuseScores(
  manual: Partial<Record<FusionDimensionKey, number>>,
  rows: FusionInputRow[],
  options: FuseOptions = {},
): FuseResult {
  const algorithmVersion = options.algorithmVersion ?? FUSION_ALGORITHM_VERSION
  const tauDays = options.tauDays ?? FUSION_DECAY_TAU_DAYS
  const now = options.now ? options.now.getTime() : Date.now()
  const activeRows = rows.filter(
    (row) => row.dimensionKey !== undefined && row.source !== 'manual' &&
      isRecordedScore(row.score) && row.confidence > 0 && row.confidence <= 1 &&
      (row.status ?? 'active') === 'active',
  )

  const dimensions: FusionDimensionScore[] = FUSION_DIMENSION_KEYS.map((key) => {
    const weights = DIMENSION_SOURCE_WEIGHTS[key] ?? {}
    const possible = Object.keys(weights).filter(
      (source) => (weights[source as EvidenceSource] ?? 0) > 0,
    )
    const present = new Set<EvidenceSource>()
    const contributions: Array<{ w: number; score: number; confidence: number; id?: string }> = []

    const manualScore = manual[key]
    if (isRecordedScore(manualScore) && (weights.manual ?? 0) > 0) {
      present.add('manual')
      contributions.push({ w: weights.manual!, score: manualScore, confidence: 0.85 })
    }

    for (const row of activeRows) {
      if (row.dimensionKey !== key) continue
      const source = row.source === 'multimodal'
        ? jointSourceContribution(key, row.features)
        : { score: row.score, confidence: row.confidence, weight: weights[row.source] ?? 0 }
      if (!source?.weight) continue
      present.add(row.source)
      contributions.push({
        w: source.weight * decayFactor(row.createdAt, now, tauDays),
        score: source.score,
        confidence: source.confidence,
        id: row.evidenceId,
      })
    }

    const coverage = possible.length ? present.size / possible.length : 0
    const wSum = contributions.reduce(
      (sum, item) => sum + effectiveSourceWeight(item.w, item.confidence),
      0,
    )
    let score: number | null = null
    let confidence = 0
    const insufficient = wSum <= 0
    let conflict = false

    if (wSum > 0) {
      score =
        contributions.reduce(
          (sum, item) => sum + item.score * effectiveSourceWeight(item.w, item.confidence),
          0,
        ) / wSum
      const highConfidence = contributions.filter((item) => item.confidence >= 0.6)
      if (highConfidence.length >= 2) {
        const values = highConfidence.map((item) => item.score)
        conflict = Math.max(...values) - Math.min(...values) >= 3
      }
      const avgConfidence =
        contributions.reduce((sum, item) => sum + item.confidence, 0) / contributions.length
      confidence = clamp(
        0.2 + 0.4 * coverage + 0.25 * avgConfidence +
          0.15 * (Math.min(contributions.length, 3) / 3) -
          (conflict ? 0.25 : 0) - (wSum < 0.5 ? 0.15 : 0),
        0,
        1,
      )
      if (conflict && isRecordedScore(manualScore)) {
        score = 0.6 * score + 0.4 * manualScore
      }
    }

    const baseScore = score === null ? null : round1(score)
    const requestedOverride = options.overrides?.[key]
    const override = baseScore !== null && isRecordedScore(requestedOverride) ? requestedOverride : undefined
    const evidenceRefs = contributions
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id))

    return {
      key,
      score: override !== undefined ? round1(override) : baseScore,
      baseScore,
      confidence: round1(confidence),
      coverage: round1(coverage),
      insufficient,
      conflict,
      override,
      evidenceRefs,
    }
  })

  const observed = dimensions.filter((item): item is FusionDimensionScore & { score: number } => item.score !== null)
  const legacy = observed.filter((item) => legacyKeys.has(item.key))
  const overallScore = observed.length
    ? round1(observed.reduce((sum, item) => sum + item.score, 0) / observed.length)
    : null
  const legacyOverallScore = legacy.length
    ? round1(legacy.reduce((sum, item) => sum + item.score, 0) / legacy.length)
    : null

  return {
    dimensions,
    overallScore,
    legacyOverallScore,
    algorithmVersion,
    configHash: fusionConfigHash(tauDays),
    evidenceCount: activeRows.length,
    insufficientCount: dimensions.filter((item) => item.insufficient).length,
    conflictCount: dimensions.filter((item) => item.conflict).length,
  }
}

/** 从 ability_assessments.scores 中抽取 legacy 8 维人工分 */
export function manualScoresFromAssessment(scores: unknown): Partial<Record<FusionDimensionKey, number>> {
  const result: Partial<Record<FusionDimensionKey, number>> = {}
  if (!scores || typeof scores !== 'object') return result
  const record = scores as Record<string, unknown>
  for (const key of LEGACY_DIMENSION_KEYS) {
    const entry = record[key]
    if (entry && typeof entry === 'object' && typeof (entry as { score?: unknown }).score === 'number') {
      const value = (entry as { score: number }).score
      if (value >= 1 && value <= 5) result[key] = value
    }
  }
  return result
}

/** 低分维度（升序）/ 优势维度（降序），同分按置信度排序 */
export function focusDimensions(result: FuseResult, count = 3): FusionDimensionKey[] {
  return result.dimensions.filter(hasFusionScore)
    .sort((a, b) => a.score - b.score || b.confidence - a.confidence)
    .slice(0, count)
    .map((item) => item.key)
}

export function strengthDimensions(result: FuseResult, count = 2): FusionDimensionKey[] {
  return result.dimensions.filter(hasFusionScore)
    .sort((a, b) => b.score - a.score || b.confidence - a.confidence)
    .slice(0, count)
    .map((item) => item.key)
}

export function hasFusionScore(item: FusionDimensionScore): item is FusionDimensionScore & { score: number } {
  return !item.insufficient && isRecordedScore(item.score)
}

/** 旧快照按原样留档，当前评分只读取具备本版来源校验的快照。 */
export function readCurrentFusion(value: unknown): FuseResult | null {
  if (!value || typeof value !== 'object') return null
  const result = value as Partial<FuseResult>
  return result.algorithmVersion === FUSION_ALGORITHM_VERSION && Array.isArray(result.dimensions)
    ? result as FuseResult
    : null
}
