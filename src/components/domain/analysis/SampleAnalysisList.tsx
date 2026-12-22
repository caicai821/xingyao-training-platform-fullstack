import { useMemo, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { SAMPLE_SCORING_VERSION } from '../../../../server/src/config/profileBasis'
import { Badge, Button, EmptyState } from '@/components/ui'
import { formatDateTime } from '@/lib/utils'
import type { AnalyzerDimensionResult, ObservationKind, ObservationSample } from '@/types'
import { AnalysisRecordColumn } from './AnalysisRecordColumn'
import { SampleScoreDetails } from './SampleScoreDetails'

const SAMPLE_MODULES = [
  ['multimodal_sample', '多模态联合样本'],
  ['handwriting_image', '手写样本'],
  ['speech_audio', '语音样本'],
  ['motion_video', '视频样本'],
  ['interaction_log', '交互记录'],
] as const satisfies ReadonlyArray<readonly [ObservationKind, string]>

const ASSET_LABELS: Record<NonNullable<ObservationSample['assets']>[number]['kind'], string> = {
  handwriting_image: '手写',
  speech_audio: '语音',
  motion_video: '动作',
}

const STATUS_META = {
  pending: { label: '待分析', tone: 'neutral' },
  analyzing: { label: '分析中', tone: 'warning' },
  succeeded: { label: '已完成', tone: 'success' },
  failed: { label: '失败', tone: 'danger' },
  expired: { label: '已过期', tone: 'neutral' },
} as const

interface SampleMeta {
  transcript?: string
  sampleObservation?: string
}

function readMeta(sample: ObservationSample): SampleMeta {
  const raw = sample.rawFeatures as { meta?: Record<string, unknown> } | undefined
  const meta = raw?.meta
  if (!meta || typeof meta !== 'object') return {}
  return {
    transcript: typeof meta.transcript === 'string' ? meta.transcript : undefined,
    sampleObservation: typeof meta.sampleObservation === 'string' ? meta.sampleObservation : undefined,
  }
}

function SampleAnalysisItem({
  sample,
  onAnalyze,
}: {
  sample: ObservationSample
  onAnalyze: (sampleId: string) => Promise<void>
}) {
  const [running, setRunning] = useState(false)
  const meta = readMeta(sample)
  const status = STATUS_META[sample.status]
  const summary = sample.status === 'succeeded' ? meta.sampleObservation?.trim() || sample.summary : sample.summary
  const rawDimensions = sample.rawFeatures?.dimensions
  const scores = Array.isArray(rawDimensions)
    ? (rawDimensions as AnalyzerDimensionResult[]).filter(
        (item) => item?.indicators?.sampleScoringVersion === SAMPLE_SCORING_VERSION,
      )
    : []
  const canAnalyze = Boolean(sample.fileId || sample.assets?.length) &&
    sample.guardianConsent && sample.status !== 'analyzing' && sample.status !== 'expired' &&
    (sample.kind === 'handwriting_image' || sample.status !== 'succeeded' || !scores.length)

  const analyze = async () => {
    setRunning(true)
    try {
      await onAnalyze(sample.id)
    } finally {
      setRunning(false)
    }
  }

  return (
    <article className="rounded-tile border border-line bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone={status.tone}>{status.label}</Badge>
        {sample.assets?.map((asset) => (
          <span
            key={asset.fileId}
            className="rounded border border-line px-1.5 py-0.5 text-[10px] leading-4 text-ink-500"
          >
            {ASSET_LABELS[asset.kind]}
          </span>
        ))}
      </div>

      <time dateTime={sample.createdAt} className="mt-1.5 block tnum text-[11px] text-ink-400">
        {formatDateTime(sample.createdAt)}
      </time>
      {summary && (
        <p className="mt-1.5 whitespace-pre-line break-words text-caption leading-5 text-ink-700">{summary}</p>
      )}

      {scores.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11px] font-medium text-brand-600">
            {sample.status === 'failed' ? '上次评分与依据' : '评分与依据'}（{scores.length}）
          </summary>
          <div className="mt-2"><SampleScoreDetails dimensions={scores} /></div>
        </details>
      )}

      {sample.warnings.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11px] text-ink-500">
            识别说明（{sample.warnings.length}）
          </summary>
          <ul className="mt-1 space-y-0.5 break-words pl-3">
            {sample.warnings.map((warning, index) => (
              <li key={`${warning}-${index}`} className="list-disc text-[11px] leading-5 text-ink-500">
                {warning}
              </li>
            ))}
          </ul>
        </details>
      )}

      {meta.transcript && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11px] text-ink-500">语音转写</summary>
          <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-5 text-ink-600">
            {meta.transcript}
          </p>
        </details>
      )}
      {canAnalyze && (
        <Button className="mt-2" variant="outline" size="sm" disabled={running} onClick={() => void analyze()}>
          {running ? '分析中…' : sample.status === 'pending' ? '分析并评分' : '重新分析并评分'}
        </Button>
      )}
    </article>
  )
}

export function SampleAnalysisList({
  samples,
  onAnalyze,
}: {
  samples: ObservationSample[]
  onAnalyze: (sampleId: string) => Promise<void>
}) {
  const samplesByKind = useMemo(() => {
    const groups = new Map<ObservationKind, ObservationSample[]>()
    const newestFirst = [...samples].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    for (const sample of newestFirst) {
      const group = groups.get(sample.kind) ?? []
      group.push(sample)
      groups.set(sample.kind, group)
    }
    return groups
  }, [samples])

  if (!samples.length) {
    return <EmptyState compact icon={<ScanLine />} title="暂无样本识别记录" />
  }

  return (
    <div className="grid items-start gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))]">
      {SAMPLE_MODULES.map(([kind, label]) => {
        const items = samplesByKind.get(kind) ?? []
        if (kind === 'interaction_log' && !items.length) return null
        return (
          <AnalysisRecordColumn
            key={kind}
            label={label}
            items={items}
            emptyText="暂无识别记录"
            renderItem={(sample) => <SampleAnalysisItem sample={sample} onAnalyze={onAnalyze} />}
          />
        )
      })}
    </div>
  )
}
