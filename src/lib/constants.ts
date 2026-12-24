import { PROFILE_BASIS } from '../../server/src/config/profileBasis'
import { LEGACY_DIMENSION_KEYS } from '../../server/src/config/fusionConfig'
export { LEGACY_DIMENSION_KEYS }
export {
  DIMENSION_SOURCE_WEIGHTS,
  FUSION_ALGORITHM_VERSION,
  FUSION_DECAY_TAU_DAYS,
  SCENE_ELEMENT_VOCAB,
} from '../../server/src/config/fusionConfig'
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

export const ABILITY_DIMENSIONS: AbilityDimensionMeta[] = LEGACY_DIMENSION_KEYS.map((key) => {
  const basis = PROFILE_BASIS[key]
  return {
    key, name: basis.name, shortName: basis.shortName, description: basis.description,
    observationHint: Object.values(basis.observations).join('。') + '。',
  }
})

export const AGE_GROUPS = ['3-5 岁', '4-6 岁', '6-8 岁', '9-11 岁', '12-14 岁', '15 岁以上', '未说明']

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

export interface FusionDimensionMeta {
  key: FusionDimensionKey
  name: string
  shortName: string
  description: string
}

export const FUSION_DIMENSIONS: FusionDimensionMeta[] = (
  Object.keys(PROFILE_BASIS) as FusionDimensionKey[]
).map((key) => ({ key, ...PROFILE_BASIS[key] }))

export const EVIDENCE_SOURCE_LABELS: Record<EvidenceSource, string> = {
  manual: '人工观察',
  questionnaire: '测试题参考',
  handwriting: '手写样本',
  speech: '语音样本',
  motion: '视频样本',
  interaction: '场景交互',
  multimodal: '多模态联合',
}
