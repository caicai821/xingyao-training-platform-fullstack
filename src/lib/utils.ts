import clsx, { type ClassValue } from 'clsx'

const fontSizeClass =
  /^text-(?:xs|sm|base|lg|xl|[2-9]xl|display|page|section|title|body|label|caption|\[[\d.]+(?:px|rem|em)\])$/

function conflictKey(token: string): string | null {
  const clean = token.endsWith('!') ? token.slice(0, -1) : token
  const colon = clean.lastIndexOf(':')
  const variant = colon === -1 ? '' : clean.slice(0, colon + 1)
  const core = colon === -1 ? clean : clean.slice(colon + 1)

  if (core.startsWith('h-')) return `${variant}h`
  const padding = /^(p(?:[trblxy])?)-/.exec(core)
  if (padding) return `${variant}padding:${padding[1]}`
  if (core.startsWith('rounded-')) return `${variant}rounded`
  if (fontSizeClass.test(core)) return `${variant}text`
  return null
}

export function cn(...inputs: ClassValue[]) {
  const result: string[] = []
  const positions = new Map<string, number>()
  for (const token of clsx(inputs).split(/\s+/).filter(Boolean)) {
    const key = conflictKey(token)
    if (key === null) {
      result.push(token)
      continue
    }
    const existing = positions.get(key)
    if (existing === undefined) {
      positions.set(key, result.length)
      result.push(token)
    } else {
      result[existing] = token
    }
  }
  return result.join(' ')
}

export function newRequestId(): string {
  if (window.crypto.randomUUID) return window.crypto.randomUUID()
  const bytes = window.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function uid(prefix = 'id') {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}_${random}`
}

const pad = (n: number) => String(n).padStart(2, '0')

export function formatDate(value?: string) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function formatDateTime(value?: string) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${formatDate(value)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function relativeTime(value?: string) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const diff = Date.now() - d.getTime()
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < 0) return formatDate(value)
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 2 * day) return '昨天'
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return formatDate(value)
}

export function todayLabel() {
  const d = new Date()
  const weeks = ['日', '一', '二', '三', '四', '五', '六']
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 周${weeks[d.getDay()]}`
}

export function averageScore(values: number[]) {
  if (!values.length) return 0
  return Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function hashString(value: string) {
  let hash = 0
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

export function groupById<T>(items: T[], key: (item: T) => string | undefined) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const id = key(item)
    if (id === undefined) continue
    const group = groups.get(id)
    if (group) group.push(item)
    else groups.set(id, [item])
  }
  return groups
}

export function parseTags(value: string) {
  return Array.from(
    new Set(
      value
        .split(/[,，、;\n]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  )
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export function truncate(value: string, length = 90) {
  if (value.length <= length) return value
  return `${value.slice(0, length)}…`
}
