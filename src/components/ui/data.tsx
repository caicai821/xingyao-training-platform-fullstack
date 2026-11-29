import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button, IconButton } from './Button'
import { Input } from './form'

export function Card({
  className,
  children,
  hoverable = false,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { hoverable?: boolean }) {
  return (
    <div
      className={cn(
        'rounded-card border border-line bg-surface shadow-card',
        hoverable && 'card-tactile cursor-pointer',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
  headerClassName,
  icon,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
  headerClassName?: string
  icon?: ReactNode
}) {
  const hasContentPadding = contentClassName
    ?.split(/\s+/)
    .some((token) =>
      /^p(?:[trblxy])?-/.test(token.replace(/^[\w[\]&>:.-]+:/, '').replace(/!$/, '')),
    )
  return (
    <Card className={className}>
      <div className={cn('flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5', headerClassName)}>
        <div className="flex min-w-0 items-start gap-2">
          {icon && (
            <span className="mt-[3px] shrink-0 text-ink-400 [&>svg]:size-4">{icon}</span>
          )}
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-ink-900">{title}</h2>
            {description && (
              <p className="mt-0.5 text-caption leading-[18px] text-ink-400">{description}</p>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center justify-end gap-1.5">{actions}</div>
        )}
      </div>
      <div className={cn(hasContentPadding ? '' : 'p-4 sm:p-5', contentClassName)}>
        {children}
      </div>
    </Card>
  )
}

export function AnimatedNumber({
  value,
  duration = 600,
  className,
}: {
  value: number | string
  duration?: number
  className?: string
}) {
  const str = String(value ?? '').trim()
  const match = str.match(/^([^\d+-]*)([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(.*)$/)

  const prefix = match ? match[1] : ''
  const numRaw = match ? match[2] : ''
  const suffix = match ? match[3] : ''

  const hasCommas = numRaw.includes(',')
  const targetNumber = match ? parseFloat(numRaw.replace(/,/g, '')) : NaN
  const isDecimal = numRaw.includes('.')
  const decimalPlaces = isDecimal ? numRaw.split('.')[1].length : 0

  const [current, setCurrent] = useState<number>(() => (isNaN(targetNumber) ? 0 : 0))
  const currentRef = useRef<number>(0)
  const isFirstMount = useRef(true)

  useEffect(() => {
    if (isNaN(targetNumber)) return

    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCurrent(targetNumber)
      currentRef.current = targetNumber
      return
    }

    const startVal = isFirstMount.current ? 0 : currentRef.current
    isFirstMount.current = false
    const startTime = performance.now()
    let frameId: number

    const tick = (now: number) => {
      const elapsed = now - startTime
      const progress = Math.min(1, elapsed / duration)
      // Ease out cubic
      const ease = 1 - Math.pow(1 - progress, 3)
      const nextVal = startVal + (targetNumber - startVal) * ease
      currentRef.current = nextVal
      setCurrent(nextVal)

      if (progress < 1) {
        frameId = requestAnimationFrame(tick)
      } else {
        currentRef.current = targetNumber
        setCurrent(targetNumber)
      }
    }

    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [targetNumber, duration])

  if (isNaN(targetNumber)) {
    return <span className={className}>{value}</span>
  }

  let formatted = isDecimal ? current.toFixed(decimalPlaces) : Math.round(current).toString()
  if (hasCommas) {
    const parts = formatted.split('.')
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    formatted = parts.join('.')
  }

  return (
    <span className={cn('tnum transition-opacity', className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  )
}

export function StatStrip({
  items,
  className,
}: {
  items: { label: string; value: ReactNode; hint?: string }[]
  className?: string
}) {
  const columns = items.length >= 5 ? 'lg:grid-cols-5' : items.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
  return (
    <Card className={cn('grid grid-cols-2 gap-px overflow-hidden bg-line', columns, className)}>
      {items.map((item, index) => {
        const isNumeric =
          typeof item.value === 'number' || (typeof item.value === 'string' && /^\d/.test(item.value))
        return (
          <div
            key={item.label}
            className={cn(
              'min-w-0 bg-surface px-4 py-3 transition-colors hover:bg-warm/60',
              items.length % 2 === 1 && index === items.length - 1 && 'col-span-2 lg:col-span-1',
            )}
          >
            <p className="text-[11px] leading-4 text-ink-400">{item.label}</p>
            <div className="tnum mt-0.5 text-lg font-semibold leading-6 text-ink-900">
              {isNumeric ? <AnimatedNumber value={item.value as number | string} /> : item.value}
            </div>
            {item.hint && <p className="mt-0.5 truncate text-[11px] leading-4 text-ink-400">{item.hint}</p>}
          </div>
        )
      })}
    </Card>
  )
}

export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}) {
  const tones = ['bg-brand-50 text-brand-700']
  const sizes = {
    xs: 'size-6 text-[11px]',
    sm: 'size-7 text-caption',
    md: 'size-8 text-caption',
    lg: 'size-12 text-label',
    xl: 'size-16 text-lg',
  }
  const hash = Array.from(name).reduce((sum, char) => sum + char.charCodeAt(0), 0)
  const tone = tones[hash % tones.length]
  const initials = /^[\u4e00-\u9fa5]/.test(name) ? name.slice(-2) : name.slice(0, 2).toUpperCase()
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[4px] font-semibold tracking-wide',
        sizes[size],
        tone,
        className,
      )}
      title={name}
    >
      {initials}
    </span>
  )
}

export interface TabItem {
  key: string
  label: string
  count?: number
  icon?: ReactNode
}

export function Tabs({
  items,
  value,
  onChange,
  variant = 'underline',
  className,
}: {
  items: TabItem[]
  value: string
  onChange: (key: string) => void
  variant?: 'underline' | 'pill'
  className?: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const [indicatorStyle, setIndicatorStyle] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)

  const updateIndicator = useCallback(() => {
    const container = containerRef.current
    const target = tabRefs.current.get(value)
    if (!container || !target) return

    const containerRect = container.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()

    if (targetRect.width === 0) return

    setIndicatorStyle({
      left: targetRect.left - containerRect.left + container.scrollLeft,
      top: targetRect.top - containerRect.top + container.scrollTop,
      width: targetRect.width,
      height: targetRect.height,
    })
  }, [value])

  useEffect(() => {
    updateIndicator()
    window.addEventListener('resize', updateIndicator)
    const container = containerRef.current
    if (container) {
      container.addEventListener('scroll', updateIndicator, { passive: true })
    }

    const ro =
      typeof ResizeObserver !== 'undefined' && container
        ? new ResizeObserver(() => {
            updateIndicator()
          })
        : null

    if (ro && container) {
      ro.observe(container)
      const target = tabRefs.current.get(value)
      if (target) ro.observe(target)
    }

    return () => {
      window.removeEventListener('resize', updateIndicator)
      if (container) {
        container.removeEventListener('scroll', updateIndicator)
      }
      ro?.disconnect()
    }
  }, [updateIndicator, items, value])

  if (variant === 'pill') {
    return (
      <div
        ref={containerRef}
        className={cn(
          'relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-control border border-line bg-warm p-0.5 scrollbar-none',
          className,
        )}
        role="tablist"
      >
        {indicatorStyle && (
          <span
            className="pointer-events-none absolute rounded-[4px] border border-line bg-white shadow-xs transition-all duration-200 ease-out"
            style={{
              left: `${indicatorStyle.left}px`,
              top: `${indicatorStyle.top}px`,
              width: `${indicatorStyle.width}px`,
              height: `${indicatorStyle.height}px`,
            }}
            aria-hidden="true"
          />
        )}
        {items.map((item) => (
          <button
            key={item.key}
            ref={(node) => {
              if (node) tabRefs.current.set(item.key, node)
              else tabRefs.current.delete(item.key)
            }}
            type="button"
            role="tab"
            aria-selected={value === item.key}
            onClick={() => onChange(item.key)}
            className={cn(
              'relative z-10 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[4px] px-2.5 text-caption transition-colors',
              value === item.key
                ? indicatorStyle
                  ? 'font-medium text-ink-900'
                  : 'border border-line bg-white font-medium text-ink-900'
                : 'text-ink-500 hover:text-ink-800',
            )}
          >
            {item.icon}
            {item.label}
            {typeof item.count === 'number' && (
              <span className="tnum text-caption text-ink-400">{item.count}</span>
            )}
          </button>
        ))}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={cn('relative flex w-full gap-5 overflow-x-auto border-b border-line scrollbar-none', className)}
      role="tablist"
    >
      {indicatorStyle && (
        <span
          className="pointer-events-none absolute bottom-0 h-0.5 bg-brand-600 transition-all duration-250 ease-out"
          style={{
            left: `${indicatorStyle.left}px`,
            width: `${indicatorStyle.width}px`,
          }}
          aria-hidden="true"
        />
      )}
      {items.map((item) => (
        <button
          key={item.key}
          ref={(node) => {
            if (node) tabRefs.current.set(item.key, node)
            else tabRefs.current.delete(item.key)
          }}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          onClick={() => onChange(item.key)}
          className={cn(
            'relative flex shrink-0 items-center gap-1.5 pb-2.5 text-label transition-colors',
            value === item.key
              ? 'font-medium text-brand-700'
              : 'text-ink-500 hover:text-ink-800',
          )}
        >
          {item.icon}
          {item.label}
          {typeof item.count === 'number' && (
            <span
              className={cn(
                'tnum text-caption',
                value === item.key ? 'text-brand-600' : 'text-ink-400',
              )}
            >
              {item.count}
            </span>
          )}
          {value === item.key && !indicatorStyle && (
            <span className="absolute inset-x-0 -bottom-px h-0.5 bg-brand-600" />
          )}
        </button>
      ))}
    </div>
  )
}

export function SearchInput({
  value,
  onChange,
  placeholder = '搜索',
  className,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}) {
  return (
    <Input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      leading={<Search />}
      trailing={
        value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            className="pointer-events-auto rounded p-0.5 text-ink-400 hover:text-ink-700"
            aria-label="清空搜索"
          >
            <X className="size-3.5" />
          </button>
        ) : null
      }
      className={className}
    />
  )
}

export function DataTable({
  children,
  minWidth = 760,
  className,
}: {
  children: ReactNode
  minWidth?: number
  className?: string
}) {
  return (
    <div className={cn('w-full overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left" style={{ minWidth }}>
        {children}
      </table>
    </div>
  )
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead className="bg-warm">
      <tr className="border-y border-line">{children}</tr>
    </thead>
  )
}

export function TH({
  children,
  className,
}: {
  children?: ReactNode
  className?: string
}) {
  return (
    <th
      className={cn(
        'whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-medium tracking-[0.04em] text-ink-500 sm:px-4',
        className,
      )}
    >
      {children}
    </th>
  )
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="bg-white">{children}</tbody>
}

export function TR({
  children,
  className,
  onClick,
}: {
  children: ReactNode
  className?: string
  onClick?: (event: MouseEvent<HTMLTableRowElement>) => void
}) {
  return (
    <tr
      onClick={onClick}
      className={cn(
        'border-b border-line/70 transition-colors last:border-b-0',
        onClick && 'cursor-pointer hover:bg-warm',
        className,
      )}
    >
      {children}
    </tr>
  )
}

export function TD({
  children,
  className,
  colSpan,
}: {
  children?: ReactNode
  className?: string
  colSpan?: number
}) {
  return (
    <td
      colSpan={colSpan}
      className={cn('px-3 py-2.5 align-middle text-label leading-5 text-ink-600 sm:px-4', className)}
    >
      {children}
    </td>
  )
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
  className,
}: {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
  className?: string
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const pages = useMemo(() => {
    const start = Math.max(1, Math.min(page - 2, totalPages - 4))
    const end = Math.min(totalPages, start + 4)
    const list: number[] = []
    for (let index = start; index <= end; index += 1) list.push(index)
    return list
  }, [page, totalPages])

  if (total === 0) return null
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5',
        className,
      )}
    >
      <p className="text-caption text-ink-400">
        共 <span className="tnum font-medium text-ink-600">{total}</span> 条记录
      </p>
      <div className="flex items-center gap-1">
        <IconButton
          label="上一页"
          size="sm"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft />
        </IconButton>
        {pages.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onChange(item)}
            className={cn(
              'size-7 rounded-[4px] text-caption transition',
              item === page
                ? 'bg-brand-50 font-medium text-brand-700'
                : 'text-ink-500 hover:bg-ink-100',
            )}
          >
            {item}
          </button>
        ))}
        <IconButton
          label="下一页"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight />
        </IconButton>
      </div>
    </div>
  )
}

export function Stepper({
  steps,
  current,
  className,
}: {
  steps: { title: string; description?: string }[]
  current: number
  className?: string
}) {
  return (
    <div className={cn('flex w-full items-start', className)}>
      {steps.map((item, index) => {
        const done = index < current
        const active = index === current
        return (
          <div key={item.title} className="flex min-w-0 flex-1 items-start last:flex-none">
            <div className="flex min-w-0 flex-col items-center text-center sm:flex-row sm:items-start sm:text-left">
              <div
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-full border text-caption font-medium transition',
                  done
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : active
                      ? 'border-brand-500 bg-white text-brand-700 ring-4 ring-brand-500/10'
                      : 'border-line-strong bg-white text-ink-400',
                )}
              >
                {done ? <Check className="size-4" /> : index + 1}
              </div>
              <div className="mt-2 min-w-0 sm:ml-2.5 sm:mt-1">
                <p
                  className={cn(
                    'text-caption font-medium leading-5 sm:text-label',
                    active ? 'text-ink-900' : done ? 'text-ink-700' : 'text-ink-400',
                  )}
                >
                  {item.title}
                </p>
                {item.description && (
                  <p className="mt-0.5 hidden text-caption leading-4 text-ink-400 sm:block">
                    {item.description}
                  </p>
                )}
              </div>
            </div>
            {index < steps.length - 1 && (
              <div className="mx-2 mt-4 h-px flex-1 bg-line sm:mx-4">
                <div
                  className={cn('h-px bg-brand-500 transition-all', done ? 'w-full' : 'w-0')}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function InfoGrid({
  items,
  columns = 3,
  className,
}: {
  items: { label: string; value: ReactNode; icon?: ReactNode }[]
  columns?: 2 | 3 | 4
  className?: string
}) {
  const grid = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-2 lg:grid-cols-3',
    4: 'sm:grid-cols-2 lg:grid-cols-4',
  }
  return (
    <dl className={cn('grid grid-cols-1 gap-x-8 gap-y-5', grid[columns], className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-caption text-ink-400">
            {item.icon && <span className="[&>svg]:size-3.5">{item.icon}</span>}
            {item.label}
          </dt>
          <dd className="mt-1 break-words text-label leading-6 text-ink-800">
            {item.value || <span className="text-ink-300">—</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function useTransitionMount(open: boolean, duration = 220) {
  const [mounted, setMounted] = useState(open)
  const [active, setActive] = useState(false)

  useEffect(() => {
    let timer: number
    let frame1: number
    let frame2: number
    if (open) {
      setMounted(true)
      frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => {
          setActive(true)
        })
      })
      return () => {
        cancelAnimationFrame(frame1)
        cancelAnimationFrame(frame2)
      }
    } else {
      setActive(false)
      timer = window.setTimeout(() => {
        setMounted(false)
      }, duration)
      return () => window.clearTimeout(timer)
    }
  }, [open, duration])

  return { mounted, active }
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  const { mounted, active } = useTransitionMount(open, 200)

  useEffect(() => {
    if (!mounted) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previous
    }
  }, [mounted, onClose])

  if (!mounted) return null
  const widths = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  }

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-6',
        !active && 'pointer-events-none',
      )}
    >
      <div
        className={cn(
          'absolute inset-0 bg-ink-950/45 backdrop-blur-md transition-opacity duration-200 ease-out',
          active ? 'opacity-100' : 'opacity-0',
        )}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-panel bg-white shadow-pop transition-all duration-200 ease-out sm:rounded-panel',
          widths[size],
          active
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 translate-y-4 sm:translate-y-2 scale-95',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-section font-semibold text-ink-900">{title}</h2>
            {description && (
              <p className="mt-0.5 text-caption leading-[18px] text-ink-400">{description}</p>
            )}
          </div>
          <IconButton label="关闭" size="sm" onClick={onClose} className="-mr-1 -mt-1">
            <X />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-warm px-5 py-3 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  tone = 'primary',
  loading = false,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
  loading?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="rounded-lg bg-ink-50 px-4 py-3 text-caption leading-6 text-ink-500">
        请确认该操作。确认后将立即生效，并可在相关记录中查看结果。
      </div>
    </Modal>
  )
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}) {
  const { mounted, active } = useTransitionMount(open, 220)

  useEffect(() => {
    if (!mounted) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previous
    }
  }, [mounted, onClose])

  if (!mounted) return null
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }

  return createPortal(
    <div className={cn('fixed inset-0 z-[90]', !active && 'pointer-events-none')}>
      <div
        className={cn(
          'absolute inset-0 bg-ink-950/45 backdrop-blur-md transition-opacity duration-220 ease-out',
          active ? 'opacity-100' : 'opacity-0',
        )}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        className={cn(
          'absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-pop transition-all duration-220 ease-out',
          widths[size],
          active ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-90',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-section font-semibold text-ink-900">{title}</h2>
            {description && (
              <p className="mt-0.5 text-caption leading-[18px] text-ink-400">{description}</p>
            )}
          </div>
          <IconButton label="关闭" size="sm" onClick={onClose} className="-mr-1 -mt-1">
            <X />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-warm px-5 py-3">
            {footer}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  )
}
