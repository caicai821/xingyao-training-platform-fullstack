import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import {
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
  Moon,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import { BrandMark } from '@/components/brand/BrandMark'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
import { roleLabel } from '@/services/auth'
import { cn } from '@/lib/utils'
import { NAV_SECTIONS, resolveActiveNav, type NavItem } from '@/lib/navigation'

export type SidebarTheme = 'light' | 'dark'

interface CollapsedFlyout {
  id: string
  top: number
  left: number
}

export function Sidebar({
  pathname,
  onNavigate,
  className,
  theme = 'light',
  collapsed = false,
  onToggleCollapse,
  onThemeChange,
  onClose,
}: {
  pathname: string
  onNavigate?: () => void
  className?: string
  theme?: SidebarTheme
  collapsed?: boolean
  onToggleCollapse?: () => void
  onThemeChange?: (theme: SidebarTheme) => void
  onClose?: () => void
}) {
  const navigate = useNavigate()
  const { scripts, tasks, profiles, settings } = useAppData()
  const { status: authStatus, logout, user } = useAuth()
  // live 模式展示当前登录用户；mock 保留原演示文案。
  const accountName =
    settings.apiMode === 'live' && user ? user.displayName || user.username : '星耀童行管理员'
  const accountRole = settings.apiMode === 'live' && user ? roleLabel[user.role] : '系统管理员'
  const activeId = resolveActiveNav(pathname)
  const activeGroupId = NAV_SECTIONS.flatMap((section) => section.items).find((item) =>
    item.children?.some((child) => child.id === activeId),
  )?.id
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ profiles: true })
  const [flyout, setFlyout] = useState<CollapsedFlyout | null>(null)
  const flyoutRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!activeGroupId) return
    setOpenGroups((previous) =>
      previous[activeGroupId] ? previous : { ...previous, [activeGroupId]: true },
    )
  }, [activeGroupId])

  useEffect(() => {
    setFlyout(null)
  }, [pathname, collapsed])

  useEffect(() => {
    if (!flyout) return

    const dismiss = () => setFlyout(null)
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (flyoutRef.current?.contains(target)) return
      if (target.closest('[data-sb-flyout-trigger]')) return
      setFlyout(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setFlyout(null)
      triggerRef.current?.focus({ preventScroll: true })
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    const frame = window.requestAnimationFrame(() => {
      flyoutRef.current?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true })
    })

    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [flyout])

  const toggleCollapsedGroup = (item: NavItem, event: MouseEvent<HTMLButtonElement>) => {
    const trigger = event.currentTarget
    triggerRef.current = trigger
    if (flyout?.id === item.id) {
      setFlyout(null)
      return
    }

    const rect = trigger.getBoundingClientRect()
    const flyoutWidth = 240
    const flyoutHeight = 252
    setFlyout({
      id: item.id,
      top: Math.max(12, Math.min(rect.top - 4, window.innerHeight - flyoutHeight - 12)),
      left: Math.min(rect.right + 18, window.innerWidth - flyoutWidth - 12),
    })
  }

  const pendingScripts = scripts.filter((script) => script.status === 'generated').length
  const activeTasks = tasks.filter((task) =>
    ['pending', 'queued', 'generating'].includes(task.status),
  ).length
  const unconfirmedProfiles = profiles.filter((profile) => profile.status !== 'confirmed').length
  const counts: Record<string, number> = {
    profiles: unconfirmedProfiles,
    scripts: pendingScripts,
    'scene-tasks': activeTasks,
  }

  const flyoutItem = flyout
    ? NAV_SECTIONS.flatMap((section) => section.items).find((item) => item.id === flyout.id)
    : undefined
  const FlyoutIcon = flyoutItem?.icon
  const flyoutBadge = flyoutItem ? (counts[flyoutItem.id] ?? 0) : 0

  const handleLogout = () => {
    onNavigate?.()
    if (settings.apiMode === 'live' && authStatus === 'authenticated') {
      void logout().finally(() => navigate('/login'))
    } else {
      navigate('/login')
    }
  }

  return (
    <div
      className={cn(
        'app-sidebar flex h-full flex-col overflow-hidden rounded-[20px]',
        collapsed && 'is-collapsed',
        className,
      )}
      data-theme={theme}
    >
      <div className="sb-header flex shrink-0 items-center gap-2.5 px-3 pb-3 pt-3.5">
        <Link
          to="/dashboard"
          onClick={onNavigate}
          className="sb-logo"
          aria-label="星耀童行 · 工作台"
        >
          <BrandMark className="h-full w-full" />
        </Link>

        <div className="sb-brand-copy min-w-0 flex-1">
          <p className="sb-brand-name truncate text-[20px] font-semibold leading-6 tracking-[-0.015em]">
            星耀童行
          </p>
          <p className="sb-brand-sub mt-0.5 truncate text-[11px] leading-4">
            3D 场景辅助训练系统
          </p>
        </div>

        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭导航"
            title="关闭导航"
            className="sb-collapse flex size-6 shrink-0 items-center justify-center rounded-full"
          >
            <X className="size-3.5" strokeWidth={1.8} />
          </button>
        ) : onToggleCollapse ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            title={collapsed ? '展开侧栏' : '收起侧栏'}
            className="sb-collapse flex size-6 shrink-0 items-center justify-center rounded-full"
          >
            {collapsed ? (
              <ChevronsRight className="size-3.5" strokeWidth={1.8} />
            ) : (
              <ChevronsLeft className="size-3.5" strokeWidth={1.8} />
            )}
          </button>
        ) : null}
      </div>

      <div className="sb-divider mx-3 h-px shrink-0" />

      <nav
        className={cn(
          'sb-nav scrollbar-none min-h-0 flex-1 overflow-y-auto',
          collapsed ? 'px-2 pb-3 pt-2.5' : 'px-2.5 pb-3 pt-3',
        )}
      >
        {NAV_SECTIONS.map((section) => (
          <div
            key={section.id}
            className={cn('sb-section', collapsed ? 'mb-0' : 'mb-3.5 last:mb-0')}
          >
            {!collapsed && (
              <p className="sb-section-label px-2 pb-1.5 text-[11px] font-semibold tracking-[0.08em]">
                {section.label}
              </p>
            )}

            <div className={collapsed ? 'space-y-1' : 'space-y-0.5'}>
              {section.items.map((item) => {
                const Icon = item.icon ?? ChevronRight
                const badge = counts[item.id] ?? 0

                if (item.children?.length) {
                  const open = openGroups[item.id] ?? false
                  const groupActive = item.children.some((child) => child.id === activeId)

                  if (collapsed) {
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-sb-flyout-trigger={item.id}
                        aria-label={item.label}
                        aria-haspopup="menu"
                        aria-expanded={flyout?.id === item.id}
                        aria-controls={`sb-flyout-${item.id}`}
                        title={item.label}
                        onClick={(event) => toggleCollapsedGroup(item, event)}
                        className={cn(
                          'sb-item relative flex h-11 w-full items-center justify-center rounded-[10px]',
                          groupActive && 'is-active',
                        )}
                      >
                        <Icon className="sb-icon size-[18px] shrink-0" strokeWidth={1.8} />
                        {badge > 0 && (
                          <span className="sb-badge absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none">
                            {badge}
                          </span>
                        )}
                        <ChevronRight className="sb-collapsed-caret size-2.5" strokeWidth={2.2} />
                      </button>
                    )
                  }

                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() =>
                          setOpenGroups((previous) => ({ ...previous, [item.id]: !open }))
                        }
                        className={cn(
                          'sb-item relative flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[14px]',
                          groupActive && 'is-active font-medium',
                        )}
                      >
                        <Icon className="sb-icon size-[18px] shrink-0" strokeWidth={1.8} />
                        <span className="sb-label min-w-0 flex-1 truncate">{item.label}</span>
                        {badge > 0 && (
                          <span className="sb-badge inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none">
                            {badge}
                          </span>
                        )}
                        <ChevronDown
                          className={cn(
                            'sb-tail size-3.5 shrink-0 transition-transform duration-200',
                            open && 'rotate-180',
                          )}
                        />
                      </button>

                      {open && (
                        <div className="sb-sub ml-[21px] mt-1 space-y-0.5 pl-2.5">
                          {item.children.map((child) => {
                            const ChildIcon = child.icon ?? ChevronRight
                            const active = child.id === activeId
                            return (
                              <Link
                                key={child.id}
                                to={child.to ?? '#'}
                                onClick={onNavigate}
                                className={cn(
                                  'sb-sub-link flex h-9 items-center gap-2 rounded-[8px] px-2 text-[13px]',
                                  active && 'is-active font-medium',
                                )}
                              >
                                <ChildIcon
                                  className="size-3.5 shrink-0 opacity-80"
                                  strokeWidth={1.8}
                                />
                                <span className="min-w-0 flex-1 truncate">{child.label}</span>
                              </Link>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                }

                const active = item.id === activeId
                return (
                  <Link
                    key={item.id}
                    to={item.to ?? '#'}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'sb-item relative flex items-center rounded-[10px]',
                      collapsed ? 'h-11 justify-center' : 'h-10 gap-2.5 px-2.5 text-[14px]',
                      active && 'is-active font-medium',
                    )}
                  >
                    <Icon className="sb-icon size-[18px] shrink-0" strokeWidth={1.8} />
                    {!collapsed && (
                      <span className="sb-label min-w-0 flex-1 truncate">{item.label}</span>
                    )}
                    {badge > 0 && (
                      <span
                        className={cn(
                          'sb-badge inline-flex items-center justify-center rounded-full font-semibold leading-none',
                          collapsed
                            ? 'absolute right-0.5 top-0.5 h-4 min-w-4 px-1 text-[10px]'
                            : 'h-[18px] min-w-[18px] px-1 text-[10px]',
                        )}
                      >
                        {badge}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {collapsed && flyout && flyoutItem && FlyoutIcon
        ? createPortal(
            <div
              ref={flyoutRef}
              id={`sb-flyout-${flyout.id}`}
              className="sb-flyout"
              data-theme={theme}
              role="menu"
              aria-label={`${flyoutItem.label}子菜单`}
              style={{ top: flyout.top, left: flyout.left }}
            >
              <div className="sb-flyout-head">
                <span className="sb-flyout-icon">
                  <FlyoutIcon className="size-4" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="sb-flyout-title truncate">{flyoutItem.label}</p>
                  <p className="sb-flyout-sub">{flyoutItem.children?.length ?? 0} 个页面</p>
                </div>
                {flyoutBadge > 0 && <span className="sb-flyout-count">{flyoutBadge}</span>}
              </div>
              <div className="sb-flyout-list">
                {flyoutItem.children?.map((child) => {
                  const ChildIcon = child.icon ?? ChevronRight
                  const active = child.id === activeId
                  return (
                    <Link
                      key={child.id}
                      to={child.to ?? '#'}
                      role="menuitem"
                      onClick={() => {
                        setFlyout(null)
                        onNavigate?.()
                      }}
                      className={cn('sb-flyout-link', active && 'is-active')}
                    >
                      <ChildIcon className="size-3.5 shrink-0 opacity-80" strokeWidth={1.8} />
                      <span className="min-w-0 flex-1 truncate">{child.label}</span>
                      {active && <span className="sb-flyout-link-dot" />}
                    </Link>
                  )
                })}
              </div>
            </div>,
            document.body,
          )
        : null}

      <div className="sb-footer shrink-0 p-2.5">
        <div className="flex items-center gap-1">
          <Link
            to="/settings"
            onClick={onNavigate}
            title={collapsed ? `${accountName} · ${accountRole}` : undefined}
            className="sb-account flex min-w-0 flex-1 items-center gap-2.5 rounded-[9px] px-1.5 py-1.5"
          >
            <span className="sb-avatar flex size-[30px] shrink-0 items-center justify-center rounded-[8px]">
              <UserRound className="size-4" strokeWidth={1.8} />
            </span>
            <span className="sb-account-copy min-w-0 flex-1">
              <span className="sb-account-name block truncate text-[13px] font-medium leading-4">
                {accountName}
              </span>
              <span className="sb-account-meta block truncate text-[11px] leading-4">
                {accountRole}
              </span>
            </span>
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={handleLogout}
              title="退出登录"
              aria-label="退出登录"
              className="sb-logout flex size-7 shrink-0 items-center justify-center rounded-[7px]"
            >
              <LogOut className="size-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        {onThemeChange && (
          <>
          {!collapsed && (
            <p className="sb-theme-caption mt-2.5 px-1 text-[10px] font-medium tracking-[0.08em]">
              外观
            </p>
          )}
          <div
            className={cn(
              'sb-theme flex items-center rounded-full p-0.5',
              collapsed ? 'mt-2 h-8' : 'mt-1',
            )}
          >
            {collapsed ? (
              <button
                type="button"
                onClick={() => onThemeChange(theme === 'light' ? 'dark' : 'light')}
                title="切换全站主题"
                aria-label="切换全站主题"
                className="sb-theme-btn flex h-7 w-full items-center justify-center rounded-full"
              >
                {theme === 'light' ? (
                  <Moon className="size-3.5" strokeWidth={1.8} />
                ) : (
                  <Sun className="size-3.5" strokeWidth={1.8} />
                )}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onThemeChange('light')}
                  aria-pressed={theme === 'light'}
                  title="浅色主题"
                  className={cn(
                    'sb-theme-btn flex h-7 flex-1 items-center justify-center gap-1 rounded-full text-[11px] font-medium',
                    theme === 'light' && 'is-active',
                  )}
                >
                  <Sun className="size-3" strokeWidth={1.8} />
                  浅色
                </button>
                <button
                  type="button"
                  onClick={() => onThemeChange('dark')}
                  aria-pressed={theme === 'dark'}
                  title="深色主题"
                  className={cn(
                    'sb-theme-btn flex h-7 flex-1 items-center justify-center gap-1 rounded-full text-[11px] font-medium',
                    theme === 'dark' && 'is-active',
                  )}
                >
                  <Moon className="size-3" strokeWidth={1.8} />
                  深色
                </button>
              </>
            )}
          </div>
          </>
        )}
      </div>
    </div>
  )
}
