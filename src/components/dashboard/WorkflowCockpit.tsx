import { useId } from 'react'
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
import { todayLabel } from '@/lib/utils'

export interface WorkflowCounts {
  learner: number
  profile: number
  goal: number
  script: number
  task: number
  asset: number
}

const stages = [
  { key: 'learner', label: '学员档案', unit: '份', icon: Users, to: '/learners', palette: 'jade' },
  { key: 'profile', label: '能力画像', unit: '份', icon: Activity, to: '/profiles', palette: 'mint' },
  { key: 'goal', label: '训练目标', unit: '份', icon: Target, to: '/goals', palette: 'gold' },
  { key: 'script', label: '训练脚本', unit: '份', icon: FileText, to: '/scripts', palette: 'mint' },
  { key: 'task', label: '场景任务', unit: '个', icon: Box, to: '/scenes/tasks', palette: 'jade' },
  { key: 'asset', label: '场景资产', unit: '个', icon: ImageIcon, to: '/assets', palette: 'gold' },
] as const

export function WorkflowCockpit({
  counts,
  hasScript,
  canAddGoal,
  pendingScripts,
  activeTasks,
  generatingTasks,
  unconfirmedProfiles,
}: {
  counts: WorkflowCounts
  hasScript: boolean
  canAddGoal: boolean
  pendingScripts: number
  activeTasks: number
  generatingTasks: number
  unconfirmedProfiles: number
}) {
  const gradientId = useId()
  /**
   * “当前环节”只表示流程里下一步需要推进的环节，与用户正在浏览的页面无关。
   * 六个环节都没有待处理事项时返回 null，不能把最后一个环节（场景资产）兜底标成“当前”。
   */
  const currentKey: (typeof stages)[number]['key'] | null =
    !canAddGoal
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
    nextSteps.push(!canAddGoal ? { label: '新增学员', to: '/learners/new' }
      : !counts.goal ? { label: '新建训练目标', to: '/goals/new' }
      : hasScript ? { label: '用训练脚本生成新场景', to: '/scenes/script' }
      : { label: '按训练目标生成场景描述', to: '/scripts/new' })
  }

  const currentHint =
    currentKey === 'learner'
      ? '先建立第一份学员档案，后续画像、目标与脚本都会关联到它。'
      : currentKey === 'profile'
        ? '可根据近一个月的能力画像生成场景描述。'
        : currentKey === 'goal'
          ? '为学员设置训练目标，脚本生成会围绕目标展开。'
          : currentKey === 'script'
            ? '有训练脚本等待确认，确认后可直接生成 3D 场景。'
            : currentKey === 'task'
              ? '场景任务正在处理，完成后会自动进入场景资产库。'
              : hasScript ? '可以从已确认脚本生成新的 3D 场景。' : '可根据训练目标生成场景描述。'

  return (
    <Card className="workflow-cockpit relative isolate px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.375rem] leading-8 font-bold text-ink-900 sm:text-2xl">训练流程</h2>
          <p className="mt-1 text-caption text-ink-500">{todayLabel()}</p>
        </div>
        {generatingTasks > 0 ? (
          <span className="workflow-status inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-caption font-semibold text-brand-700">
            <span className="size-1.5 rounded-full bg-brand-500" />
            {generatingTasks} 个场景正在生成
          </span>
        ) : currentKey === null ? (
          <span className="workflow-status inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-caption font-medium text-success-600">
            <CheckCircle2 className="size-3.5" />
            六个环节暂无待处理
          </span>
        ) : null}
      </div>

      <ol className="workflow-stages mt-5 grid">
        {stages.map((stage, index) => {
          const Icon = stage.icon
          const current = stage.key === currentKey
          const badge = attention[stage.key]
          const arrowGradient = `${gradientId}-flow-${index}`
          const iconGradient = `${gradientId}-icon-${index}`
          return (
            <li key={stage.key} className="relative min-w-0">
              <Link
                to={stage.to}
                aria-current={current ? 'step' : undefined}
                data-palette={stage.palette}
                data-attention={badge ? badge.tone : undefined}
                className="workflow-stage group relative flex h-full flex-col rounded-card px-3 py-3 sm:px-3.5"
              >
                <span className="flex items-center justify-between gap-1">
                  <span className="workflow-icon flex size-9 shrink-0 items-center justify-center rounded-control">
                    <Icon className="size-[18px]" stroke={`url(#${iconGradient})`} strokeWidth={1.8} aria-hidden="true">
                      <defs>
                        <linearGradient id={iconGradient} x2="100%" y2="100%">
                          <stop stopColor="var(--workflow-icon-from)" />
                          <stop offset="1" stopColor="var(--workflow-icon-to)" />
                        </linearGradient>
                      </defs>
                    </Icon>
                  </span>
                  <span className="tnum flex items-center gap-1.5 text-caption font-semibold tracking-wide text-ink-500">
                    {current && <span className="workflow-current-dot size-1.5 rounded-full" aria-hidden="true" />}
                    {String(index + 1).padStart(2, '0')}
                  </span>
                </span>
                <span className="mt-2.5 text-label font-semibold text-ink-800">{stage.label}</span>
                <span className="flex items-baseline gap-1">
                  <span className="tnum text-[1.625rem] font-bold leading-8 text-ink-900">
                    <AnimatedNumber value={counts[stage.key]} duration={700} />
                  </span>
                  <span className="text-caption text-ink-500">{stage.unit}</span>
                </span>
                <span className="mt-1 min-h-5 text-caption font-semibold leading-5">
                  {badge ? (
                    <span className={badge.tone === 'warning' ? 'text-warning-600' : 'text-brand-700'}>
                      {badge.label}
                    </span>
                  ) : current ? (
                    <span className="text-brand-700">当前环节</span>
                  ) : null}
                </span>
              </Link>
              {index < stages.length - 1 && (
                <span
                  className="workflow-connector pointer-events-none absolute top-1/2 z-10 size-5 -translate-y-1/2 items-center justify-center rounded-full"
                  data-flowing={index === currentStageIndex ? true : undefined}
                  aria-hidden="true"
                >
                  <ChevronRight className="size-3.5" stroke={`url(#${arrowGradient})`} strokeWidth={2.5}>
                    <defs>
                      <linearGradient id={arrowGradient} x2="100%" y2="100%">
                        <stop stopColor="var(--color-starlight-bright)" />
                        <stop offset="1" stopColor="var(--color-chart-brand)" />
                      </linearGradient>
                    </defs>
                  </ChevronRight>
                </span>
              )}
            </li>
          )
        })}
      </ol>

      <div className="workflow-footer mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control px-3 py-2.5 sm:px-4">
        <p className="min-w-0 basis-full text-caption leading-5 text-ink-600 lg:flex-1">
          <span className="mr-2 font-semibold text-brand-800">
            {currentKey === null ? '流程状态' : '当前环节'}
          </span>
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
              <ArrowRight className="size-3 transition-transform motion-safe:group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      </div>
    </Card>
  )
}
