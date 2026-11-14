import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Target } from 'lucide-react'
import type { Learner, TrainingGoal } from '@/types'
import { EmptyState } from '@/components/ui'
import { cn } from '@/lib/utils'

const DAY = 24 * 60 * 60 * 1000

const statusMeta: Record<
  TrainingGoal['status'],
  { label: string; bar: string; dot: string; dotOnBar: string }
> = {
  planning: {
    label: '规划中',
    bar: 'border border-warning-200 bg-warning-100 text-warning-700',
    dot: 'bg-warning-500',
    dotOnBar: 'bg-warning-500',
  },
  in_progress: {
    label: '进行中',
    bar: 'border border-brand-500 bg-brand-500 text-white',
    dot: 'bg-brand-500',
    dotOnBar: 'bg-white/80',
  },
  completed: {
    label: '已完成',
    bar: 'border border-success-500 bg-success-500 text-white',
    dot: 'bg-success-500',
    dotOnBar: 'bg-white/80',
  },
  archived: {
    label: '已归档',
    bar: 'border border-line-strong bg-ink-100 text-ink-500',
    dot: 'bg-ink-300',
    dotOnBar: 'bg-ink-400',
  },
}

function parseDate(value?: string) {
  if (!value) return null
  const time = new Date(value.length === 10 ? `${value}T00:00:00` : value).getTime()
  return Number.isFinite(time) ? time : null
}

function startOfDay(time: number) {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function monthDay(time: number) {
  const date = new Date(time)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function GoalTimeline({
  goals,
  learners,
  className,
}: {
  goals: TrainingGoal[]
  learners: Learner[]
  className?: string
}) {
  const now = useMemo(() => startOfDay(Date.now()), [])

  const { start, end, ticks } = useMemo(() => {
    const active = goals.filter((goal) => goal.status !== 'archived')
    if (active.length === 0) {
      return { start: now - 30 * DAY, end: now + 30 * DAY, ticks: [] as number[] }
    }
    const starts = active
      .map((goal) => parseDate(goal.createdAt))
      .filter((value): value is number => value !== null)
    const ends = active
      .map((goal) => parseDate(goal.targetDate))
      .filter((value): value is number => value !== null)
    const rangeStart = Math.min(now, ...starts) - 3 * DAY
    let rangeEnd = Math.max(now, ...ends) + 3 * DAY
    rangeEnd = Math.max(rangeEnd, rangeStart + 60 * DAY)
    if (rangeEnd - rangeStart > 90 * DAY) rangeEnd = rangeStart + 90 * DAY
    const span = rangeEnd - rangeStart
    const step = span <= 70 * DAY ? 7 * DAY : 14 * DAY
    const result: number[] = []
    for (let tick = rangeStart + step; tick < rangeEnd; tick += step) result.push(tick)
    result.push(rangeEnd)
    return { start: rangeStart, end: rangeEnd, ticks: result }
  }, [goals, now])

  const lanes = useMemo(() => {
    const active = goals.filter((goal) => goal.status !== 'archived')
    const map = new Map<string, TrainingGoal[]>()
    for (const goal of active) {
      const key = goal.learnerId || '__none__'
      const list = map.get(key)
      if (list) list.push(goal)
      else map.set(key, [goal])
    }
    const ordered = learners
      .filter((learner) => map.has(learner.id))
      .map((learner) => ({
        id: learner.id,
        name: learner.name,
        goals: [...(map.get(learner.id) ?? [])].sort(
          (a, b) => (parseDate(a.createdAt) ?? 0) - (parseDate(b.createdAt) ?? 0),
        ),
      }))
    if (map.has('__none__')) {
      ordered.push({ id: '__none__', name: '未关联学员', goals: map.get('__none__') ?? [] })
    }
    return ordered
  }, [goals, learners])

  const pct = (time: number) => clamp(((time - start) / (end - start)) * 100, 0, 100)
  const todayVisible = now >= start && now <= end

  if (lanes.length === 0) {
    return (
      <EmptyState
        compact
        icon={<Target />}
        title="暂无训练目标"
        description="创建训练目标后，可以在这里按学员查看目标排期与到期时间。"
      />
    )
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-caption text-ink-400">
        {(['planning', 'in_progress', 'completed'] as const).map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <span className={cn('size-2 rounded-full', statusMeta[status].dot)} aria-hidden="true" />
            {statusMeta[status].label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 border-l border-dashed border-ink-300" aria-hidden="true" />
          未设置目标日期
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-brand-600">
          <span className="h-3 border-l border-dashed border-brand-400" aria-hidden="true" />
          今天
        </span>
      </div>

      <div className="scrollbar-none overflow-x-auto pb-1">
        <div className="min-w-[760px]">
          <div className="grid grid-cols-[8.5rem_minmax(0,1fr)]">
            <div />
            <div className="relative h-7 border-b border-line/70">
              {ticks.map((tick, index) => (
                <span
                  key={tick}
                  className={cn(
                    'absolute top-0 text-[0.6875rem] text-ink-300',
                    index === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2',
                  )}
                  style={{ left: `${pct(tick)}%` }}
                >
                  {monthDay(tick)}
                </span>
              ))}
              {todayVisible && (
                <span
                  className="absolute top-4 z-10 -translate-x-1/2 rounded-full bg-brand-600 px-1.5 text-[0.625rem] font-medium leading-4 text-white"
                  style={{ left: `${pct(now)}%` }}
                >
                  今天
                </span>
              )}
            </div>
          </div>

          {lanes.map((lane) => (
            <div
              key={lane.id}
              className="grid grid-cols-[8.5rem_minmax(0,1fr)] border-b border-line/50 last:border-0"
            >
              <div className="sticky left-0 z-20 flex items-center gap-2 border-r border-line/50 bg-white px-3 py-2">
                <span className="size-1.5 shrink-0 rounded-full bg-brand-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-caption font-medium text-ink-700">
                  {lane.name}
                </span>
              </div>
              <div
                className="relative"
                style={{ height: `${Math.max(44, lane.goals.length * 34 + 10)}px` }}
              >
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className="absolute inset-y-0 border-l border-line/50"
                    style={{ left: `${pct(tick)}%` }}
                    aria-hidden="true"
                  />
                ))}
                {todayVisible && (
                  <span
                    className="absolute inset-y-0 z-20 border-l border-dashed border-brand-400/70"
                    style={{ left: `${pct(now)}%` }}
                    aria-hidden="true"
                  />
                )}

                {lane.goals.map((goal, index) => {
                  const goalStart = parseDate(goal.createdAt) ?? now
                  const target = parseDate(goal.targetDate)
                  const goalEnd = target ?? now
                  const left = pct(Math.min(goalStart, goalEnd))
                  const right = pct(Math.max(goalStart, goalEnd))
                  const open = target === null
                  const meta = statusMeta[goal.status]
                  return (
                    <Link
                      key={goal.id}
                      to={lane.id === '__none__' ? '/goals' : `/goals?learner=${lane.id}`}
                      title={`${goal.title} · ${meta.label} · ${monthDay(goalStart)} — ${
                        target ? monthDay(target) : '未设置目标日期'
                      }`}
                      aria-label={`${goal.title}，${meta.label}，${monthDay(goalStart)} 至 ${
                        target ? monthDay(target) : '未设置目标日期'
                      }`}
                      className={cn(
                        'absolute z-10 flex h-[26px] items-center gap-1.5 overflow-hidden rounded-full px-2.5 text-[0.6875rem] font-medium shadow-sm transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
                        meta.bar,
                        open && 'rounded-r-md border-dashed',
                      )}
                      style={{
                        left: `${left}%`,
                        width: `max(${Math.max(right - left, 1.5)}%, 8px)`,
                        top: `${8 + index * 34}px`,
                      }}
                    >
                      <span
                        className={cn('size-1.5 shrink-0 rounded-full', meta.dotOnBar)}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 truncate">{goal.title}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
