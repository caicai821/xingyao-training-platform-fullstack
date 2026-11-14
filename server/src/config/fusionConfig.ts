/**
 * 融合层常量（后端镜像）。
 * 与 src/lib/constants.ts 中的 FUSION_DIMENSIONS / DIMENSION_SOURCE_WEIGHTS /
 * LEGACY_DIMENSION_KEYS / FUSION_ALGORITHM_VERSION / FUSION_DECAY_TAU_DAYS 一一对应。
 * 修改任意一侧必须同步另一侧，并由 tests/fusion.test.ts 的 golden fixture 对拍。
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

export const FUSION_DIMENSION_LABELS: Record<FusionDimensionKey, string> = {
  communication: '语言沟通',
  social: '社交互动',
  attention: '注意力',
  emotion: '情绪表达',
  adaptation: '环境适应',
  dailyLiving: '生活技能',
  cognition: '认知理解',
  learning: '学习参与',
  motorCoordination: '运动协调',
  sensoryPerception: '感知觉',
  executiveFunction: '执行功能',
  peerPlay: '同伴游戏',
}

/** 证据来源 → 维度权重。空/0 表示该来源不支撑该维度，也不计入覆盖率分母。 */
export const DIMENSION_SOURCE_WEIGHTS: Record<
  FusionDimensionKey,
  Partial<Record<EvidenceSource, number>>
> = {
  communication: { manual: 1.0, questionnaire: 0.8, handwriting: 0.2, speech: 0.9, interaction: 0.5 },
  social: { manual: 1.0, questionnaire: 0.8, speech: 0.5, motion: 0.1, interaction: 0.8 },
  attention: { manual: 1.0, questionnaire: 0.8, handwriting: 0.4, speech: 0.4, motion: 0.6, interaction: 0.8 },
  emotion: { manual: 1.0, questionnaire: 0.8, speech: 0.6, motion: 0.2, interaction: 0.7 },
  adaptation: { manual: 1.0, questionnaire: 0.8, speech: 0.2, motion: 0.3, interaction: 0.8 },
  dailyLiving: { manual: 1.0, questionnaire: 0.8, handwriting: 0.3, speech: 0.2, motion: 0.4, interaction: 0.5 },
  cognition: { manual: 1.0, questionnaire: 0.8, handwriting: 0.6, speech: 0.6, motion: 0.2, interaction: 0.5 },
  learning: { manual: 1.0, questionnaire: 0.8, handwriting: 0.5, speech: 0.5, motion: 0.2, interaction: 0.6 },
  motorCoordination: { handwriting: 0.9, motion: 0.9, interaction: 0.2 },
  sensoryPerception: { handwriting: 0.2, speech: 0.2, motion: 0.7, interaction: 0.4 },
  executiveFunction: { handwriting: 0.4, speech: 0.3, motion: 0.5, interaction: 0.9 },
  peerPlay: { speech: 0.4, motion: 0.3, interaction: 0.9 },
}

export const FUSION_ALGORITHM_VERSION = 'fusion-v1'
export const FUSION_DECAY_TAU_DAYS = 90

/** 脚本观察点 → 融合维度 */
export const OBSERVATION_TO_DIMENSION: Record<string, FusionDimensionKey[]> = {
  主动表达次数: ['communication', 'social'],
  同伴轮流次数: ['peerPlay', 'social'],
  主动发起次数: ['peerPlay', 'social'],
  等待时的表现: ['attention', 'adaptation'],
  需要的提示次数: ['attention', 'executiveFunction'],
  完成步骤的顺序: ['executiveFunction', 'dailyLiving'],
  情绪变化: ['emotion', 'adaptation'],
  参与度与停留时间: ['attention', 'learning'],
  回应时的情绪状态: ['emotion', 'social'],
  步骤切换: ['executiveFunction', 'adaptation'],
}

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
