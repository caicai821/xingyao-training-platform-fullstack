import { useState } from 'react'
import { ChevronLeft, ChevronRight, History, RefreshCw } from 'lucide-react'
import { EmptyState, IconButton } from '@/components/ui'
import { Badge } from '@/components/ui/feedback'
import { formatDateTime } from '@/lib/utils'
import type { ProfileRevision } from '@/types'

const ACTION_META: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'brand' | 'neutral' }
> = {
  feedback: { label: '交互反馈', tone: 'warning' },
  questionnaire: { label: '测试题参考评分', tone: 'brand' },
  auto_generated: { label: '自动生成', tone: 'success' },
  auto_updated: { label: '自动更新', tone: 'brand' },
  generated: { label: '首次生成', tone: 'success' },
  confirmed: { label: '人工确认', tone: 'success' },
  updated: { label: '人工修改', tone: 'warning' },
}

export function ProfileRevisionTimeline({
  revisions,
  pageSize = 5,
}: {
  revisions: ProfileRevision[]
  pageSize?: number
}) {
  const [page, setPage] = useState(0)

  if (revisions.length === 0) {
    return <EmptyState compact icon={<History />} title="暂无修订记录" />
  }

  const timeline = [...revisions].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )
  const totalPages = Math.max(1, Math.ceil(timeline.length / pageSize))
  const current = Math.min(page, totalPages - 1)
  const visible = timeline.slice(current * pageSize, (current + 1) * pageSize)

  return (
    <div className="flex h-full flex-col">
      <ol className="flex-1 space-y-3">
        {visible.map((item) => {
          const meta = ACTION_META[item.action] ?? { label: item.action, tone: 'neutral' }
          return (
            <li
              key={item.id}
              className="flex gap-3 rounded-xl border border-line bg-white p-3.5"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                <RefreshCw className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="text-caption text-ink-400">
                    {formatDateTime(item.createdAt)}
                  </span>
                </div>
                <p className="mt-1.5 text-caption leading-5 text-ink-600">
                  {item.note || item.action}
                </p>
              </div>
            </li>
          )
        })}
      </ol>

      <div className="mt-3 flex items-center justify-between border-t border-line/70 pt-2">
        <span className="tnum text-[11px] text-ink-400">
          共 {timeline.length} 条 · 第 {current + 1}/{totalPages} 页
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-0.5">
            <IconButton
              label="上一页修订"
              size="sm"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              label="下一页修订"
              size="sm"
              disabled={current >= totalPages - 1}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
        )}
      </div>
    </div>
  )
}
