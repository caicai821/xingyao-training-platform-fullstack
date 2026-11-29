import type { AppSettings } from '@/types'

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
  showDemoBadge: true,
}

/**
 * 开发环境的历史配置迁移：
 * 早期 .env 把 API 写死为 http://localhost:4000，页面若从 127.0.0.1 打开，
 * 会变成跨站请求，SameSite=Lax 的会话 Cookie 被浏览器丢弃，表现为“登录成功但不跳转”。
 * 这里把旧的本地绝对地址改回同源相对路径，由 Vite 的 /api 代理转发。
 */
function normalizeDevSettings(settings: AppSettings): AppSettings {
  if (!env.DEV) return settings
  const localBase = /^https?:\/\/(?:localhost|127\.0\.0\.1):4000\/api\/v1\/?$/i
  const localUpload = /^https?:\/\/(?:localhost|127\.0\.0\.1):4000\/api\/v1\/uploads\/?$/i
  const legacyRelativeUpload = /^\/api\/v1\/uploads\/?$/i
  const next = { ...settings }
  if (localBase.test(next.apiBaseUrl.trim())) next.apiBaseUrl = '/api/v1'
  if (
    localUpload.test(next.uploadUrl.trim()) ||
    legacyRelativeUpload.test(next.uploadUrl.trim())
  ) {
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
    cached = normalizeDevSettings(merged)
  } catch {
    cached = normalizeDevSettings({ ...DEFAULT_SETTINGS })
  }
  return cached
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const next = { ...getSettings(), ...patch }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  } catch {
    // Storage may be unavailable; settings remain limited to this session.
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
  } catch {
    // Ignore storage failures in demo mode.
  }
  cached = { ...DEFAULT_SETTINGS }
  return cached
}
