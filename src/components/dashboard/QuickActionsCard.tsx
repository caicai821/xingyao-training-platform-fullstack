import { Link } from 'react-router-dom'
import {
  Box,
  ChevronRight,
  FileText,
  History,
  Image as ImageIcon,
  Target,
  UserPlus,
  Zap,
} from 'lucide-react'
import { Card } from '@/components/ui'
import { cn } from '@/lib/utils'

const actions = [
  {
    label: '新增学员档案',
    to: '/learners/new',
    icon: UserPlus,
    tile: 'bg-brand-50 text-brand-600 ring-brand-100/60',
  },
  {
    label: '新建训练脚本',
    to: '/scripts/new',
    icon: FileText,
    tile: 'bg-accent-50 text-accent-600 ring-accent-100/60',
  },
  {
    label: '生成 3D 场景',
    to: '/scenes/text',
    icon: Box,
    tile: 'bg-brand-100 text-brand-700 ring-brand-200/70',
    highlight: true,
  },
  {
    label: '场景资产库',
    to: '/assets',
    icon: ImageIcon,
    tile: 'bg-violet-50 text-violet-600 ring-violet-100/60',
  },
  {
    label: '创建训练目标',
    to: '/goals/new',
    icon: Target,
    tile: 'bg-warning-50 text-warning-500 ring-warning-100/60',
  },
  {
    label: '查看任务记录',
    to: '/records',
    icon: History,
    tile: 'bg-success-50 text-success-600 ring-success-100/60',
  },
]

export function QuickActionsCard({
  compact = false,
  className,
}: {
  compact?: boolean
  className?: string
}) {
  return (
    <Card className={cn('flex h-full flex-col', compact ? 'p-4' : 'p-5 sm:p-6', className)}>
      <div className="flex items-start gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-brand-50 text-brand-600 ring-1 ring-brand-100/60">
          <Zap className="size-4" strokeWidth={1.8} />
        </span>
        <div>
          <h2 className="text-title font-semibold text-ink-900">快捷操作</h2>
          {!compact && (
            <p className="mt-0.5 text-caption leading-5 text-ink-400">
              常用功能入口，助您快速进入业务流程。
            </p>
          )}
        </div>
      </div>

      <div
        className={cn(
          'grid flex-1 auto-rows-fr grid-cols-2',
          compact ? 'mt-3 gap-1.5' : 'mt-4 gap-2',
        )}
      >
        {actions.map((action) => {
          const Icon = action.icon
          return (
            <Link
              key={action.to}
              to={action.to}
              className={cn(
                'group flex items-center rounded-control border transition-colors',
                compact ? 'min-h-10 gap-2 px-2.5 py-2' : 'min-h-12 gap-2.5 px-3 py-2.5',
                action.highlight
                  ? 'border-brand-200 bg-brand-50 hover:border-brand-300'
                  : 'border-line bg-surface hover:border-brand-200 hover:bg-brand-50/25',
              )}
            >
              <span
                className={cn(
                  'flex shrink-0 items-center justify-center rounded-control ring-1 [&>svg]:size-3.5',
                  compact ? 'size-7' : 'size-8',
                  action.tile,
                )}
              >
                <Icon strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1 whitespace-nowrap text-caption font-medium leading-5 text-ink-700 transition group-hover:text-ink-900">
                {action.label}
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
            </Link>
          )
        })}
      </div>
    </Card>
  )
}
