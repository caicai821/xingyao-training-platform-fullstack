import type { ReactNode } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2 } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { cn } from '@/lib/utils'

type Tone = 'neutral' | 'brand' | 'accent' | 'success' | 'warning' | 'danger'

const badgeTones: Record<Tone, string> = {
  neutral: 'bg-ink-100 text-ink-600',
  brand: 'bg-brand-50 text-brand-700',
  accent: 'bg-accent-50 text-accent-700',
  success: 'bg-success-50 text-success-600',
  warning: 'bg-warning-50 text-warning-600',
  danger: 'bg-danger-50 text-danger-500',
}

const dotTones: Record<Tone, string> = {
  neutral: 'bg-ink-400',
  brand: 'bg-brand-500',
  accent: 'bg-accent-500',
  success: 'bg-success-500',
  warning: 'bg-warning-500',
  danger: 'bg-danger-500',
}

export function Badge({
  tone = 'neutral',
  dot = false,
  className,
  children,
}: {
  tone?: Tone
  dot?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] px-1.5 text-[11px] font-medium leading-[18px]',
        badgeTones[tone],
        className,
      )}
    >
      {dot && <span className={cn('size-1.5 rounded-full', dotTones[tone])} />}
      {children}
    </span>
  )
}

export function DemoBadge({ label = '示例' }: { label?: string }) {
  const { settings } = useAppData()
  if (!settings.showDemoBadge) return null
  return (
    <Badge tone="neutral">
      {label}
    </Badge>
  )
}

export function ProgressBar({
  value,
  tone = 'brand',
  size = 'md',
  animated = false,
  className,
}: {
  value: number
  tone?: 'brand' | 'success' | 'warning' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  animated?: boolean
  className?: string
}) {
  const tones = {
    brand: 'bg-brand-500',
    success: 'bg-success-500',
    warning: 'bg-warning-500',
    danger: 'bg-danger-500',
  }
  const heights = { sm: 'h-1', md: 'h-1.5', lg: 'h-2' }
  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-ink-100/80', heights[size], className)}>
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-700 ease-out',
          tones[tone],
          animated && 'animate-pulse-soft',
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  )
}

export function Alert({
  tone = 'info',
  title,
  description,
  action,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger'
  title: string
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  const styles = {
    info: 'border-brand-100 bg-brand-50/60 text-brand-700',
    success: 'border-success-100 bg-success-50/60 text-success-600',
    warning: 'border-warning-100 bg-warning-50/70 text-warning-600',
    danger: 'border-danger-100 bg-danger-50/70 text-danger-500',
  }
  const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: AlertCircle }
  const Icon = icons[tone]
  return (
    <div className={cn('flex items-start gap-3 rounded-card border px-4 py-3', styles[tone], className)}>
      <Icon className="mt-0.5 size-[1.125rem] shrink-0" />
      <div className="min-w-0 flex-1 text-ink-700">
        <p className="text-label font-medium">{title}</p>
        {description && (
          <div className="mt-1 text-caption leading-5 text-ink-500">{description}</div>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  compact?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'px-4 py-10' : 'px-6 py-16',
        className,
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-card bg-brand-50 text-brand-500 [&>svg]:size-[18px]">
        {icon ?? <Info className="size-5" />}
      </div>
      <p className="mt-3 text-label font-medium text-ink-800">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-caption leading-[18px] text-ink-400">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Skeleton({
  className,
  variant = 'rectangular',
  shimmer = true,
}: {
  className?: string
  variant?: 'text' | 'circular' | 'rectangular'
  shimmer?: boolean
}) {
  const rounded = variant === 'circular' ? 'rounded-full' : variant === 'text' ? 'rounded' : 'rounded-md'
  return (
    <div
      className={cn(
        'overflow-hidden bg-ink-100/80',
        rounded,
        shimmer && 'shimmer-skeleton',
        className,
      )}
      aria-hidden="true"
    />
  )
}

export function SkeletonText({
  lines = 2,
  className,
}: {
  lines?: number
  className?: string
}) {
  return (
    <div className={cn('space-y-2', className)} aria-hidden="true">
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          variant="text"
          className={cn('h-3.5', index === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full')}
        />
      ))}
    </div>
  )
}

export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div
      className={cn('rounded-card border border-line bg-surface p-4 space-y-3', className)}
      aria-hidden="true"
    >
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton variant="circular" className="size-6" />
      </div>
      <SkeletonText lines={2} />
    </div>
  )
}

export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('animate-fade-in space-y-6', className)} aria-hidden="true">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-control" />
          <Skeleton className="h-8 w-28 rounded-control" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <SkeletonCard key={index} className="h-24 p-3" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <SkeletonCard className="h-64" />
          <SkeletonCard className="h-48" />
        </div>
        <div className="space-y-4">
          <SkeletonCard className="h-48" />
          <SkeletonCard className="h-64" />
        </div>
      </div>
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-caption text-ink-400">
      <Loader2 className="size-4 animate-spin text-brand-500" />
      {label}
    </div>
  )
}
