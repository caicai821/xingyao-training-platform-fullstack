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
  taskRefreshError: string | null
  refreshAll: (silent?: boolean) => Promise<void>
  refreshTasks: () => Promise<void>
  applyTask: (task: SceneTask) => void
  removeTask: (id: string) => void
  removeAsset: (id: string) => void
  removeProfile: (id: string) => void
  removeScript: (id: string) => void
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

function isTaskActive(task: SceneTask) {
  return ['pending', 'queued', 'generating'].includes(task.status) || task.notice?.code === 'CANCEL_PENDING'
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { status: authStatus } = useAuth()
  const [settings, setSettings] = useState<AppSettings>(() => getSettings())
  const [data, setData] = useState<AppDataState>(emptyState)
  const [loading, setLoading] = useState(true)
  const [initialized, setInitialized] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [taskRefreshError, setTaskRefreshError] = useState<string | null>(null)

  const services = useMemo(() => createServices(settings), [settings.apiMode])

  // 每次 refreshAll 递增序号；并发时只允许最新一次的响应落地，丢弃过期结果。
  const refreshSeqRef = useRef(0)
  // refreshTasks 独立序号：任务轮询与手动刷新并发时，同样丢弃过期响应。
  const tasksSeqRef = useRef(0)
  const failedTaskRefreshes = useRef(0)
  const taskWriteSeq = useRef(0)

  const refreshAll = useCallback(
    async (silent = false) => {
      const seq = ++refreshSeqRef.current
      const writeSeq = taskWriteSeq.current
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
        failedTaskRefreshes.current = 0
        setTaskRefreshError(null)
        // 全量请求发出后刚完成的任务写入优先，避免旧快照覆盖提交结果。
        const written = taskWriteSeq.current !== writeSeq
        setData((previous) => ({
          learners, assessments, profiles, goals, scripts, assets,
          tasks: written ? previous.tasks : tasks,
          activities: written ? previous.activities : activities,
        }))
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

  const refreshTasks = useCallback(async (activeIds?: readonly string[]) => {
    const seq = ++tasksSeqRef.current
    const allSeq = refreshSeqRef.current
    // live 模式下 sync() 只是额外 GET 一次 /scene-tasks，随后的 list() 已覆盖；
    // mock 模式仍需 sync() 推进任务状态机。
    const current = () => seq === tasksSeqRef.current && allSeq === refreshSeqRef.current
    try {
      if (activeIds) {
        const tasks = await services.tasks.listByIds(activeIds)
        if (!current()) return
        const terminal = tasks.filter((task) => !isTaskActive(task))
        const [assetResults, activitiesResult] = await Promise.all([
          Promise.allSettled(terminal.flatMap(({ assetId }) => assetId ? [services.assets.get(assetId)] : [])),
          terminal.length ? services.activities.list().catch(() => undefined) : undefined,
        ])
        if (!current()) return
        const changed = new Map(tasks.map((task) => [task.id, task]))
        const requested = new Set(activeIds)
        const assets = assetResults.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : [])
        setData((previous) => {
          const newAssetIds = new Set(assets.map((asset) => asset.id))
          return {
            ...previous,
            tasks: previous.tasks
              .filter((task) => !requested.has(task.id) || changed.has(task.id))
              .map((task) => changed.get(task.id) ?? task),
            assets: assets.length ? [...assets, ...previous.assets.filter((asset) => !newAssetIds.has(asset.id))] : previous.assets,
            activities: activitiesResult ?? previous.activities,
          }
        })
        failedTaskRefreshes.current = 0
        setTaskRefreshError(null)
        return
      }
      if (settings.apiMode === 'mock') await services.tasks.sync()
      const [tasks, assets, activities] = await Promise.allSettled([
        services.tasks.list(),
        services.assets.list(),
        services.activities.list(),
      ])
      if (!current()) return
      if (tasks.status === 'rejected') throw tasks.reason
      failedTaskRefreshes.current = 0
      setTaskRefreshError(null)
      setData((previous) => ({
        ...previous,
        tasks: tasks.value,
        assets: assets.status === 'fulfilled' ? assets.value : previous.assets,
        activities: activities.status === 'fulfilled' ? activities.value : previous.activities,
      }))
    } catch (cause) {
      if (!current()) return
      failedTaskRefreshes.current += 1
      if (failedTaskRefreshes.current >= 2) {
        setTaskRefreshError(cause instanceof Error ? cause.message : '无法读取最新任务状态')
      }
      throw cause
    }
  }, [services, settings.apiMode])

  const applyTask = useCallback((task: SceneTask) => {
    const taskSeq = ++tasksSeqRef.current
    taskWriteSeq.current += 1
    const allSeq = refreshSeqRef.current
    failedTaskRefreshes.current = 0
    setTaskRefreshError(null)
    setData((previous) => {
      const index = previous.tasks.findIndex((item) => item.id === task.id)
      if (index < 0) return { ...previous, tasks: [task, ...previous.tasks] }
      const tasks = previous.tasks.slice()
      tasks[index] = task
      return { ...previous, tasks }
    })

    // 创建、提交、重试和取消均返回完整任务。动态单独刷新，不阻塞详情页跳转。
    void services.activities.list().then((activities) => {
      if (taskSeq !== tasksSeqRef.current || allSeq !== refreshSeqRef.current) return
      setData((previous) => ({ ...previous, activities }))
    }).catch(() => {
      // 任务已保存，保留现有动态，下次轮询或手动刷新时重试。
    })
  }, [services])

  const removeTask = useCallback((id: string) => {
    refreshSeqRef.current += 1
    tasksSeqRef.current += 1
    setData((previous) => ({
      ...previous,
      tasks: previous.tasks.filter((task) => task.id !== id),
    }))
  }, [])

  const removeAsset = useCallback((id: string) => {
    refreshSeqRef.current += 1
    setData((previous) => ({
      ...previous,
      assets: previous.assets.filter((asset) => asset.id !== id),
    }))
  }, [])

  const removeProfile = useCallback((id: string) => {
    refreshSeqRef.current += 1
    setData((previous) => ({
      ...previous,
      profiles: previous.profiles.filter((profile) => profile.id !== id),
    }))
  }, [])

  const removeScript = useCallback((id: string) => {
    refreshSeqRef.current += 1
    tasksSeqRef.current += 1
    setData((previous) => ({
      ...previous,
      scripts: previous.scripts.filter((script) => script.id !== id),
      tasks: previous.tasks.map((task) => task.scriptId === id ? { ...task, scriptId: undefined } : task),
      assets: previous.assets.map((asset) => asset.scriptId === id ? { ...asset, scriptId: undefined } : asset),
    }))
  }, [])

  useEffect(() => {
    void refreshAll()
  }, [refreshAll])

  const activeTaskKey = useMemo(
    () => data.tasks.filter(isTaskActive).map((task) => task.id).sort().join(','),
    [data.tasks],
  )

  useEffect(() => {
    if (!activeTaskKey || (settings.apiMode === 'live' && authStatus !== 'authenticated')) return
    const activeIds = activeTaskKey.split(',')
    let cancelled = false
    let polling = false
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
      if (cancelled || document.hidden || polling) return
      polling = true
      try {
        await refreshTasks(activeIds)
        delay = BASE_DELAY_MS
      } catch {
        // 获取最新状态失败，按退避间隔继续刷新。
        delay = Math.min(delay * 2, MAX_DELAY_MS)
      } finally {
        polling = false
      }
      if (!cancelled && !document.hidden) schedule(delay)
    }
    const onVisibilityChange = () => {
      window.clearTimeout(timer)
      if (!cancelled && !document.hidden && !polling) schedule(delay)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    if (!document.hidden) schedule(BASE_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [activeTaskKey, refreshTasks, settings.apiMode, authStatus])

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
      taskRefreshError,
      refreshAll,
      refreshTasks,
      applyTask,
      removeTask,
      removeAsset,
      removeProfile,
      removeScript,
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
      taskRefreshError,
      refreshAll,
      refreshTasks,
      applyTask,
      removeTask,
      removeAsset,
      removeProfile,
      removeScript,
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
