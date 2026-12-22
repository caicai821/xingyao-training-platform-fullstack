import { PROFILE_BASIS } from '../../server/src/config/profileBasis'
export { DIMENSION_SOURCE_WEIGHTS, FUSION_ALGORITHM_VERSION, FUSION_DECAY_TAU_DAYS } from '../../server/src/config/fusionConfig'
import type {
  AbilityDimensionKey,
  EvidenceSource,
  FusionDimensionKey,
  GoalPriority,
  GoalStatus,
  LearnerStatus,
  ProfileStatus,
  SceneTaskStatus,
  SceneSourceType,
  ScriptStatus,
} from '@/types'

export interface AbilityDimensionMeta {
  key: AbilityDimensionKey
  name: string
  shortName: string
  description: string
  observationHint: string
}

export const ABILITY_DIMENSIONS: AbilityDimensionMeta[] = (
  ['communication', 'social', 'attention', 'emotion', 'adaptation', 'dailyLiving', 'cognition', 'learning'] as const
).map((key) => {
  const basis = PROFILE_BASIS[key]
  return {
    key, name: basis.name, shortName: basis.shortName, description: basis.description,
    observationHint: Object.values(basis.observations).join('。') + '。',
  }
})

export const SCORE_LABELS: Record<number, string> = {
  1: '需要持续支持',
  2: '需要较多提示',
  3: '在提示下可以完成',
  4: '多数情境稳定',
  5: '表现稳定且主动',
}

export const AGE_GROUPS = ['3-5 岁', '4-6 岁', '6-8 岁', '9-11 岁', '12-14 岁', '15 岁以上', '未说明']

export const TRAIT_SUGGESTIONS = [
  '喜欢绘画',
  '对声音敏感',
  '表达意愿逐步提升',
  '需要较长准备时间',
  '喜欢结构化任务',
  '对新鲜事物好奇',
  '等待轮流较困难',
  '对环境变化敏感',
  '乐于助人',
  '专注时间较短',
  '喜欢动手操作',
  '对颜色和材质敏感',
]

export const INTEREST_SUGGESTIONS = [
  '绘本',
  '积木',
  '音乐',
  '拼图',
  '自然科学',
  '地图',
  '球类游戏',
  '恐龙',
  '交通工具',
  '写作',
  '手工艺',
  '角色扮演',
  '烹饪',
  '宠物',
  '乐高',
  '陶艺',
  '植物',
]

export const PROMPT_STYLES = [
  '口头提示',
  '视觉提示卡',
  '示范引导',
  '情境化语言',
  '等待与提示结合',
]

export const GOAL_CATEGORIES = [
  '沟通表达',
  '社交互动',
  '注意力',
  '情绪表达',
  '环境适应',
  '生活技能',
  '认知理解',
  '学习参与',
]

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  planning: '规划中',
  in_progress: '进行中',
  completed: '已完成',
  archived: '已归档',
}

export const GOAL_PRIORITY_LABELS: Record<GoalPriority, string> = {
  high: '高优先级',
  medium: '中优先级',
  low: '低优先级',
}

export const LEARNER_STATUS_LABELS: Record<LearnerStatus, string> = {
  active: '在训',
  paused: '暂缓',
  archived: '已归档',
}

export const SCRIPT_STATUS_LABELS: Record<ScriptStatus, string> = {
  draft: '草稿',
  generated: '待确认',
  confirmed: '已确认',
  archived: '已归档',
}

export const PROFILE_STATUS_LABELS: Record<ProfileStatus, string> = {
  unconfirmed: '待确认',
  confirmed: '已确认',
}

export const TASK_STATUS_LABELS: Record<SceneTaskStatus, string> = {
  draft: '草稿',
  pending: '待提交',
  queued: '排队中',
  generating: '生成中',
  succeeded: '生成成功',
  failed: '生成失败',
  cancelled: '已取消',
}

export const TASK_STATUS_TONE: Record<SceneTaskStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  draft: 'neutral',
  pending: 'warning',
  queued: 'brand',
  generating: 'brand',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'neutral',
}

export const SOURCE_TYPE_LABELS: Record<SceneSourceType, string> = {
  text: '文本描述',
  image: '图像上传',
  script: '训练脚本',
}

export const SCENE_TYPES = [
  '幼儿园教室',
  '小学课堂',
  '家庭客厅',
  '活动游戏区',
  '社区超市',
  '户外公园',
  '安静休息区',
  '其他自定义',
]

export const COMPLEXITY_OPTIONS = ['简洁', '适中', '丰富'] as const

export const VISUAL_STYLE_OPTIONS = [
  '自然柔和',
  '简洁明快',
  '温暖居家',
  '低饱和配色',
  '写实风格',
  '轻插画风格',
]

export const SENSORY_OPTIONS = [
  '减少视觉干扰',
  '柔和自然光',
  '安静无噪音',
  '色彩对比适中',
  '空间动线清晰',
]

export const AVATAR_TONES = [
  { bg: '#e8f0ff', fg: '#2c5cd1' },
  { bg: '#e6f7f4', fg: '#138379' },
  { bg: '#fdf1e3', fg: '#b26c05' },
  { bg: '#f3ecfe', fg: '#7546b8' },
  { bg: '#fdeef0', fg: '#c2425c' },
  { bg: '#e9f3f9', fg: '#276b8c' },
]

export const WORKFLOW_STEPS = [
  { key: 'learner', label: '学员档案', description: '建立个人档案与观察记录' },
  { key: 'profile', label: '能力画像', description: '汇总能力表现与关注方向' },
  { key: 'goal', label: '训练目标', description: '明确本阶段想练习的方向' },
  { key: 'script', label: '训练脚本', description: '生成结构化训练步骤' },
  { key: 'task', label: '场景任务', description: '转换为 3D 场景生成请求' },
  { key: 'asset', label: '场景资产', description: '管理生成结果与关联记录' },
] as const

export const SCRIPT_STATUS_TONE: Record<ScriptStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  draft: 'neutral',
  generated: 'warning',
  confirmed: 'success',
  archived: 'neutral',
}

export const GOAL_STATUS_TONE: Record<GoalStatus, 'neutral' | 'brand' | 'success' | 'warning'> = {
  planning: 'neutral',
  in_progress: 'brand',
  completed: 'success',
  archived: 'neutral',
}

export const LEARNER_STATUS_TONE: Record<LearnerStatus, 'success' | 'warning' | 'neutral'> = {
  active: 'success',
  paused: 'warning',
  archived: 'neutral',
}

/* ==========================================================================
 * 多模态融合层（12 维）
 * ABILITY_DIMENSIONS 保持 legacy 8 键：人工评分录入、ability_assessments.scores、
 * ability_profiles.dimensionInsights 与历史趋势均沿用，不破坏既有契约与测试。
 * ========================================================================== */

export const LEGACY_DIMENSION_KEYS: AbilityDimensionKey[] = [
  'communication',
  'social',
  'attention',
  'emotion',
  'adaptation',
  'dailyLiving',
  'cognition',
  'learning',
]

export interface FusionDimensionMeta {
  key: FusionDimensionKey
  name: string
  shortName: string
  description: string
}

export const FUSION_DIMENSIONS: FusionDimensionMeta[] = (
  Object.keys(PROFILE_BASIS) as FusionDimensionKey[]
).map((key) => ({ key, ...PROFILE_BASIS[key] }))

export const FUSION_DIMENSION_KEY_SET: FusionDimensionKey[] = FUSION_DIMENSIONS.map((item) => item.key)

export const EVIDENCE_SOURCE_LABELS: Record<EvidenceSource, string> = {
  manual: '人工观察',
  questionnaire: '测试题参考',
  handwriting: '手写样本',
  speech: '语音样本',
  motion: '视频样本',
  interaction: '场景交互',
  multimodal: '多模态联合',
}

/** 脚本 observationPoints → 融合维度（交互评分落维依据） */

/**
 * 可注入 3D 场景的元素词表。
 * 硬约束：integrations/hunyuanworld-adapter/backends.py 的
 * _TERM_EN / _STYLE_EN / _SENSORY_EN / _AVOID_EN 词表未登记的中文会被静默丢弃。
 */
/**
 * 严格取自 integrations/hunyuanworld-adapter/backends.py 的
 * _TERM_EN / _STYLE_EN / _SENSORY_EN / _AVOID_EN 键。
 * 由 server/tests/fusion.test.ts 的断言守护，禁止加入未登记中文。
 */
export const SCENE_ELEMENT_VOCAB = {
  keyElements: ['软垫', '地垫', '黑板', '白板', '书架', '桌子', '椅子', '收纳筐'],
  visualStyle: ['自然柔和', '写实风格', '简洁明快'],
  sensoryPrefs: ['柔和自然光', '安静无噪音', '减少视觉干扰', '空间动线清晰'],
  avoidElements: ['强光', '拥挤的人群', '杂乱的物品', '刺眼颜色'],
} as const
