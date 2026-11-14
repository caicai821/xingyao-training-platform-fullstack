import type { EvidenceSource, FusionDimensionKey } from '../config/fusionConfig.js'
import {
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_ALGORITHM_VERSION,
  FUSION_DECAY_TAU_DAYS,
  FUSION_DIMENSION_KEYS,
  LEGACY_DIMENSION_KEYS,
} from '../config/fusionConfig.js'

/**
 * 确定性、可解释的多源证据融合评分（后端实现）。
 * 与 src/lib/fusion.ts 逐行镜像；修改时必须同步，并由 golden fixture 对拍。
 */

export interface FusionInputRow {
  source: EvidenceSource
  score: number
  confidence: number
  weight?: number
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
  score: number
  baseScore: number
  confidence: number
  coverage: number
  insufficient: boolean
  conflict: boolean
  override?: number
  evidenceRefs: string[]
}

export interface FuseResult {
  dimensions: FusionDimensionScore[]
  overallScore: number
  legacyOverallScore: number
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

function effectiveWeight(weight: number, confidence: number): number {
  return weight * (0.35 + 0.65 * clamp(confidence, 0, 1))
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
    (row) => row.source !== 'manual' && (row.status ?? 'active') === 'active',
  )

  const dimensions: FusionDimensionScore[] = FUSION_DIMENSION_KEYS.map((key) => {
    const weights = DIMENSION_SOURCE_WEIGHTS[key] ?? {}
    const possible = Object.keys(weights).filter(
      (source) => (weights[source as EvidenceSource] ?? 0) > 0,
    )
    const present = new Set<EvidenceSource>()
    const contributions: Array<{ w: number; score: number; confidence: number; id?: string }> = []

    const manualScore = manual[key]
    if (manualScore && manualScore >= 1 && (weights.manual ?? 0) > 0) {
      present.add('manual')
      contributions.push({ w: weights.manual!, score: manualScore, confidence: 0.85 })
    }

    for (const row of activeRows) {
      const dimensionKey = row.dimensionKey ?? key
      if (dimensionKey !== key) continue
      const baseWeight = row.weight ?? weights[row.source] ?? 0
      if (baseWeight <= 0) continue
      present.add(row.source)
      contributions.push({
        w: baseWeight * decayFactor(row.createdAt, now, tauDays),
        score: row.score,
        confidence: row.confidence,
        id: row.evidenceId,
      })
    }

    const coverage = possible.length ? present.size / possible.length : 0
    const wSum = contributions.reduce(
      (sum, item) => sum + effectiveWeight(item.w, item.confidence),
      0,
    )
    const fallback = manualScore && manualScore >= 1 ? manualScore : 3
    let score = fallback
    let confidence = 0
    let insufficient = false
    let conflict = false

    if (wSum > 0) {
      score =
        contributions.reduce(
          (sum, item) => sum + item.score * effectiveWeight(item.w, item.confidence),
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
      if (conflict && manualScore && manualScore >= 1) {
        score = 0.6 * score + 0.4 * manualScore
      }
    } else {
      insufficient = true
    }

    const baseScore = round1(score)
    const override = options.overrides?.[key]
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

  const overallScore = round1(
    dimensions.reduce((sum, item) => sum + item.score, 0) / dimensions.length,
  )
  const legacy = dimensions.filter((item) => LEGACY_DIMENSION_KEYS.includes(item.key))
  const legacyOverallScore = round1(
    legacy.reduce((sum, item) => sum + item.score, 0) / legacy.length,
  )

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
  return [...result.dimensions]
    .sort((a, b) => a.score - b.score || b.confidence - a.confidence)
    .slice(0, count)
    .map((item) => item.key)
}

export function strengthDimensions(result: FuseResult, count = 2): FusionDimensionKey[] {
  return [...result.dimensions]
    .sort((a, b) => b.score - a.score || b.confidence - a.confidence)
    .slice(0, count)
    .map((item) => item.key)
}
