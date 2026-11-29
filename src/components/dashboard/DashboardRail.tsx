import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, History, ListChecks } from 'lucide-react'
import type { Activity, ActivityType, SceneTask, TrainingScript } from '@/types'
import { AnimatedNumber, Badge, EmptyState, SectionCard } from '@/components/ui'
import { TASK_STATUS_LABELS } from '@/lib/constants'
import { cn, relativeTime } from '@/lib/utils'

const activityDots: Record<ActivityType, string> = {
  learner: 'bg-brand-400',
  assessment: 'bg-accent-400',
  profile: 'bg-brand-500',
  goal: 'bg-warning-500',
  script: 'bg-violet-500',
  task: 'bg-brand-300',
  asset: 'bg-success-500',
}

function TodoGroup({
  label,
  to,
  count,
  children,
}: {
  label: string
  to: string
  count: number
  children: ReactNode
}) {
  return (
    <div className="border-b border-line/60 px-4 py-3 last:border-0 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-caption font-medium text-ink-500">
          {label}
          <span className="tnum ml-1.5 text-ink-300">
            <AnimatedNumber value={count} />
          </span>
        </p>
        <Link
          to={to}
          className="inline-flex items-center gap-1 text-caption text-brand-600 transition hover:text-brand-700"
        >
          全部
          <ArrowRight className="size-3" />
        </Link>
      </div>
      <ul className="mt-1.5 space-y-0.5">{children}</ul>
    </div>
  )
}

export function DashboardRail({
  pendingScripts,
  activeTasks,
  activities,
}: {
  pendingScripts: TrainingScript[]
  activeTasks: SceneTask[]
  activities: Activity[]
}) {
  const todoTotal = pendingScripts.length + activeTasks.length

  return (
    <div className="space-y-4">
      <SectionCard
        title="今日待办"
        description={todoTotal ? `共 ${todoTotal} 项待处理` : '今天没有积压事项'}
        icon={<ListChecks />}
        actions={
          <Badge tone="brand">
            <AnimatedNumber value={todoTotal} />
          </Badge>
        }
        contentClassName="p-0"
      >
        {todoTotal === 0 ? (
          <EmptyState
            compact
            icon={<CheckCircle2 />}
            title="暂无待办事项"
            description="待确认脚本与进行中的场景任务会显示在这里。"
          />
        ) : (
          <>
            {pendingScripts.length > 0 && (
              <TodoGroup label="待确认脚本" to="/scripts" count={pendingScripts.length}>
                {pendingScripts.slice(0, 3).map((script) => (
                  <li key={script.id}>
                    <Link
                      to={`/scripts/${script.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg px-1 py-1.5 text-caption transition hover:bg-brand-50/40"
                    >
                      <span className="min-w-0 truncate text-ink-700">{script.name}</span>
                      <span className="shrink-0 text-ink-400">待确认</span>
                    </Link>
                  </li>
                ))}
              </TodoGroup>
            )}
            {activeTasks.length > 0 && (
              <TodoGroup label="进行中的场景任务" to="/scenes/tasks" count={activeTasks.length}>
                {activeTasks.slice(0, 3).map((task) => (
                  <li key={task.id}>
                    <Link
                      to={`/scenes/tasks/${task.id}`}
                      className="flex items-center justify-between gap-2 rounded-lg px-1 py-1.5 text-caption transition hover:bg-brand-50/40"
                    >
                      <span className="min-w-0 truncate text-ink-700">{task.sceneName}</span>
                      <span className="shrink-0 text-ink-400">
                        {TASK_STATUS_LABELS[task.status]}
                      </span>
                    </Link>
                  </li>
                ))}
              </TodoGroup>
            )}
          </>
        )}
      </SectionCard>

      <SectionCard
        title="最近操作"
        icon={<History />}
        actions={
          <Link
            to="/records"
            className="text-caption font-medium text-brand-600 hover:text-brand-700"
          >
            查看记录
          </Link>
        }
        contentClassName="px-4 py-4 sm:px-5"
      >
        {activities.length === 0 ? (
          <p className="py-4 text-center text-caption text-ink-400">暂无操作记录</p>
        ) : (
          activities.map((activity, index) => {
            const content = (
              <>
                <span className="relative z-10 mt-1 flex size-2 shrink-0 rounded-full ring-4 ring-white">
                  <span className={cn('size-2 rounded-full', activityDots[activity.type])} />
                </span>
                <span className="min-w-0 flex-1 pb-3">
                  <span className="block text-caption font-medium text-ink-700">
                    {activity.title}
                  </span>
                  <span className="mt-0.5 block truncate text-caption text-ink-400">
                    {activity.detail}
                  </span>
                  <span className="mt-0.5 block text-caption text-ink-300">
                    {relativeTime(activity.at)}
                  </span>
                </span>
              </>
            )
            return (
              <div key={activity.id} className="relative flex gap-3">
                {index < activities.length - 1 && (
                  <span className="absolute left-[3.5px] top-3 h-full w-px bg-line/70" />
                )}
                {activity.link ? (
                  <Link
                    to={activity.link}
                    className="flex min-w-0 flex-1 items-start gap-3 rounded-lg transition hover:bg-ink-50/60"
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex min-w-0 flex-1 items-start gap-3">{content}</div>
                )}
              </div>
            )
          })
        )}
      </SectionCard>
    </div>
  )
}
