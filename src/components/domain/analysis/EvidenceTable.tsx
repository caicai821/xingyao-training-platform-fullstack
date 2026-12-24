import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, ScanLine } from 'lucide-react'
import { AnalysisEmptyState } from './AnalysisEmptyState'
import { EVIDENCE_SOURCE_LABELS, FUSION_DIMENSIONS } from '@/lib/constants'
import { formatDateTime } from '@/lib/utils'
import type { AbilityEvidence, EvidenceSource } from '@/types'
import { AnalysisRecordColumn } from './AnalysisRecordColumn'
import { sampleEvidenceSections } from '../../../../server/src/config/sampleEvidenceText'

/** 固定分栏顺序：场景交互与问卷在前，三类样本来源始终保留。 */
const SOURCE_ORDER: EvidenceSource[] = [
  'interaction',
  'questionnaire',
  'multimodal',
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
  multimodal: 'bg-brand-700',
}

function dimensionName(key: AbilityEvidence['dimensionKey']): string {
  return FUSION_DIMENSIONS.find((item) => item.key === key)?.shortName ?? key
}

function EvidenceItem({ item }: { item: AbilityEvidence }) {
  const dimension = dimensionName(item.dimensionKey)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const textRef = useRef<HTMLParagraphElement>(null)
  const raw = item.summary?.trim() ?? ''
  const { description, reason } = sampleEvidenceSections(raw)
  const summary = [description, reason !== description && reason].filter(Boolean).join('\n')

  // 折叠时限制为 4 行并实测是否溢出：字符数阈值在窄栏里会漏掉可展开的长文本
  useEffect(() => {
    if (expanded) return
    const element = textRef.current
    if (!element) return
    const measure = () =>
      setOverflowing(element.scrollHeight > element.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [summary, expanded])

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
          {item.score.toFixed(1)} / 5
        </span>
      </div>
      {summary && (
        <div className="mt-2 border-t border-line/70 pt-2">
          <div className="relative">
            <p
              ref={textRef}
              className="overflow-hidden whitespace-pre-line break-words text-[11px] leading-5 text-ink-600"
              style={{ maxHeight: expanded ? undefined : '5rem' }}
            >
              {summary}
            </p>
            {!expanded && overflowing && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-white via-white/80 to-transparent"
              />
            )}
          </div>
          {(overflowing || expanded) && (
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
                  看完整依据
                  <ChevronDown className="size-3" />
                </>
              )}
            </button>
          )}
        </div>
      )}
      <time dateTime={item.createdAt} className="mt-2 block tnum text-[11px] leading-4 text-ink-400">
        {formatDateTime(item.createdAt)}
      </time>
    </article>
  )
}

export function EvidenceTable({ evidences }: { evidences: AbilityEvidence[] }) {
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
    return <AnalysisEmptyState kind="evidence" icon={<ScanLine />} title="暂无证据记录" />
  }

  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}
    >
      {groups.map((group) => (
        <AnalysisRecordColumn
          key={group.source}
          label={group.label}
          items={group.items}
          emptyText="暂无证据"
          markerClassName={SOURCE_DOT[group.source]}
          renderItem={(item) => <EvidenceItem item={item} />}
        />
      ))}
    </div>
  )
}
