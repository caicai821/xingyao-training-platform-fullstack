import type { AppSettings } from '@/types'

const PREVIEW_KEY = 'qicheng_local_preview'
const SETTINGS_KEY = 'qicheng_settings_v1'
export const SETTINGS_CHANGED_EVENT = 'qicheng:settings-changed'

const env = import.meta.env
const envTimeout = Number(env.VITE_REQUEST_TIMEOUT)
const envUploadTimeout = Number(env.VITE_UPLOAD_TIMEOUT)
// 桌面版后端与前端同源，默认走相对路径，换端口/换机器都不需要改配置
const envBaseUrl = env.VITE_API_BASE_URL || '/api/v1'

export const DEFAULT_SETTINGS: AppSettings = {
  apiMode: env.VITE_API_MODE === 'live' ? 'live' : 'mock',
  apiBaseUrl: envBaseUrl,
  uploadUrl: env.VITE_UPLOAD_URL || '/uploads',
  requestTimeout: Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : 30000,
  uploadTimeout:
    Number.isFinite(envUploadTimeout) && envUploadTimeout > 0 ? envUploadTimeout : 120000,
  simulateFailure: false,
  simulateDelay: 900,
}

function isRelativePath(value: string) {
  return /^\/(?![/\\])[^\s]*$/.test(value)
}

function parseHttpUrl(value: string): URL | null {
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) return null
  const url = new URL(value)
  if (!url.hostname || url.username || url.password || url.search || url.hash) return null
  return url
}

function isLocalHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host === '::1' || host === '0.0.0.0' || host.startsWith('127.')
}

/**
 * 历史配置迁移与异常地址兜底：
 * - 早期 .env 把 API 写死为 http://localhost:4000，或本地服务地址被误填成
 *   http://127.0.0.:8100/api/v1 之类的无效/旧端口地址，会让登录请求发到不存在的服务，
 *   页面报“无法连接后端服务”。本地/回环地址统一改回同源相对路径，由 Vite 的 /api 代理转发，
 *   会话 Cookie 也保持第一方；无法解析的地址回退到默认值。
 */
function normalizeSettings(settings: AppSettings): AppSettings {
  const next = { ...settings }
  const api = next.apiBaseUrl.trim()
  const upload = next.uploadUrl.trim()
  const apiUrl = parseHttpUrl(api)
  if (!isRelativePath(api) && !apiUrl) {
    next.apiBaseUrl = DEFAULT_SETTINGS.apiBaseUrl
  } else if (apiUrl && (isLocalHost(apiUrl.hostname) || apiUrl.port === '4000')) {
    next.apiBaseUrl = '/api/v1'
  }

  const uploadUrl = parseHttpUrl(upload)
  if (!isRelativePath(upload) && !uploadUrl) {
    next.uploadUrl = DEFAULT_SETTINGS.uploadUrl
  } else if (uploadUrl && (isLocalHost(uploadUrl.hostname) || uploadUrl.port === '4000')) {
    next.uploadUrl = '/uploads'
  } else if (env.DEV && /^\/api\/v1\/uploads\/?$/i.test(upload)) {
    next.uploadUrl = '/uploads'
  }
  return next
}

// 模块级缓存：getSettings 在每个请求都会调用，避免每次都 JSON.parse localStorage
let cached: AppSettings | null = null

// 其它标签页修改设置时使缓存失效
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SETTINGS_KEY) cached = null
  })
}

export function getSettings(): AppSettings {
  if (cached) return cached
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const merged = raw
      ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) }
      : { ...DEFAULT_SETTINGS }
    cached = normalizeSettings(merged)
  } catch {
    cached = normalizeSettings({ ...DEFAULT_SETTINGS })
  }
  try {
    if (sessionStorage.getItem(PREVIEW_KEY) === '1') cached.apiMode = 'mock'
  } catch {
    // 禁用会话存储时仅在当前页面保留体验状态。
  }
  return cached
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const next = { ...getSettings(), ...patch }
  try {
    if (next.apiMode === 'mock') sessionStorage.setItem(PREVIEW_KEY, '1')
    else sessionStorage.removeItem(PREVIEW_KEY)
  } catch {
    // 存储不可用时仍允许在当前页面切换。
  }
  try {
    // 体验入口只覆盖当前标签页，保留正式工作区和其它标签页的数据源。
    if (next.apiMode === 'live' || Object.keys(patch).some(key => key !== 'apiMode')) {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...next, apiMode: 'live' }))
    }
  } catch {
    // 存储不可用时使用内存配置。
  }
  cached = next
  try {
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT))
  } catch {
    // Non-browser environments do not need cross-module notifications.
  }
  return next
}

export function resetSettings(): AppSettings {
  try {
    localStorage.removeItem(SETTINGS_KEY)
    sessionStorage.removeItem(PREVIEW_KEY)
  } catch {
    // Ignore storage failures in demo mode.
  }
  cached = { ...DEFAULT_SETTINGS }
  return cached
}
