import { isRecordedScore, PROFILE_BASIS } from './profileBasis.js'

/**
 * 评分提示词、来源权重表与画像融合共用的观察规则。
 */

export type FusionDimensionKey =
  | 'communication'
  | 'social'
  | 'attention'
  | 'emotion'
  | 'adaptation'
  | 'dailyLiving'
  | 'cognition'
  | 'learning'
  | 'motorCoordination'
  | 'sensoryPerception'
  | 'executiveFunction'
  | 'peerPlay'

export type EvidenceSource =
  | 'manual'
  | 'questionnaire'
  | 'handwriting'
  | 'speech'
  | 'motion'
  | 'interaction'
  | 'multimodal'

export const LEGACY_DIMENSION_KEYS: FusionDimensionKey[] = [
  'communication',
  'social',
  'attention',
  'emotion',
  'adaptation',
  'dailyLiving',
  'cognition',
  'learning',
]

export const FUSION_DIMENSION_KEYS: FusionDimensionKey[] = [
  ...LEGACY_DIMENSION_KEYS,
  'motorCoordination',
  'sensoryPerception',
  'executiveFunction',
  'peerPlay',
]

export const FUSION_DIMENSION_LABELS = Object.fromEntries(
  FUSION_DIMENSION_KEYS.map((key) => [key, PROFILE_BASIS[key].shortName]),
) as Record<FusionDimensionKey, string>

export const MEDIA_EVIDENCE_SOURCES = ['handwriting', 'speech', 'motion'] as const
export type MediaEvidenceSource = (typeof MEDIA_EVIDENCE_SOURCES)[number]

const DIRECT = 1
const PARTIAL = 0.6
const QUESTIONNAIRE = 0.3

/** 直接行为、部分可核对及测试题参考三级平台规则。空项不计入融合。 */
const BASE_WEIGHTS: Record<
  FusionDimensionKey,
  Partial<Record<Exclude<EvidenceSource, 'multimodal'>, number>>
> = {
  communication: { manual: DIRECT, questionnaire: QUESTIONNAIRE, handwriting: PARTIAL, speech: DIRECT, motion: PARTIAL, interaction: DIRECT },
  social: { manual: DIRECT, questionnaire: QUESTIONNAIRE, speech: PARTIAL, motion: DIRECT, interaction: DIRECT },
  attention: { manual: DIRECT, questionnaire: QUESTIONNAIRE, motion: DIRECT, interaction: DIRECT },
  emotion: { manual: DIRECT, questionnaire: QUESTIONNAIRE, speech: DIRECT, motion: PARTIAL, interaction: DIRECT },
  adaptation: { manual: DIRECT, questionnaire: QUESTIONNAIRE, motion: DIRECT, interaction: PARTIAL },
  dailyLiving: { manual: DIRECT, questionnaire: QUESTIONNAIRE, motion: DIRECT, interaction: PARTIAL },
  cognition: { manual: DIRECT, questionnaire: QUESTIONNAIRE, handwriting: DIRECT, speech: PARTIAL, motion: PARTIAL, interaction: DIRECT },
  learning: { manual: DIRECT, questionnaire: QUESTIONNAIRE, handwriting: PARTIAL, motion: DIRECT, interaction: DIRECT },
  motorCoordination: { motion: DIRECT, interaction: PARTIAL },
  sensoryPerception: { motion: DIRECT, interaction: PARTIAL },
  executiveFunction: { motion: PARTIAL, interaction: DIRECT },
  peerPlay: { motion: DIRECT, interaction: DIRECT },
}

export const DIMENSION_SOURCE_WEIGHTS = Object.fromEntries(FUSION_DIMENSION_KEYS.map((key) => [
  key, { ...BASE_WEIGHTS[key], multimodal: Math.max(...MEDIA_EVIDENCE_SOURCES.map((source) => BASE_WEIGHTS[key][source] ?? 0)) },
])) as Record<FusionDimensionKey, Partial<Record<EvidenceSource, number>>>

export function effectiveSourceWeight(baseWeight: number, confidence: number): number {
  return baseWeight * (0.35 + 0.65 * confidence)
}

/** 联合样本沿用实际参与来源的权重，保留来源原分。旧联合记录也可按此计算。 */
export function jointSourceContribution(key: FusionDimensionKey, features: unknown) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return null
  const values = features as Record<string, unknown>
  const parts = MEDIA_EVIDENCE_SOURCES.flatMap((source) => {
    const score = values[`${source}Score`]
    const confidence = values[`${source}Confidence`]
    const weight = BASE_WEIGHTS[key]?.[source] ?? 0
    return weight && isRecordedScore(score) && typeof confidence === 'number' && confidence > 0 && confidence <= 1
      ? [{ score, confidence, weight, effective: effectiveSourceWeight(weight, confidence) }]
      : []
  })
  if (!parts.length) return null
  const total = parts.reduce((sum, part) => sum + part.effective, 0)
  const score = parts.reduce((sum, part) => sum + part.effective * part.score, 0) / total
  const confidence = parts.reduce((sum, part) => sum + part.effective * part.confidence, 0) / total
  return {
    score: Math.round(score * 10) / 10,
    confidence: Math.round(confidence * 100) / 100,
    weight: Math.max(...parts.map((part) => part.weight)),
  }
}

export function evidenceSourceWeight(key: string, source: string, features: unknown): number {
  const weights = DIMENSION_SOURCE_WEIGHTS[key as FusionDimensionKey]
  if (!weights || !Object.hasOwn(weights, source)) return 0
  return source === 'multimodal'
    ? jointSourceContribution(key as FusionDimensionKey, features)?.weight ?? 0
    : weights[source as EvidenceSource] ?? 0
}

export const FUSION_ALGORITHM_VERSION = 'fusion-v4'
export const FUSION_DECAY_TAU_DAYS = 90

/** 脚本观察点 → 融合维度 */

/**
 * 允许注入 3D 场景的中文词，必须全部存在于
 * integrations/hunyuanworld-adapter/backends.py 的 _TERM_EN / _STYLE_EN /
 * _SENSORY_EN / _AVOID_EN 词表，否则会被 _zh_terms_to_en 静默丢弃。
 */
/** 严格取自 backends.py 的词表键；由 tests/fusion.test.ts 断言守护 */
export const SCENE_ELEMENT_VOCAB = {
  keyElements: ['软垫', '地垫', '黑板', '白板', '书架', '桌子', '椅子', '收纳筐'],
  visualStyle: ['自然柔和', '写实风格', '简洁明快'],
  sensoryPrefs: ['柔和自然光', '安静无噪音', '减少视觉干扰', '空间动线清晰'],
  avoidElements: ['强光', '拥挤的人群', '杂乱的物品', '刺眼颜色'],
} as const
