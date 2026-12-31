import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export const miniInputClass =
  'h-7 rounded-md border border-line-strong bg-white px-1.5 text-[11px] tabular-nums text-ink-700 outline-none transition-colors placeholder:text-ink-300 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-ink-400'

export function MiniSelect({
  label,
  value,
  defaultValue,
  onChange,
  children,
  className,
  name,
  required,
  ariaLabel,
}: {
  label?: string
  value?: string | number
  defaultValue?: string | number
  onChange?: (value: string) => void
  children: ReactNode
  className?: string
  name?: string
  required?: boolean
  ariaLabel?: string
}) {
  return (
    <label className={cn('inline-flex items-center gap-1.5 text-[11px] text-ink-500', className)}>
      {label && <span className="whitespace-nowrap">{label}</span>}
      <span className="relative inline-flex">
        <select
          name={name}
          required={required}
          aria-label={ariaLabel ?? label}
          {...(value !== undefined
            ? { value, onChange: (event) => onChange?.(event.target.value) }
            : { defaultValue })}
          className="h-7 max-w-full appearance-none truncate rounded-md border border-line-strong bg-white pl-2 pr-6 text-[11px] font-medium text-ink-700 outline-none transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-ink-400"
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 size-3 -translate-y-1/2 text-ink-400" />
      </span>
    </label>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
  ariaLabel,
}: {
  value: T
  options: { value: T; label: string; title?: string }[]
  onChange: (value: T) => void
  className?: string
  ariaLabel?: string
}) {
  return (
    <div
      className={cn(
        'inline-flex items-center rounded-md border border-line-strong bg-warm p-0.5',
        className,
      )}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'h-6 whitespace-nowrap rounded-[5px] px-2 text-[11px] font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
            value === option.value
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-ink-500 hover:text-ink-800',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
