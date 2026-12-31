import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { badRequest } from '../../utils/errors.js'
import type { Marker, Summary } from './protocol.js'

export const query = z.strictObject({
  segment: z.coerce.number().int().min(1).max(32).default(1),
  channel: z.coerce.number().int().min(1).max(48).default(1),
  component: z.enum(['HbO', 'HbR', 'HbT']).default('HbO'),
  wave: z.enum(['730', '808', '850']).default('730'),
  stage: z.enum(['raw', 'od', 'corrected', 'motion', 'pre', 'final']).default('final'),
  start: z.coerce.number().min(0).max(3600).default(60),
  end: z.coerce.number().positive().max(3600).default(90),
  version: z.coerce.number().int().positive().optional(),
  item: z.enum(['REST', 'STAR', 'MEMORY']).optional(),
  historySessionId: z.string().max(64).optional(),
})
export type Query = z.infer<typeof query>
export const component = (q: Query) => ['HbO', 'HbR', 'HbT'].indexOf(q.component)
export function segment(summary: Summary, q: Pick<Query, 'segment'>) {
  const seg = summary.segments.find((s) => s.segment === q.segment)
  if (!seg) throw badRequest('采集段不存在')
  return seg
}
const width = 22
const hz = 11
const tolerance = 1e-7

// 封存段时间戳严格递增。按实际时间定位左边界，滑窗不用每次从首帧重扫。
function frameOffset(data: Float64Array, time: number) {
  let lo = 0, hi = Math.floor(data.length / width)
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (data[mid * width] < time - tolerance) lo = mid + 1
    else hi = mid
  }
  return lo * width
}

// 每段首帧为 0 秒。按标称采样网格独立计算 [start, end) 应有点数，不能用实际帧数掩盖缺帧。
const sampleIndex = (time: number) => Math.ceil((time - tolerance) * hz)

const readChannel = async (folder: string, q: Query, c: number) => {
  const b = await readFile(path.join(folder, q.segment + '-' + c + '.dat'))
  return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}
export function statistics(
  data: Float64Array,
  col: number,
  start: number,
  end: number,
  base?: number | null,
) {
  const expected = sampleIndex(end) - sampleIndex(start)
  let n = 0,
    sum = 0,
    peak = -Infinity,
    min = Infinity,
    peakAt = 0,
    avg = 0,
    m2 = 0,
    meanX = 0,
    xx = 0,
    xy = 0,
    last = 0,
    broken = false
  for (let i = frameOffset(data, start); i < data.length; i += width) {
    const t = data[i]
    if (t >= end - tolerance) break
    const y = data[i + col]
    if (!Number.isFinite(y)) {
      broken = true
      continue
    }
    if (n && (data[i + 1] || Math.abs(t - last - 1 / hz) > 1e-6)) broken = true
    last = t
    n++
    sum += y
    if (y > peak) {
      peak = y
      peakAt = t - start
    }
    min = Math.min(min, y)
    const dx = t - meanX,
      dy = y - avg
    meanX += dx / n
    avg += dy / n
    m2 += dy * (y - avg)
    xx += dx * (t - meanX)
    xy += dx * (y - avg)
  }
  if (n !== expected || broken || n < 2) return { n, expected, reason: '窗口有缺口或有效点不足', stats: null }
  return {
    n,
    expected,
    reason: null,
    stats: {
      mean: avg,
      relative: base == null ? null : avg - base,
      sd: Math.sqrt(m2 / n),
      max: peak,
      min,
      range: peak - min,
      slope: xy / xx,
      area: sum / hz,
      peakAt,
    },
  }
}
export function windowReason(markers: Marker[], a: number, b: number) {
  for (const event of markers) {
    const t = event.time
    if (
      ['DISTURBANCE', 'INTERRUPT', 'ABORT', 'PROMPT', 'TOLD', 'PROXY'].includes(event.kind) &&
      t < b &&
      (event.kind === 'ABORT' || (event.end ?? t) >= a)
    )
      return '窗内含干扰或辅助'
    if (event.kind === 'REST' || event.kind === 'END' || (event.kind === 'STIMULUS' && event.trial === 1)) {
      if ((t > a && t < b) || (event.end != null && event.end > a && event.end < b)) return '跨越采集条件边界'
    }
  }
  return null
}
export async function features(folder: string, summary: Summary, q: Query, events: Marker[]) {
  const seg = segment(summary, q)
  if (q.stage !== 'final' || q.end <= q.start || q.end - q.start > 1200 + tolerance)
    throw badRequest('特征仅支持有效的离线最终浓度窗')
  const col = 14 + component(q)
  const markers = events.filter((e) => e.segment === q.segment)
  const matrix = []
  const trend = []
  for (const qc of seg.channels) {
    const data = await readChannel(folder, q, qc.channel)
    const base =
      seg.elapsed >= seg.baselineSeconds ? statistics(data, col, 0, seg.baselineSeconds).stats?.mean : null
    const calc = (a: number, b: number) => {
      const result = statistics(data, col, a, b, base)
      const reason = windowReason(markers, a, b)
      if (reason) return { ...result, stats: null, reason }
      return qc.included ? result : { ...result, stats: null, reason: '质检未纳入或人工排除' }
    }
    matrix.push({ channel: qc.channel, level: qc.level, ...calc(q.start, q.end) })
    if (qc.channel === q.channel)
      for (let start = q.start; start + 20 <= q.end + 1e-8; start += 5) {
        trend.push({ mid: start + 10, ...calc(start, start + 20) })
      }
  }
  return {
    matrix,
    trend,
    component: q.component,
    stage: q.stage,
    version: 'window-1',
    start: q.start,
    end: q.end,
  }
}
export async function series(folder: string, summary: Summary, q: Query) {
  segment(summary, q)
  if (q.end <= q.start || q.end - q.start > 120 + tolerance) throw badRequest('曲线窗口须在 120 秒以内')
  const data = await readChannel(folder, q, q.channel)
  const wave = ['730', '808', '850'].indexOf(q.wave)
  const col =
    q.stage === 'motion'
      ? 17 + wave
      : { raw: 2, od: 5, corrected: 8, pre: 11, final: 14 }[q.stage] +
        (['pre', 'final'].includes(q.stage) ? component(q) : wave)
  const points = []
  for (let i = frameOffset(data, q.start); i < data.length; i += width) {
    if (data[i] >= q.end - tolerance) break
    const motion =
      q.stage === 'motion' || ['raw', 'od', 'corrected'].includes(q.stage)
        ? data[i + 17 + wave]
        : Math.max(data[i + 17], data[i + 19])
    points.push([
      data[i],
      Number.isFinite(data[i + col]) ? data[i + col] : null,
      data[i + 1],
      data[i + 20],
      data[i + 21],
      Number.isFinite(motion) && motion > 0 ? 1 : 0,
    ])
  }
  return {
    points,
    stage: q.stage,
    unit:
      q.stage === 'raw'
        ? '光强'
        : q.stage === 'motion'
          ? '强降权标记'
          : ['od', 'corrected'].includes(q.stage)
            ? 'ΔOD'
            : 'µmol/L',
  }
}
export async function aligned(folder: string, q: Query) {
  if (!q.item || q.item === 'REST') return null
  const data = await readFile(path.join(folder, q.segment + '-' + q.channel + '-' + q.item + '.dat'))
  return Array.from({ length: data.length / 24 }, (_, i) => [
    i / hz - 5,
    data.readDoubleLE(i * 24 + component(q) * 8),
  ])
}
// 总览轨迹按等间隔抽稀，保留 11 Hz 原始顺序并固定包含末帧，供全段三联图使用。
const TRACE_LIMIT = 900
export async function trace(folder: string, summary: Summary, q: Query) {
  const seg = segment(summary, q)
  const data = await readChannel(folder, q, q.channel)
  const frames = Math.floor(data.length / width)
  const step = Math.max(1, Math.ceil(frames / TRACE_LIMIT))
  const pick = (index: number, col: number) => {
    const value = data[index * width + col]
    return Number.isFinite(value) ? value : null
  }
  const indexes: number[] = []
  for (let index = 0; index < frames; index += step) indexes.push(index)
  if (frames && indexes.at(-1) !== frames - 1) indexes.push(frames - 1)
  const breaks = new Set<number>()
  let previous = 0
  for (const index of indexes) {
    for (let frame = previous + 1; frame <= index; frame++) {
      if (data[frame * width + 1]) {
        breaks.add(index)
        break
      }
    }
    previous = index
  }
  const rows = (col: number) => indexes.map((index, i) => {
    const point: [number, number | null, number | null, number | null, gap?: 0 | 1, mask?: number] =
      [data[index * width], pick(index, col), pick(index, col + 1), pick(index, col + 2)]
    if (breaks.has(index)) {
      point[4] = 1
      return point
    }
    // 仅检查被跳过的帧。保留当前帧读数，用低三位标记分别需要断开的曲线。
    let mask = 0
    for (let frame = (indexes[i - 1] ?? 0) + 1; frame < index && mask !== 7; frame++) {
      const offset = frame * width + col
      for (let k = 0; k < 3; k++) {
        if (!Number.isFinite(data[offset + k])) mask |= 1 << k
      }
    }
    if (mask) {
      point[4] = 0
      point[5] = mask
    }
    return point
  })
  return {
    channel: q.channel,
    segment: q.segment,
    frames: seg.frames,
    elapsed: seg.elapsed,
    hz,
    downsample: step,
    waves: [730, 808, 850],
    components: ['HbO', 'HbR', 'HbT'],
    raw: rows(2),
    od: rows(5),
    corrected: rows(8),
    final: rows(14),
  }
}
