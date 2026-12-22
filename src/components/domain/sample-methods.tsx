import { Mic, PenLine, Video } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { FusionDimensionKey, MultimodalAssetKind } from '@/types'
import type { SampleVisualKind } from './SampleMethodVisual'

export type SampleSlug = 'handwriting' | 'speech' | 'motion'

export interface SampleMethodDefinition {
  key: MultimodalAssetKind
  slug: SampleSlug
  label: string
  description: string
  accept: string
  visual: SampleVisualKind
  icon: LucideIcon
  dimensions: FusionDimensionKey[]
  fileHint: string
  captureFocus: string
  uploadHint: string
  tips: string[]
}

export const SAMPLE_MAX_MB = 20

/** 联合样本至少需要 2 种模态，最多 3 种。 */
export const MULTIMODAL_MIN_ASSETS = 2

export const MULTIMODAL_METHOD: {
  slug: 'multimodal'
  label: string
  description: string
  assetHint: string
  dimensions: FusionDimensionKey[]
} = {
  slug: 'multimodal',
  label: '多模态联合样本',
  description:
    '手写、语音与动作任选 2–3 种，一次授权、一次提交；各模态分别识别后进行跨模态一致性融合。',
  assetHint: '手写图片 + 语音片段 + 动作视频，至少选择 2 种',
  dimensions: [
    'communication',
    'social',
    'attention',
    'emotion',
    'cognition',
    'learning',
    'motorCoordination',
    'sensoryPerception',
    'executiveFunction',
    'peerPlay',
  ],
}

/** 三种媒体样本入口共用一套定义，列表页与独立采集页保持同一份文案和规则。 */
export const SAMPLE_METHODS: SampleMethodDefinition[] = [
  {
    key: 'handwriting_image',
    slug: 'handwriting',
    label: '手写样本',
    description: '上传书写图片，记录页面内容与作答表现。',
    accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
    visual: 'handwriting',
    icon: PenLine,
    dimensions: ['cognition', 'learning', 'communication'],
    fileHint: '图片 · JPG / PNG / WEBP',
    captureFocus: '核对题面或范例与实际作答，给出评分和依据。',
    uploadHint: '选择或拖入手写页照片，尽量拍清题面或范例和学员作答。',
    tips: [
      '正对纸张拍摄或扫描，保持光线均匀',
      '完整页面入镜，避免手指或阴影遮挡',
      '优先单页、自然书写，避免过度修饰',
      'iPhone 的 HEIC 照片请先导出或截图成 JPG',
    ],
  },
  {
    key: 'speech_audio',
    slug: 'speech',
    label: '语音样本',
    description: '上传语音片段，识别表达与沟通表现。',
    // 与服务端魔数白名单保持一致：wav / mp3 / m4a(mp4) / webm
    accept: 'audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/webm,.mp3,.wav,.m4a,.mp4,.webm',
    visual: 'speech',
    icon: Mic,
    dimensions: ['communication', 'social', 'emotion'],
    fileHint: '音频 · MP3 / WAV / M4A',
    captureFocus: '根据语音转写中的原话评分，列出对应的表达或互动证据。',
    uploadHint: '选择或拖入语音片段，建议单人说话、背景安静。',
    tips: [
      '单人说话，环境安静，无明显背景音',
      '建议 10–60 秒，保留自然语速和停顿',
      '避免多人同时说话或音量过低',
    ],
  },
  {
    key: 'motion_video',
    slug: 'motion',
    label: '动作样本',
    description: '上传活动视频，识别动作与协调表现。',
    // 与服务端魔数白名单保持一致：mp4 / mov(mp4 容器) / webm
    accept: 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov',
    visual: 'motion',
    icon: Video,
    dimensions: ['motorCoordination', 'sensoryPerception', 'attention'],
    fileHint: '视频 · MP4 / MOV / WEBM',
    captureFocus: '识别关节轨迹、姿势控制与动作完成度。',
    uploadHint: '选择或拖入活动视频，保持全身入镜、机位固定。',
    tips: [
      '全身入镜，机位固定，画面不抖动',
      '光线充足，背景尽量简洁',
      '建议 10–30 秒，包含完整动作过程',
    ],
  },
]

export function sampleMethodBySlug(slug?: string): SampleMethodDefinition | undefined {
  return SAMPLE_METHODS.find((method) => method.slug === slug)
}
