import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Target,
  Users,
} from 'lucide-react'
import { AnimatedNumber, Card } from '@/components/ui'
import { cn, todayLabel } from '@/lib/utils'

export interface WorkflowCounts {
  learner: number
  profile: number
  goal: number
  script: number
  task: number
  asset: number
}

const stages = [
  { key: 'learner', label: '学员档案', unit: '份', icon: Users, to: '/learners' },
  { key: 'profile', label: '能力画像', unit: '份', icon: Activity, to: '/profiles' },
  { key: 'goal', label: '训练目标', unit: '份', icon: Target, to: '/goals' },
  { key: 'script', label: '训练脚本', unit: '份', icon: FileText, to: '/scripts' },
  { key: 'task', label: '场景任务', unit: '个', icon: Box, to: '/scenes/tasks' },
  { key: 'asset', label: '场景资产', unit: '个', icon: ImageIcon, to: '/assets' },
] as const

export function WorkflowCockpit({
  counts,
  pendingScripts,
  activeTasks,
  generatingTasks,
  unconfirmedProfiles,
}: {
  counts: WorkflowCounts
  pendingScripts: number
  activeTasks: number
  generatingTasks: number
  unconfirmedProfiles: number
}) {
  /**
   * “当前环节”只表示流程里下一步需要推进的环节，与用户正在浏览的页面无关。
   * 六个环节都没有待处理事项时返回 null，不能把最后一个环节（场景资产）兜底标成“当前”。
   */
  const currentKey: (typeof stages)[number]['key'] | null =
    counts.learner === 0
      ? 'learner'
      : unconfirmedProfiles > 0
        ? 'profile'
        : counts.goal === 0
          ? 'goal'
          : pendingScripts > 0
            ? 'script'
            : activeTasks > 0
              ? 'task'
              : null

  const currentStageIndex = currentKey ? stages.findIndex((s) => s.key === currentKey) : -1

  const attention: Partial<
    Record<(typeof stages)[number]['key'], { label: string; tone: 'warning' | 'brand' }>
  > = {
    script: pendingScripts > 0 ? { label: `待确认 ${pendingScripts}`, tone: 'warning' } : undefined,
    task: activeTasks > 0 ? { label: `${activeTasks} 进行中`, tone: 'brand' } : undefined,
    profile:
      unconfirmedProfiles > 0 ? { label: `待确认 ${unconfirmedProfiles}`, tone: 'warning' } : undefined,
  }

  const nextSteps = [
    unconfirmedProfiles > 0 ? { label: `${unconfirmedProfiles} 份画像待确认`, to: '/profiles' } : null,
    pendingScripts > 0 ? { label: `${pendingScripts} 份脚本待确认`, to: '/scripts' } : null,
    activeTasks > 0 ? { label: `${activeTasks} 个场景任务处理中`, to: '/scenes/tasks' } : null,
  ]
    .filter((item): item is { label: string; to: string } => item !== null)
    .slice(0, 2)

  if (nextSteps.length === 0) {
    nextSteps.push({ label: '用训练脚本生成新场景', to: '/scenes/script' })
  }

  const currentHint =
    currentKey === 'learner'
      ? '先建立第一份学员档案，后续画像、目标与脚本都会关联到它。'
      : currentKey === 'profile'
        ? '确认能力画像后再生成脚本，训练目标与场景才不会脱节。'
        : currentKey === 'goal'
          ? '为学员设置训练目标，脚本生成会围绕目标展开。'
          : currentKey === 'script'
            ? '有训练脚本等待确认，确认后可直接生成 3D 场景。'
            : currentKey === 'task'
              ? '场景任务正在处理，完成后会自动进入场景资产库。'
              : '流程已就绪，可以从训练脚本生成新的 3D 场景。'

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3.5 pt-4">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-[0.06em] text-ink-400">
            训练流程 · {todayLabel()}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-ink-900">从档案到场景资产</h2>
          <p className="mt-0.5 text-caption leading-[18px] text-ink-500">
            六个环节的数据与待处理事项；带“当前环节”的是建议优先推进的一步。
          </p>
        </div>
        {generatingTasks > 0 ? (
          <span className="inline-flex items-center gap-1.5 text-caption text-brand-700">
            <span className="size-1.5 animate-pulse-soft rounded-full bg-brand-600" />
            {generatingTasks} 个场景正在生成
          </span>
        ) : currentKey === null ? (
          <span className="inline-flex items-center gap-1.5 text-caption text-success-600">
            <CheckCircle2 className="size-3.5" />
            六个环节暂无待处理
          </span>
        ) : null}
      </div>

      <div className="relative grid grid-cols-2 gap-px border-y border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
        {stages.map((stage, index) => {
          const Icon = stage.icon
          const current = stage.key === currentKey
          const badge = attention[stage.key]
          const isPast = currentStageIndex !== -1 && index < currentStageIndex
          return (
            <Link
              key={stage.key}
              to={stage.to}
              aria-current={current ? 'step' : undefined}
              className={cn(
                'group relative bg-surface px-4 py-3 transition-all hover:bg-warm hover:z-30 card-tactile',
                current && 'bg-brand-50/70 animate-stage-glow z-10',
              )}
            >
              {current ? (
                <span
                  className="absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-brand-600 via-sky-400 to-brand-600 shadow-[0_0_8px_rgba(37,73,108,0.45)]"
                  aria-hidden="true"
                />
              ) : isPast ? (
                <span
                  className="absolute inset-x-0 top-0 h-0.5 bg-brand-300"
                  aria-hidden="true"
                />
              ) : null}

              {/* 流动连接导引箭头（桌面端阶段之间） */}
              {index < stages.length - 1 && (
                <span
                  className="pointer-events-none absolute -right-2.5 top-1/2 z-20 hidden -translate-y-1/2 items-center lg:flex"
                  aria-hidden="true"
                >
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full border bg-surface/95 text-ink-300 shadow-xs transition-colors',
                      isPast
                        ? 'border-brand-200 text-brand-600 bg-brand-50/90'
                        : current
                          ? 'border-brand-400 text-brand-600 shadow-[0_0_8px_rgba(37,73,108,0.25)]'
                          : 'border-line text-ink-300',
                    )}
                  >
                    <ChevronRight
                      className={cn(
                        'size-3.5',
                        index <= (currentStageIndex === -1 ? stages.length : currentStageIndex) &&
                          'animate-flow-pulse',
                      )}
                    />
                  </span>
                </span>
              )}

              <span className="flex items-center justify-between gap-2">
                <span className="tnum text-[11px] text-ink-300">
                  {String(index + 1).padStart(2, '0')}
                </span>
                {badge ? (
                  <span
                    className={cn(
                      'text-[11px] font-medium leading-4',
                      badge.tone === 'warning' ? 'text-warning-600' : 'text-brand-600',
                    )}
                  >
                    {badge.label}
                  </span>
                ) : current ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800 shadow-xs">
                    <span className="size-1.5 rounded-full bg-brand-600 animate-pulse" />
                    当前环节
                  </span>
                ) : null}
              </span>
              <span className="mt-2 flex items-center gap-2 text-caption text-ink-500">
                {current ? (
                  <span className="relative flex size-5 items-center justify-center rounded-full bg-brand-100 text-brand-700">
                    <span className="absolute inset-0 rounded-full bg-brand-500/25 animate-ping" />
                    <Icon className="relative size-3 text-brand-700" />
                  </span>
                ) : (
                  <Icon className="size-3.5 text-ink-400" />
                )}
                {stage.label}
              </span>
              <span className="mt-0.5 flex items-baseline gap-1">
                <span className="tnum text-[22px] font-semibold leading-7 text-ink-900">
                  <AnimatedNumber value={counts[stage.key]} duration={700} />
                </span>
                <span className="text-[11px] text-ink-400">{stage.unit}</span>
              </span>
            </Link>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
        <p className="min-w-0 flex-1 text-caption leading-[18px] text-ink-500">
          <span className="font-medium text-ink-700">
            {currentKey === null ? '流程状态' : '当前环节'}
          </span>
          <span className="mx-1.5 text-ink-300">·</span>
          {currentHint}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {nextSteps.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group inline-flex items-center gap-1 text-caption font-medium text-brand-700 hover:text-brand-800"
            >
              {item.label}
              <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      </div>
    </Card>
  )
}
