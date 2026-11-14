import { useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ScanLine } from 'lucide-react'
import { Badge, EmptyState, IconButton } from '@/components/ui'
import { ConfidenceBadge } from '@/components/domain/ConfidenceBadge'
import { EVIDENCE_SOURCE_LABELS, FUSION_DIMENSIONS } from '@/lib/constants'
import { cn, formatDateTime } from '@/lib/utils'
import type { AbilityEvidence, EvidenceSource } from '@/types'

const PAGE_SIZE = 4

/** 固定分栏顺序：场景交互与问卷在前，三类样本来源始终保留。 */
const SOURCE_ORDER: EvidenceSource[] = [
  'interaction',
  'questionnaire',
  'handwriting',
  'speech',
  'motion',
]

const SOURCE_DOT: Record<EvidenceSource, string> = {
  manual: 'bg-ink-400',
  questionnaire: 'bg-brand-500',
  interaction: 'bg-success-500',
  speech: 'bg-warning-500',
  handwriting: 'bg-ink-400',
  motion: 'bg-ink-300',
}

function dimensionName(key: AbilityEvidence['dimensionKey']): string {
  return FUSION_DIMENSIONS.find((item) => item.key === key)?.shortName ?? key
}

function EvidenceItem({ item }: { item: AbilityEvidence }) {
  const active = item.status === 'active'
  const dimension = dimensionName(item.dimensionKey)
  const [expanded, setExpanded] = useState(false)
  const model =
    typeof item.features?.model === 'string' ? item.features.model : undefined
  const summary = item.summary?.trim() ?? ''
  const canExpand = summary.length > 80
  const isSample =
    item.source === 'handwriting' ||
    item.source === 'speech' ||
    item.source === 'motion'
  const origin =
    item.generatedBy === 'mock'
      ? '演示分析'
      : model
        ? `大模型 · ${model}`
        : '真实识别'

  return (
    <article className="rounded-tile border border-line bg-white px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <span
          className="min-w-0 truncate text-caption font-medium text-ink-800"
          title={dimension}
        >
          {dimension}
        </span>
        <span className="tnum shrink-0 text-label font-semibold text-ink-900">
          {item.score.toFixed(1)}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-4">
        <ConfidenceBadge confidence={item.confidence} compact />
        <span
          className={cn(
            'inline-flex items-center gap-1',
            active ? 'text-success-600' : 'text-ink-400',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'size-1.5 rounded-full',
              active ? 'bg-success-500' : 'bg-ink-300',
            )}
          />
          {active ? '生效' : item.status === 'superseded' ? '已替代' : '已作废'}
        </span>
        <span className="tnum text-ink-400">{formatDateTime(item.createdAt)}</span>
      </div>

      {isSample && (
        <div className="mt-1.5">
          <span
            className={cn(
              'inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] leading-4',
              item.generatedBy === 'mock'
                ? 'border-line bg-warm text-ink-400'
                : 'border-success-200 bg-success-50/60 text-success-700',
            )}
          >
            {origin}
          </span>
        </div>
      )}

      {summary && (
        <div className="mt-2 border-t border-line/70 pt-2">
          <p
            className={cn(
              'text-[11px] leading-5 text-ink-600',
              !expanded && 'line-clamp-4-safe',
            )}
          >
            {summary}
          </p>
          {canExpand && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-brand-600 transition hover:text-brand-700"
            >
              {expanded ? (
                <>
                  收起
                  <ChevronUp className="size-3" />
                </>
              ) : (
                <>
                  查看完整分析
                  <ChevronDown className="size-3" />
                </>
              )}
            </button>
          )}
        </div>
      )}
    </article>
  )
}

export function EvidenceTable({ evidences }: { evidences: AbilityEvidence[] }) {
  const [pageBySource, setPageBySource] = useState<Record<string, number>>({})

  const groups = useMemo(() => {
    const bySource = new Map<EvidenceSource, AbilityEvidence[]>()
    for (const item of evidences) {
      const list = bySource.get(item.source) ?? []
      list.push(item)
      bySource.set(item.source, list)
    }
    return SOURCE_ORDER.map((source) => ({
      source,
      label: EVIDENCE_SOURCE_LABELS[source],
      items: [...(bySource.get(source) ?? [])].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    }))
  }, [evidences])

  if (evidences.length === 0) {
    return <EmptyState compact icon={<ScanLine />} title="暂无证据记录" />
  }

  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}
    >
      {groups.map((group) => {
        const pages = Math.max(1, Math.ceil(group.items.length / PAGE_SIZE))
        const page = Math.min(pageBySource[group.source] ?? 0, pages - 1)
        const visible = group.items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
        const changePage = (next: number) =>
          setPageBySource((previous) => ({
            ...previous,
            [group.source]: Math.max(0, Math.min(next, pages - 1)),
          }))

        return (
          <section
            key={group.source}
            aria-label={`${group.label}证据`}
            className="flex min-w-0 flex-col rounded-card border border-line bg-warm/50 p-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line/80 pb-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    SOURCE_DOT[group.source],
                  )}
                />
                <span className="truncate text-label font-semibold text-ink-800">
                  {group.label}
                </span>
              </div>
              <Badge tone="neutral" className="tnum shrink-0">
                {group.items.length}
              </Badge>
            </div>

            <div className="mt-2 flex-1 space-y-2">
              {visible.length > 0 ? (
                visible.map((item) => (
                  <EvidenceItem key={item.id} item={item} />
                ))
              ) : (
                <div className="flex h-full min-h-24 items-center justify-center rounded-tile border border-dashed border-line/80 px-2 py-6 text-center text-[11px] text-ink-400">
                  暂无证据
                </div>
              )}
            </div>

            {pages > 1 && (
              <div className="mt-2 flex items-center justify-between border-t border-line/70 pt-1.5">
                <span className="tnum text-[11px] text-ink-400">
                  {page + 1} / {pages}
                </span>
                <div className="flex items-center gap-0.5">
                  <IconButton
                    label={`${group.label}上一页`}
                    size="sm"
                    disabled={page === 0}
                    onClick={() => changePage(page - 1)}
                  >
                    <ChevronLeft />
                  </IconButton>
                  <IconButton
                    label={`${group.label}下一页`}
                    size="sm"
                    disabled={page >= pages - 1}
                    onClick={() => changePage(page + 1)}
                  >
                    <ChevronRight />
                  </IconButton>
                </div>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
