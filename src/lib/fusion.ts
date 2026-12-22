import { isRecordedScore } from '../../server/src/config/profileBasis'
import { FUSION_ALGORITHM_VERSION, FUSION_DIMENSIONS } from './constants'
import type { AbilityProfile, FusionDimensionScore } from '@/types'

export { fnv1a, fuseScores, fusionConfigHash, round1 } from '../../server/src/services/fusion'
export type {
  FuseOptions as FusionOptions, FuseResult as FusionResult, FusionInputRow,
} from '../../server/src/services/fusion'

/** 将 12 维融合快照转成雷达图数据 */
export function fusionRadarData(input: { dimensions: FusionDimensionScore[]; algorithmVersion: string }) {
  const byKey = new Map(
    input.algorithmVersion === FUSION_ALGORITHM_VERSION
      ? input.dimensions.map((item) => [item.key, item])
      : [],
  )
  return FUSION_DIMENSIONS.map((dimension) => {
    const item = byKey.get(dimension.key)
    return {
      label: dimension.shortName,
      shortName: dimension.shortName,
      value: item && !item.insufficient && isRecordedScore(item.score) ? item.score : null,
      confidence: item?.confidence,
    }
  })
}

export function currentProfileFusion(profile?: AbilityProfile) {
  const snapshot = profile?.fusionSnapshot
  return snapshot?.algorithmVersion === FUSION_ALGORITHM_VERSION ? snapshot : undefined
}
