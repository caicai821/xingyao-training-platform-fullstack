import { useState } from 'react'
import {
  DataTable,
  Pagination,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@/components/ui'
import {
  DIMENSION_SOURCE_WEIGHTS,
  EVIDENCE_SOURCE_LABELS,
  FUSION_DIMENSIONS,
} from '@/lib/constants'
import { cn } from '@/lib/utils'

const SOURCES = [
  'questionnaire',
  'multimodal',
  'handwriting',
  'speech',
  'motion',
  'interaction',
] as const

const SOURCE_SHORT_LABELS: Record<(typeof SOURCES)[number], string> = {
  questionnaire: '问卷',
  handwriting: '手写',
  speech: '语音',
  motion: '视频',
  interaction: '交互',
  multimodal: '多模态',
}

export function FusionWeightsTable({
  compact = false,
  pageSize,
}: {
  compact?: boolean
  pageSize?: number
}) {
  const size = pageSize ?? (compact ? 6 : 8)
  const [page, setPage] = useState(1)
  const total = FUSION_DIMENSIONS.length
  const start = (page - 1) * size
  const visible = FUSION_DIMENSIONS.slice(start, start + size)

  return (
    <div className="flex h-full flex-col">
      <DataTable minWidth={compact ? 300 : 840}>
        <THead>
          <TH className={cn(compact && 'px-1.5 py-2 text-[12px] sm:px-1.5 sm:py-2')}>
            融合维度
          </TH>
          {SOURCES.map((source) => (
            <TH
              key={source}
              className={cn(
                compact && 'px-1.5 py-2 text-center text-[12px] sm:px-1.5 sm:py-2',
              )}
            >
              <span title={EVIDENCE_SOURCE_LABELS[source]}>
                {compact ? SOURCE_SHORT_LABELS[source] : EVIDENCE_SOURCE_LABELS[source]}
              </span>
            </TH>
          ))}
        </THead>
        <TBody page={page}>
          {visible.map((dimension) => (
            <TR key={dimension.key}>
              <TD
                className={cn(
                  'whitespace-nowrap text-caption font-medium text-ink-700',
                  compact && 'px-1.5 py-2 text-[13px] sm:px-1.5 sm:py-2',
                )}
              >
                {dimension.shortName}
              </TD>
              {SOURCES.map((source) => {
                const weight = DIMENSION_SOURCE_WEIGHTS[dimension.key]?.[source]
                return (
                  <TD
                    key={source}
                    className={cn(
                      'tnum',
                      compact &&
                        'px-1.5 py-2 text-center text-[13px] sm:px-1.5 sm:py-2',
                    )}
                  >
                    {source === 'multimodal' && weight
                      ? <span title="取实际参与评分的适用模态的最高基础权重">随模态</span>
                      : weight ? weight.toFixed(1) : <span className="text-ink-300">—</span>}
                  </TD>
                )
              })}
            </TR>
          ))}
        </TBody>
      </DataTable>
      <p className="mt-2 text-caption leading-5 text-ink-500">
        1.0 直接观察 · 0.6 部分可核对 · 0.3 问卷参考。融合时按置信度和时间调整，人工参考单列。
      </p>
      <Pagination
        page={page}
        pageSize={size}
        total={total}
        onChange={setPage}
        className="mt-3 border-t-0 px-0 py-1"
      />
    </div>
  )
}
