import {
  interactionProfileDimension,
  PROFILE_BASIS_VERSION,
  profileObservationText,
  type ProfileBasisKey,
} from './profileBasis.js'

interface Observation {
  key: string
  score: number
  confidence: number
  indicators?: Record<string, unknown>
  evidenceText?: string
}

/** 日志里的完成率、停留时长和提示次数单独留档，维度评分来自具体观察。 */
export function deriveInteractionProfileEvidence(observations: readonly Observation[]) {
  const groups = new Map<ProfileBasisKey, Array<{
    score: number; confidence: number; code: unknown; fact: string
  }>>()
  for (const observation of observations) {
    const code = observation.indicators?.observationCode
    const dimension = interactionProfileDimension(observation.key, code)
    const fact = observation.evidenceText?.trim()
    if (!dimension || !fact || observation.confidence <= 0) continue
    const rows = groups.get(dimension) ?? []
    rows.push({ score: observation.score, confidence: observation.confidence, code, fact })
    groups.set(dimension, rows)
  }

  return [...groups.entries()].map(([dimensionKey, rows]) => ({
    dimensionKey,
    score: rows.reduce((sum, row) => sum + row.score, 0) / rows.length,
    confidence: rows.reduce((sum, row) => sum + Math.min(row.confidence, 0.8), 0) / rows.length,
    features: {
      profileBasisVersion: PROFILE_BASIS_VERSION,
      observationCodes: [...new Set(rows.map((row) => row.code))],
    },
    summary: profileObservationText(
      dimensionKey, rows.map((row) => row.fact).join(' ').slice(0, 800),
    ),
  }))
}
