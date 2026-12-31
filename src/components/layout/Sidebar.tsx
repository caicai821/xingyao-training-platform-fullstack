import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { usePresence } from '@/hooks/useMotion'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import {
  Check,
  ChevronDown,
  ChevronRight,
  LogOut,
  Moon,
  Sparkle,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import { BrandMark } from '@/components/brand/BrandMark'
import { useAppData, useLearnerMap } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
import { THEME_PALETTE_LABELS, type ThemePalette } from '@/context/ThemeContext'
import { roleLabel } from '@/services/auth'
import { cn } from '@/lib/utils'
import { NAV_SECTIONS, resolveActiveNav, type NavItem } from '@/lib/navigation'
import { isTaskActive, pendingConfirmations } from '@/lib/selectors'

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
  palette = 'jade',
  collapsed = false,
  inactive = false,
  onThemeChange,
  onPaletteChange,
  onClose,
}: {
  pathname: string
  onNavigate?: () => void
  className?: string
  theme?: SidebarTheme
  palette?: ThemePalette
  collapsed?: boolean
  inactive?: boolean
  onThemeChange?: (theme: SidebarTheme) => void
  onPaletteChange?: (palette: ThemePalette) => void
  onClose?: () => void
}) {
  const navigate = useNavigate()
  const { scripts, tasks, profiles, settings, updateSettings } = useAppData()
  const { status: authStatus, logout, user } = useAuth()
  const accountName =
    settings.apiMode === 'live' && user ? user.displayName || user.username : '本地体验'
  const accountRole = settings.apiMode === 'live' && user ? roleLabel[user.role] : '本地数据'
  const showAccountRole = accountName !== accountRole
  const accountTitle = showAccountRole ? `${accountName} · ${accountRole}` : accountName
  const activeId = resolveActiveNav(pathname)
  const activeGroupId = NAV_SECTIONS.flatMap((section) => section.items).find((item) =>
    item.children?.some((child) => child.id === activeId),
  )?.id
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ profiles: true, neuro: true })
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
  }, [pathname, collapsed, inactive])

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

  const { pending, unconfirmed } = pendingConfirmations(useLearnerMap(), profiles, scripts)
  const pendingScripts = pending.length
  const activeTasks = tasks.filter(isTaskActive).length
  const unconfirmedProfiles = unconfirmed.length
  const counts: Record<string, number> = {
    profiles: unconfirmedProfiles,
    scripts: pendingScripts,
    'scene-tasks': activeTasks,
  }

  const panel = usePresence(flyout)
  const flyoutItem = panel
    ? NAV_SECTIONS.flatMap((section) => section.items).find((item) => item.id === panel.id)
    : undefined
  const FlyoutIcon = flyoutItem?.icon
  const flyoutBadge = flyoutItem ? (counts[flyoutItem.id] ?? 0) : 0

  const handleLogout = () => {
    onNavigate?.()
    if (settings.apiMode === 'live' && authStatus === 'authenticated') {
      void logout().finally(() => navigate('/login'))
    } else {
      updateSettings({ apiMode: 'live' })
      navigate('/dashboard')
    }
  }

  return (
    <div
      className={cn(
        'app-sidebar grid h-full grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden rounded-[20px]',
        collapsed && 'is-collapsed',
        className,
      )}
      data-theme={theme}
      inert={inactive}
    >
      <div className="sb-header flex items-center gap-2.5 px-3 pb-3 pt-3.5">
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

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭导航"
            title="关闭导航"
            className="sb-collapse flex size-7 shrink-0 items-center justify-center rounded-full"
          >
            <X className="size-3.5" strokeWidth={1.8} />
          </button>
        )}
      </div>

      <div className="sb-divider mx-3 h-px" />

      {!collapsed && (
        <div
          aria-hidden="true"
          className="pointer-events-none relative col-start-1 row-start-3 w-20 justify-self-end text-[var(--color-chart-brand)] opacity-15"
        >
          <Sparkle className="absolute right-5 top-[7%] size-3 fill-current" />
          <Sparkle className="absolute right-11 top-[24%] size-2 fill-current" />
          <Sparkle className="absolute right-5 top-[43%] size-4 fill-current" />
          <span className="absolute right-12 top-[48%] size-1 rounded-full bg-current opacity-70" />
          <Sparkle className="absolute right-10 top-[65%] size-2.5 fill-current" />
          <span className="absolute right-5 top-[76%] size-0.5 rounded-full bg-current" />
          <Sparkle className="absolute right-7 top-[87%] size-3 fill-current" />
        </div>
      )}

      <nav
        aria-label="主导航"
        className={cn(
          'sb-nav scrollbar-none relative col-start-1 row-start-3 min-h-0 overflow-y-auto',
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
                          'sb-item block h-11 w-full rounded-full',
                          groupActive && 'is-active',
                        )}
                      >
                        <span className="sb-nav-surface justify-center">
                          <span className="sb-icon-plate size-[34px]" aria-hidden="true">
                            <Icon className="size-[18px]" strokeWidth={1.8} />
                          </span>
                          {badge > 0 && (
                            <span className="sb-badge absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none">
                              {badge}
                            </span>
                          )}
                          <ChevronRight className="sb-collapsed-caret size-2.5" strokeWidth={2.2} />
                        </span>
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
                          'sb-item block h-10 w-full rounded-full text-left text-[14px] font-medium',
                          groupActive && !open && 'is-active',
                        )}
                      >
                        <span className="sb-nav-surface gap-3.5 px-2">
                          <span className="sb-icon-plate size-[34px]" aria-hidden="true">
                            <Icon className="size-[18px]" strokeWidth={1.8} />
                          </span>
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
                        </span>
                      </button>

                      <div className="motion-group" inert={!open} data-open={open}>
                        <div className="overflow-clip">
                          <div className="sb-sub ml-[25px] mt-1 space-y-0.5 pl-2.5">
                            {item.children.map((child) => {
                              const ChildIcon = child.icon ?? ChevronRight
                              const active = child.id === activeId
                              return (
                                <Link
                                  key={child.id}
                                  to={child.to ?? '#'}
                                  onClick={onNavigate}
                                  aria-current={active ? 'page' : undefined}
                                  className="sb-sub-link block h-9 rounded-full text-[13px]"
                                >
                                  <span className="sb-nav-surface gap-2.5 px-1.5">
                                    <span className="sb-icon-plate size-[26px]" aria-hidden="true">
                                      <ChildIcon className="size-3.5" strokeWidth={1.8} />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{child.label}</span>
                                  </span>
                                </Link>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                }

                const active = item.id === activeId
                return (
                  <Link
                    key={item.id}
                    to={item.to ?? '#'}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'sb-item block rounded-full',
                      collapsed ? 'h-11' : 'h-10 text-[14px] font-medium',
                    )}
                  >
                    <span className={cn('sb-nav-surface', collapsed ? 'justify-center' : 'gap-3.5 px-2')}>
                      <span className="sb-icon-plate size-[34px]" aria-hidden="true">
                        <Icon className="size-[18px]" strokeWidth={1.8} />
                      </span>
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
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {!inactive && collapsed && panel && flyoutItem && FlyoutIcon
        ? createPortal(
            <div
              ref={flyoutRef}
              id={`sb-flyout-${panel.id}`}
              className="sb-flyout"
              inert={!flyout}
              data-open={Boolean(flyout)}
              data-theme={theme}
              role="menu"
              aria-label={`${flyoutItem.label}子菜单`}
              style={{ top: panel.top, left: panel.left }}
            >
              <div className="sb-flyout-head">
                <span className="sb-icon-plate size-[30px]" aria-hidden="true">
                  <FlyoutIcon className="size-4" strokeWidth={1.8} />
                </span>
                <p className="sb-flyout-title min-w-0 flex-1 truncate">{flyoutItem.label}</p>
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
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setFlyout(null)
                        onNavigate?.()
                      }}
                      className="sb-flyout-link block h-9 rounded-full text-[13px]"
                    >
                      <span className="sb-nav-surface gap-2.5 px-2">
                        <span className="sb-icon-plate size-[26px]" aria-hidden="true">
                          <ChildIcon className="size-3.5" strokeWidth={1.8} />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{child.label}</span>
                      </span>
                    </Link>
                  )
                })}
              </div>
            </div>,
            document.body,
          )
        : null}

      <div className="sb-footer p-2.5">
        <div className="flex items-center gap-1">
          <Link
            to="/settings"
            onClick={onNavigate}
            title={collapsed ? accountTitle : undefined}
            className="sb-account flex min-w-0 flex-1 items-center gap-2.5 rounded-[9px] px-1.5 py-1.5"
          >
            <span className="sb-icon-plate size-[30px]" aria-hidden="true">
              <UserRound className="size-4" strokeWidth={1.8} />
            </span>
            <span className="sb-account-copy min-w-0 flex-1">
              <span className="sb-account-name block truncate text-[13px] font-medium leading-4">
                {accountName}
              </span>
              {showAccountRole && (
                <span className="sb-account-meta block truncate text-[11px] leading-4">
                  {accountRole}
                </span>
              )}
            </span>
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={handleLogout}
              title={settings.apiMode === 'live' ? '退出登录' : '返回正式工作区'}
              aria-label={settings.apiMode === 'live' ? '退出登录' : '返回正式工作区'}
              className="sb-logout flex size-7 shrink-0 items-center justify-center rounded-[7px]"
            >
              <LogOut className="size-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>

        {onThemeChange && (collapsed ? (
          <div className="sb-theme mt-2 flex h-8 items-center rounded-full p-0.5">
            <button
              type="button"
              onClick={() => onThemeChange(theme === 'light' ? 'dark' : 'light')}
              aria-label={theme === 'light' ? '切换深色主题' : '切换浅色主题'}
              title={theme === 'light' ? '切换深色主题' : '切换浅色主题'}
              className="sb-theme-btn flex h-7 w-full items-center justify-center rounded-full"
            >
              {theme === 'light' ? (
                <Moon className="size-3.5" strokeWidth={1.8} />
              ) : (
                <Sun className="size-3.5" strokeWidth={1.8} />
              )}
            </button>
          </div>
        ) : (
          <details className="sb-appearance group/appearance mt-2 rounded-[14px] p-1">
            <summary className="sb-appearance-toggle flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-[10px] px-2 text-xs font-medium [&::-webkit-details-marker]:hidden">
              <span className="flex-1">外观</span>
              <span className="sb-theme-caption flex items-center gap-1.5 text-[11px] group-open/appearance:invisible">
                <span
                  data-swatch={palette}
                  className="sb-palette-swatch size-3 shrink-0 rounded-full"
                  aria-hidden="true"
                />
                {THEME_PALETTE_LABELS[palette]} · {theme === 'light' ? '浅色' : '深色'}
              </span>
              <ChevronDown
                className="size-3.5 shrink-0 group-open/appearance:rotate-180 motion-safe:transition-transform"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-1 space-y-1.5 px-0.5 pb-0.5">
              <div
                role="group"
                aria-label="明暗模式"
                className="sb-theme grid grid-cols-2 rounded-full p-0.5"
              >
                {(['light', 'dark'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onThemeChange(mode)}
                    aria-pressed={theme === mode}
                    className="sb-theme-btn flex h-7 items-center justify-center gap-1.5 rounded-full text-[11px] font-medium"
                  >
                    {mode === 'light' ? (
                      <Sun className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Moon className="size-3.5" aria-hidden="true" />
                    )}
                    {mode === 'light' ? '浅色' : '深色'}
                  </button>
                ))}
              </div>
              {onPaletteChange && (
                <div role="group" aria-label="主题配色" className="grid grid-cols-2 gap-1.5">
                  {Object.entries(THEME_PALETTE_LABELS).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onPaletteChange(key as ThemePalette)}
                      aria-pressed={palette === key}
                      className="sb-theme-btn sb-palette-btn flex h-7 min-w-0 items-center gap-1.5 rounded-[8px] px-2 text-[11px] font-medium"
                    >
                      <span
                        data-swatch={key}
                        className="sb-palette-swatch size-3.5 shrink-0 rounded-full"
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                      {palette === key && (
                        <Check className="ml-auto size-3 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}
