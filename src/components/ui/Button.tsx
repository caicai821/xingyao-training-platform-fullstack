import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'soft'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
  iconRight?: ReactNode
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'focus-visible:ring-brand-600/20',
  secondary:
    'border border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-300 hover:bg-brand-100 focus-visible:ring-brand-600/15',
  outline:
    'border border-line-strong bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50 focus-visible:ring-brand-600/15',
  ghost: 'text-ink-600 hover:bg-ink-100 hover:text-ink-800 focus-visible:ring-brand-600/15',
  danger:
    'bg-danger-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-danger-600 focus-visible:ring-danger-500/20 active:bg-danger-700',
  soft: 'bg-ink-100 text-ink-700 hover:bg-ink-200 focus-visible:ring-brand-600/15',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-control px-2.5 text-label',
  md: 'h-9 gap-1.5 rounded-control px-3.5 text-label',
  lg: 'h-10 gap-2 rounded-control px-4 text-sm',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconRight,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      data-variant={variant}
      className={cn(
        'ui-action relative inline-flex select-none items-center justify-center whitespace-nowrap font-semibold focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 disabled:scale-100 disabled:translate-y-0',
        variants[variant],
        sizes[size],
        className,
      )}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...props}
    >
      {icon && (
        <span className="relative flex shrink-0 items-center [&_svg]:size-3.5">
          <span className={cn('motion-swap', loading && 'opacity-0')}>{icon}</span>
          {loading && <Loader2 className="absolute inset-0 animate-spin" />}
        </span>
      )}
      {!icon && loading && <Loader2 className="absolute size-3.5 animate-spin" />}
      {!icon && loading ? <span className="opacity-0">{children}</span> : children}
      {iconRight && (
        <span className={cn('motion-swap flex shrink-0 items-center [&>svg]:size-3.5', loading && 'opacity-0')}>{iconRight}</span>
      )}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  size?: 'sm' | 'md'
  variant?: 'ghost' | 'outline'
}

export function IconButton({
  label,
  size = 'md',
  variant = 'ghost',
  className,
  children,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'ui-action relative inline-flex items-center justify-center rounded-control text-ink-500 focus-visible:ring-[3px] focus-visible:ring-brand-600/15 disabled:pointer-events-none disabled:opacity-40 disabled:scale-100 [&>svg]:size-4',
        size === 'sm' ? 'size-7' : 'size-8',
        variant === 'ghost' ? 'hover:bg-ink-100 hover:text-ink-800' : 'border border-line-strong bg-white hover:bg-ink-50 shadow-xs',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
