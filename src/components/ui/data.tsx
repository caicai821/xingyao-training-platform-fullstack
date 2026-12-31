import {
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { motionTiming, playMotion, useContentChange, usePresence } from '@/hooks/useMotion'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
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
        'ui-card border',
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
        <div className="flex min-w-0 items-start gap-2.5">
          {icon && (
            <span className="ui-section-icon flex size-8 shrink-0 items-center justify-center rounded-control [&>svg]:size-4">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-ink-900">{title}</h2>
            {description && (
              <p className="mt-0.5 text-caption leading-[18px] text-ink-500">{description}</p>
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
  duration,
  className,
}: {
  value: number | string
  duration?: number
  className?: string
}) {
  // 直接显示真实值，保留符号和精度。仅在更新时提示变化。
  const ref = useContentChange<HTMLSpanElement>(value, duration)
  return <span ref={ref} className={cn('tnum', className)}>{value}</span>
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
  const indicatorRef = useRef<HTMLSpanElement>(null)
  const lastKey = useRef(value)
  const moving = useRef<Animation | undefined>(undefined)
  const keys = JSON.stringify(items.map(item => item.key))
  const hasSelection = items.some(item => item.key === value)

  useLayoutEffect(() => {
    const container = containerRef.current
    const target = tabRefs.current.get(value)
    const indicator = indicatorRef.current
    if (!container || !indicator || !target) return
    const changed = lastKey.current !== value
    lastKey.current = value

    // 按钮和指示器共用滚动坐标系。切换时从当前位置接续，窗口变化时直接对齐。
    const align = (animate: boolean) => {
      const width = target.offsetWidth
      if (!width) return
      const left = target.offsetLeft
      // 窗口变窄时即使按钮自身尺寸未变，也要确保当前项仍在可视区域。
      const viewport = container.clientWidth
      if (left < container.scrollLeft) container.scrollLeft = left
      else if (left + width > container.scrollLeft + viewport) {
        container.scrollLeft = left + width - viewport
      }
      const before = animate ? indicator.getBoundingClientRect() : null
      const next = animate ? target.getBoundingClientRect() : null
      const style = indicator.style
      const top = target.offsetTop + 'px'
      const height = target.offsetHeight + 'px'
      if (!animate && style.left === left + 'px' && style.width === width + 'px'
        && (variant !== 'pill' || (style.top === top && style.height === height))) return
      moving.current?.cancel()
      style.left = left + 'px'
      style.width = width + 'px'
      if (variant === 'pill') {
        style.top = top
        style.height = height
      }
      if (before?.width && next?.width) {
        moving.current = playMotion(indicator, [
          { transform: 'translateX(' + (before.left - next.left) + 'px) scaleX(' + before.width / next.width + ')' },
          { transform: 'none' },
        ], motionTiming().enter)
      }
    }
    align(changed)
    let previousWidth = container.clientWidth
    const observer = new ResizeObserver(() => {
      if (container.clientWidth !== previousWidth) moving.current?.cancel()
      previousWidth = container.clientWidth
      align(false)
    })
    observer.observe(container)
    tabRefs.current.forEach(tab => observer.observe(tab))
    return () => observer.disconnect()
  }, [value, keys, variant])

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
        <span
          ref={indicatorRef} hidden={!hasSelection}
          className="ui-tab-indicator pointer-events-none absolute origin-left rounded-[10px] border border-line bg-surface"
          aria-hidden="true"
        />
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
                ? 'font-medium text-ink-900'
                : 'text-ink-500 hover:text-ink-800',
            )}
          >
            {item.icon}
            {item.label}
            {typeof item.count === 'number' && (
              <span className="tnum text-caption text-ink-400"><AnimatedNumber value={item.count} /></span>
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
      <span
        ref={indicatorRef} hidden={!hasSelection}
        className="pointer-events-none absolute bottom-0 h-0.5 origin-left bg-brand-600"
        aria-hidden="true"
      />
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
              <AnimatedNumber value={item.count} />
            </span>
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

export function TBody({ children, page }: { children: ReactNode; page?: number | string }) {
  const ref = useContentChange<HTMLTableSectionElement>(page)
  return <tbody ref={ref} className="bg-white">{children}</tbody>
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

// 多层弹窗共用滚动锁，退出过程中底层不移位。
let scrollLocks = 0
let previousOverflow = ''
function useDialog<T>(open: boolean, onClose: () => void, content: T) {
  const container = useRef<HTMLElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  useLayoutEffect(() => { close.current = onClose })
  const visible = usePresence(open ? content : null)
  const mounted = visible !== null
  useLayoutEffect(() => {
    if (!mounted) return
    if (scrollLocks++ === 0) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    return () => {
      if (--scrollLocks === 0) document.body.style.overflow = previousOverflow
    }
  }, [mounted])
  useLayoutEffect(() => {
    const panel = container.current
    if (!open || !panel) return
    const previous = document.activeElement
    const isTop = () => Array.from(document.querySelectorAll('[data-open="true"] > [role="dialog"]')).at(-1) === panel
    if (!panel.contains(previous)) panel.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !isTop()) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!event.repeat) close.current()
      }
      if (event.key !== 'Tab') return
      const controls = Array.from(panel.querySelectorAll<HTMLElement>(
        'button, a[href], input, textarea, select, [tabindex], [contenteditable="true"]',
      )).filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0)
      const first = controls[0] ?? panel
      const last = controls.at(-1) ?? panel
      const current = document.activeElement
      if (current === panel || !panel.contains(current) || current === (event.shiftKey ? first : last)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [open])
  return { visible, container, titleId }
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
  const { visible, container, titleId } = useDialog(open, onClose, { title, description, children, footer })
  if (!visible) return null
  const widths = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  }

  return createPortal(
    <div inert={!open} data-open={open} className="motion-overlay fixed inset-0 z-[90] flex items-end justify-center overflow-clip sm:items-center sm:p-6">
      <div className="motion-backdrop absolute inset-0 bg-ink-950/45" onClick={onClose} />
      <div
        ref={node => { container.current = node }}
        tabIndex={-1}
        aria-labelledby={titleId}
        role="dialog"
        aria-modal="true"
        className={cn(
          'motion-dialog relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-panel bg-white shadow-pop sm:rounded-panel',
          widths[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-section font-semibold text-ink-900">{visible.title}</h2>
            {visible.description && (
              <p className="mt-0.5 text-caption leading-[18px] text-ink-400">{visible.description}</p>
            )}
          </div>
          <IconButton label="关闭" size="sm" onClick={onClose} className="-mr-1 -mt-1">
            <X />
          </IconButton>
        </div>
        {visible.children != null && <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">{visible.children}</div>}
        {visible.footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-warm px-5 py-3 sm:px-6">
            {visible.footer}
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
      {null}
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
  const { visible, container, titleId } = useDialog(open, onClose, { title, description, children, footer })
  if (!visible) return null
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }

  return createPortal(
    <div inert={!open} data-open={open} className="motion-overlay fixed inset-0 z-[90] overflow-clip">
      <div className="motion-backdrop absolute inset-0 bg-ink-950/45" onClick={onClose} />
      <aside
        ref={node => { container.current = node }}
        tabIndex={-1}
        aria-labelledby={titleId}
        role="dialog"
        aria-modal="true"
        className={cn(
          'motion-drawer absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-pop',
          widths[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-section font-semibold text-ink-900">{visible.title}</h2>
            {visible.description && (
              <p className="mt-0.5 text-caption leading-[18px] text-ink-400">{visible.description}</p>
            )}
          </div>
          <IconButton label="关闭" size="sm" onClick={onClose} className="-mr-1 -mt-1">
            <X />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{visible.children}</div>
        {visible.footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-warm px-5 py-3">
            {visible.footer}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  )
}
