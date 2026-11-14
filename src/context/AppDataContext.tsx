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
import type {
  AbilityAssessment,
  AbilityProfile,
  Activity,
  AppSettings,
  Learner,
  SceneAsset,
  SceneTask,
  TrainingGoal,
  TrainingScript,
} from '@/types'
import { createServices, getSettings, saveSettings, type TrainingServices } from '@/services'
import { useAuth } from './AuthContext'

interface AppDataState {
  learners: Learner[]
  assessments: AbilityAssessment[]
  profiles: AbilityProfile[]
  goals: TrainingGoal[]
  scripts: TrainingScript[]
  tasks: SceneTask[]
  assets: SceneAsset[]
  activities: Activity[]
}

interface AppDataContextValue extends AppDataState {
  services: TrainingServices
  settings: AppSettings
  loading: boolean
  initialized: boolean
  error: string | null
  refreshAll: (silent?: boolean) => Promise<void>
  refreshTasks: () => Promise<void>
  updateSettings: (patch: Partial<AppSettings>) => void
  resetDemoData: () => Promise<void>
}

const emptyState: AppDataState = {
  learners: [],
  assessments: [],
  profiles: [],
  goals: [],
  scripts: [],
  tasks: [],
  assets: [],
  activities: [],
}

const AppDataContext = createContext<AppDataContextValue | null>(null)

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { status: authStatus } = useAuth()
  const [settings, setSettings] = useState<AppSettings>(() => getSettings())
  const [data, setData] = useState<AppDataState>(emptyState)
  const [loading, setLoading] = useState(true)
  const [initialized, setInitialized] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const services = useMemo(() => createServices(settings), [settings.apiMode])

  // 每次 refreshAll 递增序号；并发时只允许最新一次的响应落地，丢弃过期结果。
  const refreshSeqRef = useRef(0)
  // refreshTasks 独立序号：任务轮询与手动刷新并发时，同样丢弃过期响应。
  const tasksSeqRef = useRef(0)

  const refreshAll = useCallback(
    async (silent = false) => {
      const seq = ++refreshSeqRef.current
      if (settings.apiMode === 'live' && authStatus !== 'authenticated') {
        setLoading(authStatus === 'loading')
        setError(null)
        return
      }
      if (!silent) setLoading(true)
      setError(null)
      try {
        const [learners, assessments, profiles, goals, scripts, tasks, assets, activities] =
          await Promise.all([
            services.learners.list(),
            services.assessments.list(),
            services.profiles.list(),
            services.goals.list(),
            services.scripts.list(),
            services.tasks.list(),
            services.assets.list(),
            services.activities.list(),
          ])
        if (seq !== refreshSeqRef.current) return
        // 全量数据落地后，在途的任务局部刷新已过期，一并作废。
        tasksSeqRef.current += 1
        setData({ learners, assessments, profiles, goals, scripts, tasks, assets, activities })
      } catch (cause) {
        if (seq !== refreshSeqRef.current) return
        setError(cause instanceof Error ? cause.message : '数据加载失败，请稍后重试')
      } finally {
        if (seq === refreshSeqRef.current) {
          setLoading(false)
          setInitialized(true)
        }
      }
    },
    [services, settings.apiMode, authStatus],
  )

  const refreshTasks = useCallback(async () => {
    const seq = ++tasksSeqRef.current
    const allSeq = refreshSeqRef.current
    // live 模式下 sync() 只是额外 GET 一次 /scene-tasks，随后的 list() 已覆盖；
    // mock 模式仍需 sync() 推进任务状态机。
    if (settings.apiMode === 'mock') await services.tasks.sync()
    const [tasks, assets, activities] = await Promise.all([
      services.tasks.list(),
      services.assets.list(),
      services.activities.list(),
    ])
    // 期间有更新的 refreshTasks / refreshAll 发起时，丢弃本次过期结果。
    if (seq !== tasksSeqRef.current || allSeq !== refreshSeqRef.current) return
    setData((previous) => ({ ...previous, tasks, assets, activities }))
  }, [services, settings.apiMode])

  useEffect(() => {
    void refreshAll()
  }, [refreshAll, authStatus])

  const hasActiveTasks = data.tasks.some((task) =>
    ['pending', 'queued', 'generating'].includes(task.status),
  )

  useEffect(() => {
    if (!hasActiveTasks) return
    let cancelled = false
    let timer = 0
    // 失败时指数退避（1.6s → 3.2s → 6.4s 封顶），成功后回到基础间隔；
    // 页面切到后台时暂停轮询，回到前台立即恢复。
    const BASE_DELAY_MS = 1600
    const MAX_DELAY_MS = 6400
    let delay = BASE_DELAY_MS
    const schedule = (ms: number) => {
      timer = window.setTimeout(tick, ms)
    }
    // 串行轮询：上一轮请求结束后再排下一轮，避免在途请求堆积。
    const tick = async () => {
      if (cancelled || document.hidden) return
      try {
        await refreshTasks()
        delay = BASE_DELAY_MS
      } catch {
        // 轮询失败保持静默，按退避间隔重试，不打断工作区。
        delay = Math.min(delay * 2, MAX_DELAY_MS)
      }
      if (!cancelled && !document.hidden) schedule(delay)
    }
    const onVisibilityChange = () => {
      window.clearTimeout(timer)
      if (!cancelled && !document.hidden) schedule(delay)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    if (!document.hidden) schedule(BASE_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [hasActiveTasks, refreshTasks])

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const next = saveSettings(patch)
      setSettings(next)
      if (patch.apiMode && patch.apiMode !== settings.apiMode) {
        setInitialized(false)
        setLoading(true)
      }
    },
    [settings.apiMode],
  )

  const resetDemoData = useCallback(async () => {
    await services.settings.resetDemoData()
    const next = getSettings()
    setSettings(next)
    setInitialized(false)
    setLoading(true)
    setData(emptyState)
    await refreshAll()
  }, [services, refreshAll])

  // value 必须 memo：否则 Provider 每次渲染都生成新对象，
  // 任何 state 变化都会带动全部消费方重渲染。
  const value = useMemo<AppDataContextValue>(
    () => ({
      ...data,
      services,
      settings,
      loading,
      initialized,
      error,
      refreshAll,
      refreshTasks,
      updateSettings,
      resetDemoData,
    }),
    [
      data,
      services,
      settings,
      loading,
      initialized,
      error,
      refreshAll,
      refreshTasks,
      updateSettings,
      resetDemoData,
    ],
  )

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
}

export function useAppData() {
  const context = useContext(AppDataContext)
  if (!context) throw new Error('useAppData must be used within AppDataProvider')
  return context
}

export function useLearnerMap() {
  const { learners } = useAppData()
  return useMemo(() => new Map(learners.map((learner) => [learner.id, learner])), [learners])
}

export function useGoalMap() {
  const { goals } = useAppData()
  return useMemo(() => new Map(goals.map((goal) => [goal.id, goal])), [goals])
}

export function useScriptMap() {
  const { scripts } = useAppData()
  return useMemo(() => new Map(scripts.map((script) => [script.id, script])), [scripts])
}
