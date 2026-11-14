import type { FusionDimensionKey } from '../config/fusionConfig.js'
import type { AnalyzerKind } from './types.js'

/** 每类 Analyzer 产出的融合维度（全部来自 12 维词表） */
export const ANALYZER_DIMENSIONS: Record<AnalyzerKind, FusionDimensionKey[]> = {
  handwriting: [
    'motorCoordination',
    'cognition',
    'attention',
    'executiveFunction',
    'learning',
  ],
  speech: [
    'communication',
    'social',
    'emotion',
    'cognition',
    'learning',
    'peerPlay',
  ],
  motion: [
    'motorCoordination',
    'sensoryPerception',
    'attention',
    'executiveFunction',
    'social',
    'peerPlay',
  ],
  interaction: [
    'attention',
    'executiveFunction',
    'peerPlay',
    'social',
    'adaptation',
    'emotion',
  ],
}

export function analyzerDimensionsOf(kind: AnalyzerKind): FusionDimensionKey[] {
  return ANALYZER_DIMENSIONS[kind]
}
