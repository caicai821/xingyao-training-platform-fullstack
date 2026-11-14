import { Mic, PenLine, Video } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { FusionDimensionKey, ObservationKind } from '@/types'
import type { SampleVisualKind } from './SampleMethodVisual'

export type SampleSlug = 'handwriting' | 'speech' | 'motion'

export interface SampleMethodDefinition {
  key: ObservationKind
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

/** 三种媒体样本入口共用一套定义，列表页与独立采集页保持同一份文案和规则。 */
export const SAMPLE_METHODS: SampleMethodDefinition[] = [
  {
    key: 'handwriting_image',
    slug: 'handwriting',
    label: '手写样本',
    description: '上传书写图片，识别运笔与书写表现。',
    accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
    visual: 'handwriting',
    icon: PenLine,
    dimensions: ['motorCoordination', 'cognition', 'attention'],
    fileHint: '图片 · JPG / PNG / WEBP',
    captureFocus: '识别运笔轨迹、字距与书写稳定性。',
    uploadHint: '选择或拖入手写页照片，画面需完整、清晰。',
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
    accept: 'audio/*',
    visual: 'speech',
    icon: Mic,
    dimensions: ['communication', 'social', 'emotion'],
    fileHint: '音频 · MP3 / WAV / M4A',
    captureFocus: '识别语调、停顿与表达连贯性。',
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
    accept: 'video/*',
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
