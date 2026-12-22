import { DIMENSION_SOURCE_WEIGHTS, FUSION_DIMENSION_KEYS, type FusionDimensionKey } from '../config/fusionConfig.js'
import type { AnalyzerKind } from './types.js'

export const ANALYZER_DIMENSIONS: Record<AnalyzerKind, FusionDimensionKey[]> = {
  handwriting: FUSION_DIMENSION_KEYS.filter((key) => DIMENSION_SOURCE_WEIGHTS[key].handwriting),
  speech: FUSION_DIMENSION_KEYS.filter((key) => DIMENSION_SOURCE_WEIGHTS[key].speech),
  motion: FUSION_DIMENSION_KEYS.filter((key) => DIMENSION_SOURCE_WEIGHTS[key].motion),
  interaction: FUSION_DIMENSION_KEYS.filter((key) => DIMENSION_SOURCE_WEIGHTS[key].interaction),
  multimodal: FUSION_DIMENSION_KEYS,
}

export function analyzerDimensionsOf(kind: AnalyzerKind): FusionDimensionKey[] {
  return ANALYZER_DIMENSIONS[kind]
}
