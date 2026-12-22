import { Fragment, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge, IconButton } from '@/components/ui'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 3

export function AnalysisRecordColumn<T extends { id: string }>({
  label,
  items,
  emptyText,
  markerClassName,
  renderItem,
}: {
  label: string
  items: T[]
  emptyText: string
  markerClassName?: string
  renderItem: (item: T) => ReactNode
}) {
  const [selectedPage, setSelectedPage] = useState(0)
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  const page = Math.min(selectedPage, pages - 1)
  const visible = items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  return (
    <section
      aria-label={label}
      className="flex min-w-0 flex-col rounded-card border border-line bg-warm/50 p-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line/80 pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {markerClassName && (
            <span
              aria-hidden="true"
              className={cn('size-1.5 shrink-0 rounded-full', markerClassName)}
            />
          )}
          <h3 className="truncate text-label font-semibold text-ink-800">{label}</h3>
        </div>
        <Badge tone="neutral" className="tnum shrink-0">{items.length}</Badge>
      </div>

      <div className="mt-2 flex-1 space-y-2">
        {visible.length ? (
          visible.map((item) => <Fragment key={item.id}>{renderItem(item)}</Fragment>)
        ) : (
          <div className="flex h-full min-h-24 items-center justify-center rounded-tile border border-dashed border-line/80 px-2 py-6 text-center text-[11px] text-ink-400">
            {emptyText}
          </div>
        )}
      </div>

      {pages > 1 && (
        <div className="mt-2 flex items-center justify-between border-t border-line/70 pt-1.5">
          <span aria-live="polite" className="tnum text-[11px] text-ink-400">
            {page + 1} / {pages}
          </span>
          <div className="flex items-center gap-0.5">
            <IconButton
              label={`${label}上一页`}
              size="sm"
              disabled={page === 0}
              onClick={() => setSelectedPage(page - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              label={`${label}下一页`}
              size="sm"
              disabled={page >= pages - 1}
              onClick={() => setSelectedPage(page + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
        </div>
      )}
    </section>
  )
}
