import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn, uid } from '@/lib/utils'

type ToastTone = 'success' | 'error' | 'info' | 'warning'

interface ToastInput {
  title: string
  description?: string
  tone?: ToastTone
}

interface ToastItem extends ToastInput {
  id: string
  tone: ToastTone
  exiting?: boolean
}

interface ToastContextValue {
  toast: (input: ToastInput) => void
  dismiss: (id: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const toneStyles: Record<ToastTone, string> = {
  success: 'border-success-200/80 bg-surface/95 text-ink-900',
  error: 'border-danger-200/80 bg-surface/95 text-ink-900',
  info: 'border-brand-200/80 bg-surface/95 text-ink-900',
  warning: 'border-warning-200/80 bg-surface/95 text-ink-900',
}

const iconStyles: Record<ToastTone, string> = {
  success: 'text-success-500',
  error: 'text-danger-500',
  info: 'text-brand-500',
  warning: 'text-warning-500',
}

const icons = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle,
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const timersRef = useRef<Map<string, number>>(new Map())
  const exitTimersRef = useRef<Map<string, number>>(new Map())

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timersRef.current.delete(id)
    }

    setItems((previous) => {
      const target = previous.find((item) => item.id === id)
      if (!target || target.exiting) return previous
      return previous.map((item) => (item.id === id ? { ...item, exiting: true } : item))
    })

    if (!exitTimersRef.current.has(id)) {
      const exitTimer = window.setTimeout(() => {
        setItems((previous) => previous.filter((item) => item.id !== id))
        exitTimersRef.current.delete(id)
      }, 220)
      exitTimersRef.current.set(id, exitTimer)
    }
  }, [])

  const toast = useCallback(
    (input: ToastInput) => {
      const id = uid('toast')
      const item: ToastItem = { ...input, id, tone: input.tone ?? 'success' }
      setItems((previous) => [...previous, item].slice(-4))
      const timer = window.setTimeout(() => dismiss(id), 4200)
      timersRef.current.set(id, timer)
    },
    [dismiss],
  )

  // 卸载时清理所有未触发的自动关闭定时器，避免泄漏与卸载后 setState。
  useEffect(() => {
    const timers = timersRef.current
    const exitTimers = exitTimersRef.current
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
      exitTimers.forEach((timer) => window.clearTimeout(timer))
      exitTimers.clear()
    }
  }, [])

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-[72px] z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6">
        {items.map((item) => {
          const Icon = icons[item.tone]
          return (
            <div
              key={item.id}
              className={cn(
                'grid w-full max-w-sm transition-[grid-template-rows,opacity,margin] duration-220 ease-out pointer-events-none',
                item.exiting ? 'grid-rows-[0fr] opacity-0 -mb-2' : 'grid-rows-[1fr] opacity-100',
              )}
            >
              <div className="overflow-hidden">
                <div
                  className={cn(
                    'pointer-events-auto flex w-full items-start gap-3 rounded-xl border p-4 shadow-pop backdrop-blur-md transition-all duration-200 ease-out',
                    toneStyles[item.tone],
                    item.exiting
                      ? '-translate-y-2 scale-95 opacity-0 pointer-events-none'
                      : 'translate-y-0 scale-100 opacity-100 animate-fade-up',
                  )}
                  role="status"
                >
                  <Icon className={cn('mt-0.5 size-[1.125rem] shrink-0', iconStyles[item.tone])} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink-900">{item.title}</p>
                    {item.description && (
                      <p className="mt-0.5 text-label leading-5 text-ink-500">{item.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismiss(item.id)}
                    className="rounded-md p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-600"
                    aria-label="关闭提示"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used within ToastProvider')
  return context
}
