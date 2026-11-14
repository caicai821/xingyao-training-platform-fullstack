import { ScanLine } from 'lucide-react'
import { Badge, EmptyState } from '@/components/ui'
import { formatDateTime } from '@/lib/utils'
import type { ObservationKind, ObservationSample } from '@/types'

const KIND_LABELS: Record<ObservationKind, string> = {
  handwriting_image: '手写样本',
  speech_audio: '语音样本',
  motion_video: '视频样本',
  interaction_log: '交互记录',
}

const STATUS_META = {
  pending: { label: '待分析', tone: 'neutral' },
  analyzing: { label: '分析中', tone: 'warning' },
  succeeded: { label: '已完成', tone: 'success' },
  failed: { label: '失败', tone: 'danger' },
} as const

interface SampleMeta {
  model?: string
  latencyMs?: number
  frameCount?: number
  transcript?: string
  requestId?: string
  asrRequestId?: string
}

function readMeta(sample: ObservationSample): SampleMeta {
  const raw = sample.rawFeatures as { meta?: Record<string, unknown> } | undefined
  const meta = raw?.meta
  if (!meta || typeof meta !== 'object') return {}
  return {
    model: typeof meta.model === 'string' ? meta.model : undefined,
    latencyMs: typeof meta.latencyMs === 'number' ? meta.latencyMs : undefined,
    frameCount: typeof meta.frameCount === 'number' ? meta.frameCount : undefined,
    transcript: typeof meta.transcript === 'string' ? meta.transcript : undefined,
    requestId: typeof meta.requestId === 'string' ? meta.requestId : undefined,
    asrRequestId:
      typeof meta.asrRequestId === 'string' ? meta.asrRequestId : undefined,
  }
}

function modeText(sample: ObservationSample, meta: SampleMeta): string {
  if (sample.analyzerMode === 'mock') return '演示模式'
  if (sample.analyzerMode === 'llm') {
    return meta.model ? `大模型 · ${meta.model}` : '大模型'
  }
  return '自定义识别服务'
}

/** 样本级识别记录：直接暴露 analyzerMode / 模型 / 耗时 / 告警，便于核对是否真实调用。 */
export function SampleAnalysisList({ samples }: { samples: ObservationSample[] }) {
  if (!samples.length) {
    return <EmptyState compact icon={<ScanLine />} title="暂无样本识别记录" />
  }

  const visible = samples.slice(0, 6)

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {visible.map((sample) => {
          const meta = readMeta(sample)
          const status = STATUS_META[sample.status]
          return (
            <li
              key={sample.id}
              className="rounded-tile border border-line bg-white px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-caption font-medium text-ink-800">
                    {KIND_LABELS[sample.kind]}
                  </span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  <span className="inline-flex items-center rounded border border-line bg-warm/70 px-1.5 py-0.5 text-[10px] leading-4 text-ink-500">
                    {modeText(sample, meta)}
                  </span>
                  {typeof meta.latencyMs === 'number' && (
                    <span className="tnum text-[11px] text-ink-400">
                      {(meta.latencyMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  {typeof meta.frameCount === 'number' && (
                    <span className="text-[11px] text-ink-400">
                      {meta.frameCount} 帧
                    </span>
                  )}
                </div>
                <span className="tnum text-[11px] text-ink-400">
                  {formatDateTime(sample.createdAt)}
                </span>
              </div>

              <p className="mt-1 text-[11px] leading-5 text-ink-500">{sample.summary}</p>

              {sample.warnings.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-[11px] text-ink-400">
                    识别说明（{sample.warnings.length}）
                  </summary>
                  <ul className="mt-1 space-y-0.5 pl-3">
                    {sample.warnings.map((warning, index) => (
                      <li
                        key={`${warning}-${index}`}
                        className="list-disc text-[11px] leading-5 text-ink-400"
                      >
                        {warning}
                      </li>
                    ))}
                  </ul>
                  {(meta.requestId || meta.asrRequestId) && (
                    <p className="mt-1 break-all text-[10px] text-ink-300">
                      {meta.requestId ? `模型请求 ID：${meta.requestId}` : ''}
                      {meta.requestId && meta.asrRequestId ? ' · ' : ''}
                      {meta.asrRequestId ? `转写请求 ID：${meta.asrRequestId}` : ''}
                    </p>
                  )}
                </details>
              )}

              {meta.transcript && (
                <p className="mt-1 line-clamp-2-safe text-[11px] leading-5 text-ink-500">
                  转写文本：{meta.transcript}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {samples.length > visible.length && (
        <p className="text-[11px] text-ink-400">
          仅显示最近 {visible.length} 条，共 {samples.length} 条。
        </p>
      )}
    </div>
  )
}
