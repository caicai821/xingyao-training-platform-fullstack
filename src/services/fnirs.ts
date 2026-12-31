import { useEffect, useState } from 'react'
import { ApiError, apiRequest, errorMessageOf } from './http'

export const fnirs = <T>(path: string, body?: unknown, signal?: AbortSignal) =>
  apiRequest<T>('/fnirs' + path, {
    signal,
    ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}),
  })
export function useFnirs<T>(path: string | null, refresh = 0, interval = 0) {
  const [result, set] = useState<{ path: string; data?: T; error?: string }>()
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let timer: number | undefined
    const get = async () => {
      try {
        const data = await fnirs<T>(path, undefined, controller.signal)
        if (!controller.signal.aborted) set({ path, data })
      } catch (e) {
        if (controller.signal.aborted) return
        // 只有同一资源的暂时故障才保留快照。权限失效或资源已删除时立即撤下。
        const transient = e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500)
        set(previous => ({
          path, error: errorMessageOf(e),
          data: transient && previous?.path === path ? previous.data : undefined,
        }))
      } finally {
        if (interval && !controller.signal.aborted) timer = window.setTimeout(get, interval)
      }
    }
    void get()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [path, refresh, interval])
  return result && result.path === path ? result : { data: undefined, error: undefined }
}
export const modes: Record<string, string> = {
  REST: '静息态',
  TASK: '任务态',
  UNKNOWN: '信号复核',
  STAR: '寻找星星',
  MEMORY: '图形记忆',
}
export const huichuangReplay = 'HUICHUANG_REPLAY'
export const memberSimulation = 'SIMULATION'
export const states: Record<string, string> = {
  PREPARED: '已准备',
  PREVIEW: '预采集中',
  REVIEW: '佩戴复查',
  READY: '准备正式接收',
  FORMAL: '正式接收',
  SEALED: '已封存',
  ANALYZING: '离线分析中',
  COMPLETE: '已完成',
  INTERRUPTED: '接收中断',
  FAILED: '分析失败',
  CANCELLED: '已取消',
}
export const fmt = (v: number | null | undefined, digits = 5) => (v == null ? '—' : v.toFixed(digits))
export const date = (s: string) => new Date(s).toLocaleString('zh-CN', { hour12: false })
export type Subject = {
  id: string
  name: string
  code?: string
  archived?: boolean
  recordedCount?: number
  hasSimulation?: boolean
  view: boolean
  collect: boolean
  export: boolean
  synthetic: boolean
}
export type Session = {
  id: string
  mode: string
  own: boolean
  age: number
  source: string
  state: string
  revision: number
  latest?: { version: number; revision: number }
  collectedAt: string
  error?: string
  protocol: {
    eyes: string
    posture: string
    baseline: number
    duration: number
    realtime: boolean
    executed: string[]
    id: string
  }
  versions: { version: number; revision: number }[]
  sequence: number
  exclusions: { channel: number; reason: string }[]
  schedule: Marker[]
  captures: {
    id: string
    phase: string
    checks: { id: string; missing: number[]; ok: boolean; minimum: number; available: number }[]
    manifest: {
      sha256: string
      bytes: number
      complete: boolean
      incomplete: boolean
      rejected: number
      skipped: number
      segments: { segment: number; frames: number; elapsed: number; gaps: number; missing?: number; timing?: number }[]
      template?: {
        wavelengths: number[]
        dataWavelengths: number[]
        mismatch: boolean
        geometryMatch: boolean
        digest?: string
      }
    }
  }[]
}
export type Marker = {
  time: number
  end?: number
  kind: string
  task?: string
  round?: number
  shape?: string
  expected?: string
  trial?: number
  clock?: string
  sequence?: number
  frame?: number | null
  offsetMs?: number | null
  segment?: number
  action?: string
}
export type Quality = {
  channel: number
  source: number
  detector: number
  level: string
  included: boolean
  excluded?: boolean
  reasons: string[]
  paired: number
  expected: number
  rawRatio?: number
  validRatio?: number
  validCount: number
  motionCount?: number
  jumpCount?: number
  distanceMm: number
  ppf: number
  sx: number
  sy: number
  dx: number
  dy: number
  waves: {
    wave: number
    cv: number | null
    low: number
    high: number
    missing: number
    jumps: number
    referenceCount: number
    reference: number | null
    usable: boolean
  }[]
}
export type Point = [number, number | null, number?, number?, number?, number?]
export type Measure = {
  item: string
  value: number | null
  reason: string | null
  count: number
  previous: number | null
  change: number | null
  delta: number | null
  direction: string
  advice: string | null
  basis: string | null
  historyId: string | null
  excess: number | null
  rounds: { round: number; start: number; reason: string | null; change?: number[] }[]
  reference: {
    center: number
    lower: number
    upper: number
    n: number
    band?: [number, number, number][]
  } | null
}
export type Report = {
  source: string
  stale: boolean
  version: number
  reference: string | null
  rule: string
  processing: string
  provenance?: {
    toolkit: string
    hz: number | null
    numpy: string | null
    scipy: string | null
    homer3: string | null
    extinction: number[][] | null
    extinctionSource: string | null
    minimumFilterSamples: number | null
    settings: Record<string, unknown> | null
    inputHash: string | null
    layout: string | null
  }
  segments: number[]
  behavior?: {
    task: string
    round: number
    trial: number
    outcome?: string
    reactionMs: number | null
    assistance?: string
  }[]
  segment: {
    frames: number
    elapsed: number
    baselineSeconds: number
    baselineCount: number
    baselineComplete: boolean
    gaps: number
  }
  channels: Quality[]
  items: Measure[]
  current: Point[] | null
  previous: Point[] | null
}
export type WindowStats = {
  n: number
  expected: number
  stats: Record<string, number> | null
  reason: string | null
}
export type Features = {
  matrix: (WindowStats & { channel: number; level: string })[]
  trend: (WindowStats & { mid: number })[]
  component?: string
  stage?: string
  start?: number
  end?: number
}
export type RecordedFrame = {
  frame: number | null
  deviceMs: number | null
  elapsed: number | null
  receivedEpochMs: number | null
  gapBefore: boolean | null
  intensity: (number | null)[]
  quality: (string | null)[]
}
// gap 表示整帧缺口，mask 的低三位分别对应前三条曲线在抽稀间隔内的缺测。
export type TraceRow = [number, number | null, number | null, number | null, gap?: 0 | 1, mask?: number]
export type Trace = {
  channel: number
  segment: number
  frames: number
  elapsed: number
  hz: number
  downsample: number
  waves: number[]
  components: string[]
  raw: TraceRow[]
  od: TraceRow[]
  corrected: TraceRow[]
  final: TraceRow[]
}
