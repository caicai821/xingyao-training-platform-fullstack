import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motionReduced, motionTiming, playMotion } from '@/hooks/useMotion'
import { Outlet, useLocation } from 'react-router-dom'
import { ChevronsLeft, RefreshCw } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useTheme } from '@/context/ThemeContext'
import { BrandMark } from '@/components/brand/BrandMark'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { Alert, PageSkeleton } from '@/components/ui/feedback'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/Button'

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem('xingyao.sidebar.collapsed') === '1'
  } catch {
    return false
  }
}

export function AppLayout() {
  const { loading, initialized, error, retryFailed, unavailable } = useAppData()
  const location = useLocation()
  const { theme, palette, setTheme, setPalette } = useTheme()
  const [mobileNav, setMobileNav] = useState<'unopened' | 'open' | 'closed'>('unopened')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)
  const main = useRef<HTMLElement>(null)
  const previous = useRef<{ target: HTMLElement; left: number } | null>(null)
  const toggleSidebar = () => {
    const node = main.current
    if (node && !motionReduced()) {
      // 超长表格整页平移会导致浏览器每帧计算溢出边界，只移动可见页头。
      const target = node.offsetHeight > window.innerHeight * 3
        ? node.querySelector<HTMLElement>('.workspace-page-header, .studio-hero')
        : node
      const rect = target?.getBoundingClientRect()
      if (target && rect && rect.bottom > 0) previous.current = { target, left: rect.left }
    }
    setSidebarCollapsed(value => !value)
  }

  useLayoutEffect(() => {
    const from = previous.current
    previous.current = null
    if (!from || !from.target.isConnected) return
    // 宽度只变一次。快速反向时从上一帧的可见位置继续，缩放窗口时立即结束。
    const { target, left } = from
    const dx = left - target.getBoundingClientRect().left
    if (!dx) return
    const animation = playMotion(target, [{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], motionTiming().panel)
    const finish = () => animation?.cancel()
    window.addEventListener('resize', finish)
    return () => {
      window.removeEventListener('resize', finish)
      finish()
    }
  }, [sidebarCollapsed])

  const sidebarLabel = sidebarCollapsed ? '展开侧栏' : '收起侧栏'
  const mobileOpen = mobileNav === 'open'
  const closeMobile = () => setMobileNav('closed')

  useEffect(() => {
    setMobileNav((current) => (current === 'open' ? 'closed' : current))
  }, [location.pathname])

  useEffect(() => {
    try {
      window.localStorage.setItem('xingyao.sidebar.collapsed', sidebarCollapsed ? '1' : '0')
    } catch {
      /* 本地存储不可用时保持当前会话状态 */
    }
  }, [sidebarCollapsed])

  if (!initialized && loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="flex flex-col items-center text-center">
          <span className="flex size-14 items-center justify-center rounded-[15px] bg-[#fffdf8] p-1.5 shadow-[inset_0_0_0_1px_rgba(23,32,43,0.06)]">
            <BrandMark className="h-full w-full" />
          </span>
          <p className="mt-4 text-label font-medium text-ink-800">正在加载训练工作区</p>
          <p className="mt-1 text-caption text-ink-400">正在准备学员档案、能力画像与场景数据</p>
          <div className="mt-5 h-0.5 w-40 overflow-hidden rounded-full bg-ink-100">
            <div className="h-full w-1/2 animate-pulse-soft rounded-full bg-brand-600" />
          </div>
        </div>
      </div>
    )
  }

  const path = location.pathname
  const blocked = unavailable.some(group => {
    if (group === 'activities' || path === '/settings' || path === '/training/demo') return false
    if (path === '/dashboard' || path === '/') return true
    if (group === 'learners') return true
    if (path.startsWith('/neuro/')) return false
    if (path.startsWith('/learners') || path.startsWith('/profiles')) return group === 'assessments' || group === 'profiles'
    return group !== 'assessments'
  })
  if (blocked && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 text-center shadow-card">
          <div className="mx-auto flex size-12 items-center justify-center rounded-[13px] bg-[#fffdf8] p-1.5 shadow-[inset_0_0_0_1px_rgba(23,32,43,0.06)]">
            <BrandMark className="h-full w-full" />
          </div>
          <h1 className="mt-3 text-title font-semibold text-ink-900">无法加载工作区数据</h1>
          <p className="mt-2 text-caption leading-6 text-ink-500">{error}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button icon={<RefreshCw />} onClick={() => void retryFailed()} loading={loading}>
              重新加载
            </Button>
          </div>
        </div>
      </div>
    )
  }

  // 训练播放器是沉浸式全屏：隐藏侧边栏与顶栏，但不绕过登录守卫。
  if (location.pathname.startsWith('/training/')) {
    return (
      <div className="min-h-screen bg-ink-950">
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-ink-950 text-white/60">
              正在准备训练舞台…
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </div>
    )
  }

  return (
    <div
      data-sidebar-collapsed={sidebarCollapsed}
      className={cn(
        'workspace-shell overflow-x-clip group/workspace min-h-screen bg-canvas lg:grid',
        'grid-cols-[var(--sidebar-full-width)_minmax(0,1fr)] data-[sidebar-collapsed=true]:grid-cols-[var(--sidebar-rail-width)_minmax(0,1fr)]',
      )}
    >
      <aside className="pointer-events-none fixed inset-y-0 left-0 z-40 hidden w-(--sidebar-full-width) p-2.5 lg:block">
        <div className="h-full [clip-path:inset(0_-1rem_0_0_round_20px_0_0_20px)]">
          <div
            className="sb-desktop-track relative h-full overflow-clip rounded-r-[20px]"
            data-collapsed={sidebarCollapsed}
            data-theme={theme}
          >
            <div id="desktop-sidebar-navigation" className="sb-desktop-content absolute inset-y-0 left-0">
              <Sidebar
                className="sb-desktop-menu"
                pathname={location.pathname}
                theme={theme}
                palette={palette}
                inactive={sidebarCollapsed}
                onThemeChange={setTheme}
                onPaletteChange={setPalette}
              />
              <Sidebar
                className="sb-desktop-menu"
                pathname={location.pathname}
                theme={theme}
                palette={palette}
                collapsed
                inactive={!sidebarCollapsed}
                onThemeChange={setTheme}
                onPaletteChange={setPalette}
              />
            </div>
            <button
              type="button"
              aria-controls="desktop-sidebar-navigation"
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarLabel}
              title={sidebarLabel}
              onClick={toggleSidebar}
              className="sb-collapse sb-desktop-toggle pointer-events-auto absolute z-10 flex size-7 items-center justify-center rounded-full"
            >
              <ChevronsLeft className="size-3.5" strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </aside>

      {mobileNav !== 'unopened' && (
        <div
          inert={!mobileOpen}
          className={cn(
            'fixed inset-0 z-50 overflow-clip motion-safe:transition-[visibility] motion-safe:duration-[var(--sb-duration)] lg:hidden',
            !mobileOpen && 'invisible pointer-events-none',
          )}
        >
          <div
            aria-hidden="true"
            className={cn(
              'absolute inset-0 bg-black/40 motion-safe:transition-opacity motion-safe:duration-200',
              mobileOpen ? 'opacity-100 motion-safe:starting:opacity-0' : 'opacity-0',
            )}
            onClick={closeMobile}
          />
          <div
            className={cn(
              'absolute inset-y-0 left-0 w-[18rem] max-w-[90vw] p-2.5',
              'motion-safe:transition-transform motion-safe:duration-[var(--sb-duration)] motion-safe:ease-[var(--sb-ease)]',
              mobileOpen ? 'translate-x-0 motion-safe:starting:-translate-x-full' : '-translate-x-full',
            )}
          >
            <Sidebar
              pathname={location.pathname}
              theme={theme}
              palette={palette}
              onThemeChange={setTheme}
              onPaletteChange={setPalette}
              onClose={closeMobile}
              onNavigate={closeMobile}
            />
          </div>
        </div>
      )}

      <div className="workspace-content lg:col-start-2">
        <Topbar onOpenSidebar={() => setMobileNav('open')} />
        {loading && initialized && (
          <div className="absolute inset-x-0 z-10 h-px overflow-hidden bg-brand-50">
            <div className="h-full w-1/3 animate-pulse-soft bg-brand-600" />
          </div>
        )}
        <main ref={main} className={cn('mx-auto w-full px-5 py-5 lg:px-6 lg:py-6',
          location.pathname.replace(/\/+$/, '') !== '/scenes/match' && 'max-w-page',
        )}>
          {error && (
            <Alert
              tone="danger"
              title="数据刷新未完成"
              description={error}
              className="mb-4"
              action={
                <Button size="sm" variant="outline" onClick={() => void retryFailed()}>
                  重试
                </Button>
              }
            />
          )}
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
