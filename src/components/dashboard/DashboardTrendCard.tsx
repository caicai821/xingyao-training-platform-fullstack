import { useMemo, useState } from 'react'
import { TrendingUp } from 'lucide-react'
import { AnimatedNumber, SectionCard, Tabs } from '@/components/ui'
import { MultiTrendChart, type MultiTrendSeries } from '@/components/charts'
import { dailySeries, weeklySeries } from '@/lib/metrics'
import { cn } from '@/lib/utils'

const DAY = 24 * 60 * 60 * 1000

function monthDay(date: Date) {
  return `${date.getMonth() + 1}/${date.getDate()}`
}

function buildLabels(range: '14d' | '8w', now: number) {
  if (range === '14d') {
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    return Array.from({ length: 14 }, (_, index) =>
      monthDay(new Date(today.getTime() - (13 - index) * DAY)),
    )
  }
  return Array.from({ length: 8 }, (_, index) =>
    monthDay(new Date(now - (7 - index) * 7 * DAY)),
  )
}

const dotTones: Record<MultiTrendSeries['tone'], string> = {
  brand: 'bg-[var(--color-chart-brand)]',
  accent: 'bg-[var(--color-chart-accent)]',
  amber: 'bg-[var(--color-chart-warning)]',
  violet: 'bg-violet-500',
}

export function DashboardTrendCard({
  learners,
  scripts,
  tasks,
}: {
  learners: { createdAt: string }[]
  scripts: { createdAt: string }[]
  tasks: { createdAt: string }[]
}) {
  const [range, setRange] = useState<'14d' | '8w'>('14d')
  const now = useMemo(() => Date.now(), [])

  const labels = useMemo(() => buildLabels(range, now), [now, range])
  const series = useMemo<MultiTrendSeries[]>(() => {
    const build = (items: { createdAt: string }[]) => {
      const dates = items.map((item) => item.createdAt)
      return range === '14d' ? dailySeries(dates, 14, now) : weeklySeries(dates, 8, now)
    }
    return [
      { key: 'learner', label: '新增学员', tone: 'brand', values: build(learners) },
      { key: 'script', label: '训练脚本', tone: 'amber', values: build(scripts) },
      { key: 'task', label: '场景任务', tone: 'accent', values: build(tasks) },
    ]
  }, [learners, now, range, scripts, tasks])

  return (
    <SectionCard
      title="训练趋势"
      description="按创建时间统计新增学员、训练脚本与场景任务。"
      icon={<TrendingUp />}
      actions={
        <Tabs
          items={[
            { key: '14d', label: '近 14 天' },
            { key: '8w', label: '近 8 周' },
          ]}
          value={range}
          onChange={(next) => setRange(next === '8w' ? '8w' : '14d')}
          variant="pill"
        />
      }
      contentClassName="p-0"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/70 px-4 py-3 sm:px-5">
        {series.map((item) => {
          const total = item.values.reduce((sum, value) => sum + value, 0)
          const previous = item.values[item.values.length - 2] ?? 0
          const latest = item.values[item.values.length - 1] ?? 0
          const delta = latest - previous
          return (
            <span
              key={item.key}
              className="trend-legend inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-caption text-ink-600"
            >
              <span className={cn('size-2 rounded-full', dotTones[item.tone])} aria-hidden="true" />
              {item.label}
              <span className="tnum font-medium text-ink-800">
                <AnimatedNumber value={total} />
              </span>
              {delta !== 0 && (
                <span
                  className={cn(
                    'tnum text-[0.6875rem] font-medium',
                    delta > 0 ? 'text-success-600' : 'text-danger-500',
                  )}
                >
                  {delta > 0 ? '+' : ''}
                  {delta}
                </span>
              )}
            </span>
          )
        })}
        <span className="text-caption text-ink-500 sm:ml-auto">周期内总量 · 较上期</span>
      </div>
      <div className="px-2 pb-3 pt-3 sm:px-4">
        <MultiTrendChart
          key={range}
          labels={labels}
          series={series}
          height={210}
          ariaLabel={`${range === '14d' ? '近 14 天' : '近 8 周'}新增学员、训练脚本与场景任务趋势`}
        />
      </div>
    </SectionCard>
  )
}
