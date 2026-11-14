import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { Sparkline, type SparklineTone } from '@/components/charts'
import { cn } from '@/lib/utils'

export interface MetricTile {
  key: string
  label: string
  value: number
  unit: string
  caption: string
  to: string
  tone: SparklineTone
  sparkValues: number[]
  sparkLabel: string
}

export function DashboardMetricTiles({ items }: { items: MetricTile[] }) {
  return (
    <div className="grid grid-cols-2 gap-3.5">
      {items.map((item) => (
        <Link
          key={item.key}
          to={item.to}
          className="group flex min-w-0 flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-card transition-colors hover:border-brand-200"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 truncate text-caption text-ink-400">{item.label}</p>
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink-300 transition group-hover:border-brand-200 group-hover:bg-brand-50 group-hover:text-brand-600">
              <ChevronRight className="size-3" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="flex min-w-0 items-baseline gap-1">
              <span className="tnum text-2xl font-semibold leading-7 tracking-[-0.02em] text-ink-900">
                {item.value}
              </span>
              <span className="text-caption text-ink-400">{item.unit}</span>
            </p>
            <Sparkline
              values={item.sparkValues}
              tone={item.tone}
              ariaLabel={item.sparkLabel}
              className={cn('h-7 w-14 shrink-0')}
            />
          </div>
          <p className="truncate text-caption text-ink-400">{item.caption}</p>
        </Link>
      ))}
    </div>
  )
}
