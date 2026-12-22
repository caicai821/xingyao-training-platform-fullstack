import { isRecordedScore, INTERACTION_OBSERVATION_DIMENSIONS } from '../../server/src/config/profileBasis'
import type { AbilityProfile, FusionDimensionKey } from '@/types'
import {
  FUSION_ALGORITHM_VERSION,
  FUSION_DIMENSIONS,
  PROMPT_STYLES,
  SCENE_ELEMENT_VOCAB,
} from '@/lib/constants'

/**
 * 只保留 3D 场景服务已登记的元素词。
 * 硬约束：integrations/hunyuanworld-adapter/backends.py 的
 * _TERM_EN / _STYLE_EN / _SENSORY_EN / _AVOID_EN 词表未登记的中文会被静默丢弃。
 */
export function inVocab(values: string[], kind: keyof typeof SCENE_ELEMENT_VOCAB): string[] {
  const allowed = SCENE_ELEMENT_VOCAB[kind] as readonly string[]
  return values.filter((value) => allowed.includes(value))
}

export function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))]
}

/** 画像融合快照中得分最低的维度，作为场景与脚本个性化适配的依据。 */
export function fusionFocusKeys(profile?: AbilityProfile): FusionDimensionKey[] {
  const fusion = profile?.fusionSnapshot
  if (fusion?.algorithmVersion !== FUSION_ALGORITHM_VERSION) return []
  return fusion.dimensions.filter((item): item is typeof item & { score: number } => !item.insufficient && isRecordedScore(item.score))
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((item) => item.key)
}

export interface ProfileDerived {
  visualStyle: string[]
  sensoryPrefs: string[]
  avoidElements: string[]
  keyElements: string[]
  focusLabels: string[]
  promptStyle: string
  observationPoints: string[]
  fusionId: string
}

/**
 * 由能力画像融合快照的低分维度派生个性化适配信息。
 * 个性化信息来自手写 / 语音 / 动作 / 3D 场景交互任务的分析结果，不由用户手填。
 * 场景元素词严格取自 SCENE_ELEMENT_VOCAB；脚本提示方式取自 PROMPT_STYLES；
 * 观察要点取自 INTERACTION_OBSERVATION_DIMENSIONS 的键；关注维度标签取自 FUSION_DIMENSIONS。
 */
export function profileDerived(profile?: AbilityProfile): ProfileDerived | null {
  const fusion = profile?.fusionSnapshot
  if (!fusion?.dimensions?.length) return null
  const low = fusionFocusKeys(profile)
  const label = (key: FusionDimensionKey) =>
    FUSION_DIMENSIONS.find((item) => item.key === key)?.shortName ?? key

  const visualStyle = inVocab(
    low.includes('sensoryPerception') || low.includes('emotion')
      ? ['自然柔和']
      : ['简洁明快'],
    'visualStyle',
  )
  const sensoryPrefs = inVocab(
    low.includes('sensoryPerception')
      ? ['柔和自然光', '安静无噪音', '减少视觉干扰']
      : low.includes('attention')
        ? ['减少视觉干扰', '空间动线清晰']
        : [],
    'sensoryPrefs',
  )
  const avoidElements = inVocab(
    low.includes('attention') || low.includes('sensoryPerception')
      ? ['强光', '杂乱的物品']
      : low.includes('emotion')
        ? ['拥挤的人群']
        : [],
    'avoidElements',
  )
  const keyElements = inVocab(
    low.includes('attention') || low.includes('executiveFunction')
      ? ['白板', '收纳筐']
      : low.includes('dailyLiving')
        ? ['收纳筐']
        : [],
    'keyElements',
  )

  const preferredPromptStyle =
    low.includes('sensoryPerception') || low.includes('attention') || low.includes('executiveFunction')
      ? '视觉提示卡'
      : low.includes('communication') || low.includes('social') || low.includes('emotion')
        ? '情境化语言'
        : '口头提示'
  const promptStyle =
    PROMPT_STYLES.find((style) => style === preferredPromptStyle) ?? PROMPT_STYLES[0]

  const observationPoints = Object.entries(INTERACTION_OBSERVATION_DIMENSIONS)
    .filter(([, dimensions]) => low.includes(dimensions))
    .map(([name]) => name)
    .slice(0, 4)

  return {
    visualStyle,
    sensoryPrefs,
    avoidElements,
    keyElements,
    focusLabels: low.map(label),
    promptStyle,
    observationPoints,
    fusionId: profile?.fusionId ?? fusion.id,
  }
}
