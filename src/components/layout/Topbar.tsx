import { isTaskActive } from '@/lib/selectors'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useContentChange, usePresence } from '@/hooks/useMotion'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bell,
  Box,
  ChevronDown,
  FileText,
  History,
  Image as ImageIcon,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  Target,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react'
import { useAppData } from '@/context/AppDataContext'
import { useAuth } from '@/context/AuthContext'
import { roleLabel } from '@/services/auth'
import { Badge, Modal } from '@/components/ui'
import { Button, IconButton } from '@/components/ui/Button'
import { relativeTime } from '@/lib/utils'
import { cn } from '@/lib/utils'

interface SearchResult {
  group: string
  title: string
  subtitle: string
  to: string
}

export function Topbar({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { learners, scripts, assets, tasks, activities, settings, updateSettings } = useAppData()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const isLive = settings.apiMode === 'live'
  const displayName = isLive ? (user?.displayName ?? '未登录') : '本地体验'
  const roleName = isLive ? (user ? roleLabel[user.role] : '') : '本地数据'
  const showRole = roleName && roleName !== displayName
  const [searchOpen, setSearchOpen] = useState(false)
  const searchField = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (searchOpen) searchField.current?.focus({ preventScroll: true })
  }, [searchOpen])
  const [query, setQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)

  const notificationsVisible = usePresence(notificationsOpen ? true : null)
  const menuVisible = usePresence(menuOpen ? true : null)
  const accountVisible = usePresence(accountOpen ? true : null)
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setMenuOpen(false)
        setAccountOpen(false)
        setNotificationsOpen(false)
        setSearchOpen(true)
      } else if (event.key === 'Escape') {
        setMenuOpen(false)
        setAccountOpen(false)
        setNotificationsOpen(false)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const activeTasks = tasks.filter(isTaskActive).length

  const groups = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return [] as { label: string; items: SearchResult[] }[]
    const learnerMap = new Map(learners.map((learner) => [learner.id, learner]))
    const match = (...values: (string | undefined)[]) =>
      values.some((value) => value?.toLowerCase().includes(keyword))

    const learnerResults: SearchResult[] = learners
      .filter((learner) => match(learner.name, learner.code, learner.currentGoalText, ...learner.traits))
      .slice(0, 4)
      .map((learner) => ({
        group: '学员档案',
        title: learner.name,
        subtitle: `${learner.code} · ${learner.ageGroup}`,
        to: `/learners/${learner.id}`,
      }))

    const scriptResults: SearchResult[] = scripts
      .filter((script) => match(script.name, script.code, script.objective))
      .slice(0, 4)
      .map((script) => ({
        group: '训练脚本',
        title: script.name,
        subtitle: `${script.code} · ${learnerMap.get(script.learnerId)?.name ?? '未关联学员'}`,
        to: `/scripts/${script.id}`,
      }))

    const taskResults: SearchResult[] = tasks
      .filter((task) => match(task.sceneName, task.code, task.prompt))
      .slice(0, 3)
      .map((task) => ({
        group: '场景任务',
        title: task.sceneName,
        subtitle: `${task.code} · ${task.sceneConfig.sceneType}`,
        to: `/scenes/tasks/${task.id}`,
      }))

    const assetResults: SearchResult[] = assets
      .filter((asset) => match(asset.name, asset.sceneType, asset.description))
      .slice(0, 3)
      .map((asset) => ({
        group: '场景资产',
        title: asset.name,
        subtitle: `${asset.sceneType} · ${asset.description.slice(0, 24)}`,
        to: `/assets/${asset.id}`,
      }))

    return [
      { label: '学员档案', items: learnerResults },
      { label: '训练脚本', items: scriptResults },
      { label: '场景任务', items: taskResults },
      { label: '场景资产', items: assetResults },
    ].filter((group) => group.items.length > 0)
  }, [assets, learners, query, scripts, tasks])

  // 搜索词变化时保持输入框位置，仅在提示、无结果和匹配列表之间切换时反馈。
  const resultArea = useContentChange<HTMLDivElement>(!query.trim() ? 'idle' : groups.length ? 'matches' : 'empty')
  useLayoutEffect(() => {
    if (resultArea.current) resultArea.current.scrollTop = 0
  }, [query, resultArea])

  const go = (to: string) => {
    setSearchOpen(false)
    setQuery('')
    setMenuOpen(false)
    setNotificationsOpen(false)
    setAccountOpen(false)
    navigate(to)
  }

  return (
    <header className="workspace-topbar sticky top-0 z-30 flex h-[4.5rem] items-center gap-3 border-b border-line px-5 lg:px-6">
      <IconButton label="打开导航" className="lg:hidden" onClick={onOpenSidebar}>
        <Menu />
      </IconButton>

      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        className="hidden h-10 w-full max-w-[28.75rem] items-center gap-2.5 rounded-control border border-line bg-ink-50/60 px-3.5 text-label text-ink-400 transition hover:border-brand-200 hover:bg-white hover:text-ink-500 md:flex"
      >
        <Search className="size-4 text-ink-400" />
        <span className="flex-1 text-left">搜索学员、脚本、场景、任务...</span>
        <kbd className="rounded-md border border-line/80 bg-ink-50/80 px-1.5 py-0.5 font-sans text-caption text-ink-400">
          Ctrl K
        </kbd>
      </button>
      <IconButton label="搜索" className="md:hidden" onClick={() => setSearchOpen(true)}>
        <Search />
      </IconButton>

      <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
        {!isLive && (
          <button
            type="button"
            onClick={() => { updateSettings({ apiMode: 'live' }); go('/dashboard') }}
            className="shrink-0 rounded-control bg-warning-50 px-2 py-1 text-caption font-medium text-warning-700 hover:bg-warning-100"
          >
            本地体验<span className="block sm:inline"> · 返回正式工作区</span>
          </button>
        )}
        <div className="sm:relative">
          <IconButton
            label="通知"
            aria-expanded={notificationsOpen}
            className="glass-action"
            onClick={() => {
              setNotificationsOpen((open) => !open)
              setMenuOpen(false)
            }}
          >
            <Bell className="glass-action-glyph" strokeWidth={1.8} aria-hidden="true" />
            {activeTasks > 0 && (
              <span className="pointer-events-none absolute right-1.5 top-1.5 size-1.5 rounded-full bg-starlight-gold ring-2 ring-surface" aria-hidden="true" />
            )}
          </IconButton>
          {notificationsVisible && (
            <div className="contents motion-menu" inert={!notificationsOpen} data-open={notificationsOpen}>
              <div className="fixed inset-0 z-40" onClick={() => setNotificationsOpen(false)} />
              <div className="absolute top-full right-4 z-50 mt-2 w-[21rem] max-w-[calc(100vw-2rem)] origin-top-right overflow-hidden rounded-2xl border border-line/80 bg-surface/95 backdrop-blur-md shadow-pop motion-popover sm:right-0">
                <div className="flex items-center justify-between border-b border-line/70 bg-ink-50/40 px-4 py-3">
                  <p className="text-label font-semibold text-ink-900">最近动态</p>
                  {activeTasks > 0 && <Badge tone="brand" className="tnum">{activeTasks} 个任务进行中</Badge>}
                </div>
                <div className="max-h-[20rem] overflow-y-auto">
                  {activities.slice(0, 6).map((activity) => (
                    <button
                      key={activity.id}
                      type="button"
                      onClick={() => activity.link && go(activity.link)}
                      className="flex w-full items-start gap-2.5 border-b border-line/60 px-4 py-3 text-left last:border-0 hover:bg-brand-50/40"
                    >
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-caption font-medium text-ink-800">{activity.title}</span>
                        <span className="mt-0.5 block truncate text-caption text-ink-400">{activity.detail}</span>
                      </span>
                      <span className="shrink-0 text-caption text-ink-300">{relativeTime(activity.at)}</span>
                    </button>
                  ))}
                  {activities.length === 0 && (
                    <p className="px-4 py-8 text-center text-caption text-ink-400">暂无动态</p>
                  )}
                </div>
                <Link
                  to="/records"
                  onClick={() => setNotificationsOpen(false)}
                  className="block border-t border-line/70 bg-ink-50/40 px-4 py-2.5 text-center text-caption font-medium text-brand-600 hover:text-brand-700"
                >
                  查看全部记录
                </Link>
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          <span className="ml-1 hidden sm:inline-flex">
            <Button
              size="md"
              variant="ghost"
              className="glass-action pl-2"
              aria-expanded={menuOpen}
              onClick={() => {
                setMenuOpen((open) => !open)
                setNotificationsOpen(false)
                setAccountOpen(false)
              }}
            >
              <span className="glass-action-icon size-6" aria-hidden="true">
                <Plus className="size-3.5" strokeWidth={2} />
              </span>
              <span>新建</span>
              <ChevronDown className={cn('size-3 transition', menuOpen && 'rotate-180')} />
            </Button>
          </span>
          <IconButton
            label="新建"
            aria-expanded={menuOpen}
            className="glass-action ml-1 sm:hidden"
            onClick={() => {
              setMenuOpen((open) => !open)
              setNotificationsOpen(false)
              setAccountOpen(false)
            }}
          >
            <Plus className="glass-action-glyph" strokeWidth={2} aria-hidden="true" />
          </IconButton>
          {menuVisible && (
            <div className="contents motion-menu" inert={!menuOpen} data-open={menuOpen}>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
              <div className="absolute -right-10 sm:right-0 top-full z-50 mt-2 w-60 origin-top-right overflow-hidden rounded-2xl border border-line/80 bg-surface/95 backdrop-blur-md py-1.5 shadow-pop motion-popover">
                <p className="px-4 pb-1 pt-1.5 text-caption font-medium tracking-[0.12em] text-ink-300">
                  快速新建
                </p>
                {[
                  { label: '新增学员', to: '/learners/new', icon: UserPlus },
                  { label: '创建训练目标', to: '/goals/new', icon: Target },
                  { label: '生成场景描述', to: '/scripts/new', icon: FileText },
                  { label: '创建 3D 场景', to: '/scenes/text', icon: Box },
                  { label: '查看场景资产库', to: '/assets', icon: ImageIcon },
                ].map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => go(item.to)}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-label text-ink-600 hover:bg-brand-50/50 hover:text-brand-700"
                    >
                      <Icon className="size-4 text-ink-400" />
                      {item.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="mx-1 hidden h-6 w-px bg-line/80 sm:block" />

        <div className="relative">
          <button
            type="button"
            aria-label="账号菜单"
            aria-expanded={accountOpen}
            onClick={() => {
              setAccountOpen((open) => !open)
              setMenuOpen(false)
              setNotificationsOpen(false)
            }}
            className="glass-action flex h-9 items-center gap-2 px-1 sm:h-10 sm:pr-2.5"
          >
            <span className="glass-action-icon size-7 sm:size-8" aria-hidden="true">
              <UserRound className="size-[0.9375rem]" strokeWidth={1.8} />
            </span>
            <span className="hidden min-w-0 sm:block">
              <span className="block text-caption font-medium leading-4 text-ink-800">{displayName}</span>
              {showRole && <span className="block text-caption leading-4 text-ink-400">{roleName}</span>}
            </span>
            <ChevronDown
              className={cn('hidden size-3 text-ink-400 transition sm:block', accountOpen && 'rotate-180')}
            />
          </button>
          {accountVisible && (
            <div className="contents motion-menu" inert={!accountOpen} data-open={accountOpen}>
              <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
              <div className="absolute right-0 top-full z-50 mt-2 w-64 origin-top-right overflow-hidden rounded-2xl border border-line/80 bg-surface/95 backdrop-blur-md shadow-pop motion-popover">
                <div className="flex items-center gap-2.5 border-b border-line/70 bg-ink-50/40 px-4 py-3">
                  <span className="ui-section-icon flex size-9 items-center justify-center rounded-full">
                    <UserRound className="size-4" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-caption font-semibold text-ink-900">{displayName}</p>
                    {showRole && <p className="mt-0.5 text-caption text-ink-400">{roleName}</p>}
                  </div>
                </div>
                <div className="py-1.5">
                  <Link
                    to="/settings"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-label text-ink-600 transition hover:bg-brand-50/50 hover:text-brand-700"
                  >
                    <Settings className="size-4 text-ink-400" strokeWidth={1.8} />
                    系统设置
                  </Link>
                  <Link
                    to="/records"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-label text-ink-600 transition hover:bg-brand-50/50 hover:text-brand-700"
                  >
                    <History className="size-4 text-ink-400" strokeWidth={1.8} />
                    查看方案与记录
                  </Link>
                </div>
                <div className="border-t border-line/70 py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false)
                      if (isLive) {
                        void logout().finally(() => navigate('/login'))
                      } else {
                        updateSettings({ apiMode: 'live' })
                        go('/dashboard')
                      }
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-label text-ink-500 transition hover:bg-ink-50 hover:text-ink-700"
                  >
                    <LogOut className="size-4 text-ink-400" strokeWidth={1.8} />
                    {isLive ? '退出登录' : '返回正式工作区'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={searchOpen}
        onClose={() => {
          setSearchOpen(false)
          setQuery('')
        }}
        title="全局搜索"
        size="lg"
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
          <input
            ref={searchField}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="输入姓名、编号、脚本名称或场景关键词"
            className="h-11 w-full rounded-xl border border-line-strong bg-white pl-10 pr-10 text-sm text-ink-800 outline-none placeholder:text-ink-300 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:text-ink-700"
              aria-label="清空"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div ref={resultArea} className="mt-4 h-[min(40dvh,18rem)] overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
          {!query.trim() ? (
            <div className="grid h-full content-center text-center">
              <div className="mx-auto flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500">
                <Sparkles className="size-4" />
              </div>
              <p className="mt-3 text-caption text-ink-400">
                可搜索学员姓名、档案编号、脚本名称或场景主题
              </p>
            </div>
          ) : groups.length === 0 ? (
            <div className="grid h-full content-center text-center text-caption break-all text-ink-400">
              未找到与“{query}”相关的内容
            </div>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <div key={group.label}>
                  <p className="mb-1 px-2 text-caption font-medium tracking-wide text-ink-300">
                    {group.label}
                  </p>
                  {group.items.map((item) => (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => go(item.to)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-brand-50/60"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-label font-medium text-ink-800">
                          {item.title}
                        </span>
                        <span className="block truncate text-caption text-ink-400">{item.subtitle}</span>
                      </span>
                      <span className="shrink-0 text-caption text-ink-300">打开</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </header>
  )
}
