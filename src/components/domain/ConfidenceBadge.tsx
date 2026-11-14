import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { Badge } from '@/components/ui/feedback'
import { cn } from '@/lib/utils'

/**
 * 置信度 / 证据不足 / 多源冲突标记。
 * 低置信（< 0.4）使用虚线边框 + 警告色，便于在融合预览与证据列表中快速识别。
 */
export function ConfidenceBadge({
  confidence,
  insufficient = false,
  conflict = false,
  compact = false,
  className,
}: {
  confidence?: number
  insufficient?: boolean
  conflict?: boolean
  compact?: boolean
  className?: string
}) {
  if (insufficient) {
    return (
      <Badge tone="warning" className={cn('border-dashed', className)}>
        <AlertCircle className="size-3" />
        {compact ? '证据不足' : '证据不足 · 待补充'}
      </Badge>
    )
  }
  if (conflict) {
    return (
      <Badge tone="danger" className={className}>
        <AlertTriangle className="size-3" />
        {compact ? '冲突' : '多源冲突 · 已向人工分回归'}
      </Badge>
    )
  }

  const value = confidence ?? 0
  const low = value < 0.4
  const medium = value < 0.65
  const tone = low ? 'danger' : medium ? 'warning' : 'success'
  const Icon = low ? Info : CheckCircle2
  return (
    <Badge tone={tone} className={cn(low && 'border-dashed', className)}>
      <Icon className="size-3" />
      {compact ? `${Math.round(value * 100)}%` : `置信度 ${value.toFixed(2)}`}
    </Badge>
  )
}
