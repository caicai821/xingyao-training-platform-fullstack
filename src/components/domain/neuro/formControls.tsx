import type { ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, Field, IconButton, Textarea } from '@/components/ui'
import { cn } from '@/lib/utils'

/** 一行一条的列表输入：展示时用换行拼接，提交前由表单页清理空行。 */
export function LinesTextarea({
  label,
  value,
  onChange,
  placeholder,
  hint,
  rows = 2,
  className,
}: {
  label: string
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  hint?: string
  rows?: number
  className?: string
}) {
  return (
    <Field label={label} hint={hint ?? '每行填写一条'} className={className}>
      <Textarea
        value={value.join('\n')}
        onChange={(event) => onChange(event.target.value.split('\n'))}
        placeholder={placeholder}
        rows={rows}
        className="min-h-0"
      />
    </Field>
  )
}

export function SubCard({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('rounded-card border border-line bg-ink-50/35', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line/80 px-4 py-3">
        <div className="min-w-0">
          <div className="text-label font-semibold text-ink-800">{title}</div>
          {description && <p className="mt-0.5 text-caption leading-5 text-ink-500">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </div>
  )
}

export function AddRowButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      icon={<Plus />}
      onClick={onClick}
      className="border-dashed"
    >
      {children}
    </Button>
  )
}

export function RemoveRowButton({
  onClick,
  label = '删除此项',
  disabled,
}: {
  onClick: () => void
  label?: string
  disabled?: boolean
}) {
  return (
    <IconButton
      label={label}
      variant="ghost"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      className="text-ink-400 hover:bg-danger-50 hover:text-danger-500"
    >
      <Trash2 />
    </IconButton>
  )
}

export function FormEmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-tile border border-dashed border-line px-4 py-5 text-center text-caption leading-5 text-ink-400">
      {children}
    </div>
  )
}
