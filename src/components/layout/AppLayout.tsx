import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useTheme } from '@/context/ThemeContext'
import { BrandMark } from '@/components/brand/BrandMark'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { Alert } from '@/components/ui/feedback'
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
  const { loading, initialized, error, refreshAll, updateSettings, settings } = useAppData()
  const location = useLocation()
  const { theme, setTheme } = useTheme()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed)

  useEffect(() => {
    setMobileOpen(false)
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

  if (!initialized && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 text-center shadow-card">
          <div className="mx-auto flex size-12 items-center justify-center rounded-[13px] bg-[#fffdf8] p-1.5 shadow-[inset_0_0_0_1px_rgba(23,32,43,0.06)]">
            <BrandMark className="h-full w-full" />
          </div>
          <h1 className="mt-3 text-title font-semibold text-ink-900">无法加载工作区数据</h1>
          <p className="mt-2 text-caption leading-6 text-ink-500">{error}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button icon={<RefreshCw />} onClick={() => void refreshAll()} loading={loading}>
              重新加载
            </Button>
            <Button
              variant="outline"
              icon={<ShieldCheck />}
              onClick={() => updateSettings({ apiMode: 'mock' })}
            >
              切换到演示模式
            </Button>
          </div>
          <p className="mt-5 rounded-control bg-ink-50 px-3 py-2 text-caption leading-[18px] text-ink-400">
            当前模式：{settings.apiMode === 'mock' ? '演示模式' : '真实 API 模式'}
            <br />
            服务地址：{settings.apiBaseUrl}
          </p>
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
    <div className="min-h-screen bg-canvas">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden p-2.5 transition-[width] duration-200 lg:block',
          sidebarCollapsed ? 'w-[5.75rem]' : 'w-[17rem]',
        )}
      >
        <Sidebar
          pathname={location.pathname}
          theme={theme}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
          onThemeChange={setTheme}
        />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40 animate-fade-in"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[18rem] max-w-[90vw] p-2.5 animate-slide-in">
            <Sidebar
              pathname={location.pathname}
              theme={theme}
              onThemeChange={setTheme}
              onClose={() => setMobileOpen(false)}
              onNavigate={() => setMobileOpen(false)}
            />
          </div>
        </div>
      )}

      <div
        className={cn(
          'transition-[padding] duration-200',
          sidebarCollapsed ? 'lg:pl-[5.75rem]' : 'lg:pl-[17rem]',
        )}
      >
        <Topbar onOpenSidebar={() => setMobileOpen(true)} />
        {loading && initialized && (
          <div className="h-px w-full overflow-hidden bg-brand-50">
            <div className="h-full w-1/3 animate-pulse-soft bg-brand-600" />
          </div>
        )}
        <main className="mx-auto w-full max-w-page px-5 py-5 lg:px-6 lg:py-6">
          {error && (
            <Alert
              tone="danger"
              title="数据刷新未完成"
              description={error}
              className="mb-4"
              action={
                <Button size="sm" variant="outline" onClick={() => void refreshAll()}>
                  重试
                </Button>
              }
            />
          )}
          <Suspense
            fallback={
              <div className="flex min-h-[40vh] items-center justify-center">
                <div className="flex flex-col items-center text-center">
                  <div className="h-0.5 w-40 overflow-hidden rounded-full bg-ink-100">
                    <div className="h-full w-1/2 animate-pulse-soft rounded-full bg-brand-600" />
                  </div>
                  <p className="mt-3 text-caption text-ink-400">正在加载页面</p>
                </div>
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
