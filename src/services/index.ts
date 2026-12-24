import type { AppSettings } from '@/types'
import { apiServices } from './api'
import type { TrainingServices } from './contracts'
import { getSettings, resetSettings, saveSettings } from './settingsStore'

export type { TrainingServices } from './contracts'
export { DEFAULT_SETTINGS, getSettings, saveSettings } from './settingsStore'

type MockModule = typeof import('./mock')

/**
 * 演示模式服务按需加载：mock 实现（含种子数据，约 3000 行）只在首次调用时
 * 通过动态 import 载入，不进入真实 API 模式的首屏包。
 * 契约中除 settings.get/save/reset 外全部为异步方法，可透明地包一层加载 Promise；
 * 三个同步设置方法本就只是 settingsStore 的转发，直接静态委托。
 */
function createLazyMockServices(): TrainingServices {
  let pending: Promise<MockModule['mockServices']> | null = null
  const load = () => (pending ??= import('./mock').then((module) => module.mockServices))

  const lazyDomain = <K extends keyof TrainingServices>(domain: K): TrainingServices[K] =>
    new Proxy({} as TrainingServices[K], {
      get(_target, method: string) {
        return (...args: unknown[]) =>
          load().then((services) => {
            const fn = (services[domain] as Record<string, (...a: unknown[]) => unknown>)[method]
            return fn(...args)
          })
      },
    })

  return {
    todos: lazyDomain('todos'),
    learners: lazyDomain('learners'),
    assessments: lazyDomain('assessments'),
    profiles: lazyDomain('profiles'),
    goals: lazyDomain('goals'),
    scripts: lazyDomain('scripts'),
    tasks: lazyDomain('tasks'),
    assets: lazyDomain('assets'),
    activities: lazyDomain('activities'),
    uploads: lazyDomain('uploads'),
    evidence: lazyDomain('evidence'),
    neuro: lazyDomain('neuro'),
    settings: {
      get: getSettings,
      save: saveSettings,
      reset: resetSettings,
      resetDemoData: () => load().then((services) => services.settings.resetDemoData()),
    },
  }
}

let lazyMockServices: TrainingServices | null = null

export function createServices(settings: AppSettings = getSettings()): TrainingServices {
  if (settings.apiMode === 'live') return apiServices
  lazyMockServices ??= createLazyMockServices()
  return lazyMockServices
}