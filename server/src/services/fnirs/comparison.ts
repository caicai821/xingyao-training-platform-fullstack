import type { Report } from './reports.js'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FnirsAnalysis, FnirsSession } from '@prisma/client'
import { conflict } from '../../utils/errors.js'
import { jobPath } from './jobs.js'
import { enabled, metricKey, type behavior, type Protocol, type Summary } from './protocol.js'

// 只取本次分析已核定的自主作答。离线回放即使有刺激标记，也不能据此统计漏按。
export function independentTrials(snapshot: unknown) {
  const data = snapshot as { protocol?: Protocol; behavior?: ReturnType<typeof behavior> } | null
  if (data?.protocol?.realtime !== true || !Array.isArray(data.behavior)) return []
  const seen = new Set<string>()
  const repeated = new Set<string>()
  const trials = data.behavior.flatMap((row) => {
    const { segment, task, round, trial, expected, outcome, reactionMs } = row
    if (segment !== 1 || !task || !round || !trial) return []
    const key = [task, round, trial].join('/')
    if (seen.has(key)) repeated.add(key)
    seen.add(key)
    if (row.assistance || row.interrupted || !outcome) return []
    if (
      expected === 'PRESS'
        ? !['命中', '漏按'].includes(outcome)
        : expected !== 'WAIT' || !['正确等待', '误按'].includes(outcome)
    )
      return []
    return [
      {
        key,
        task,
        expected,
        outcome,
        reactionMs:
          outcome === '命中' && reactionMs != null && reactionMs >= 0 && reactionMs < 2000
            ? reactionMs
            : null,
      },
    ]
  })
  return trials.filter((t) => !repeated.has(t.key))
}

const width = 22
const hz = 11
// 与分析时的左闭右开窗口一致。时间来自本次采集，缺帧插入断点，保留每个实际样本。
export function overviewCurve(data: Float64Array, col: number, start: number, seconds: number) {
  const points: (number | null)[] = []
  for (let i = 0; i < data.length; i += width) {
    const t = data[i]
    if (t < start - 1e-7) continue
    if (t >= start + seconds - 1e-7) break
    if (points.length && (data[i + 1] || Math.abs(t - data[i - width] - 1 / hz) > 1e-6)) points.push(null)
    const v = data[i + col]
    points.push(Number.isFinite(v) ? v : null)
  }
  return points
}

function metricCurve(
  data: Float64Array,
  baseline: number,
  aligned: Float64Array | null,
  i: number,
  result: number,
) {
  const curve = aligned
    ? Array.from({ length: 25 * hz }, (_, j) => aligned[3 * j + i])
    : overviewCurve(data, 14 + i, baseline, 300)
  if (
    curve.length !== (aligned ? 25 : 300) * hz ||
    !curve.every((v): v is number => v !== null && Number.isFinite(v))
  ) {
    throw conflict('有效测评窗的波形不完整，请重新分析')
  }
  // 静息为总体标准差，任务曲线已扣除刺激前基线，取刺激后 5–20 秒均值。
  const values = aligned ? curve.slice(10 * hz) : curve
  const mean = values.reduce((s, v) => s + v, 0) / values.length
  const check = aligned ? mean : Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length)
  if (!Number.isFinite(check) || Math.abs(check - result) > 1e-9 * Math.max(1, Math.abs(result))) {
    throw conflict('通道波形与分析指标不一致，请重新分析')
  }
  return curve
}

async function readSignal(file: string, length: number) {
  const raw = await readFile(file).catch(() => {
    throw conflict('缺少通道波形，请重新分析后生成报告')
  })
  if (raw.length !== length * 8) throw conflict('信号帧数与分析结果不一致')
  return new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
}

export async function comparisonData(s: FnirsSession, a: FnirsAnalysis) {
  const { segments, version } = a.summary as unknown as Summary
  const report = a.report as unknown as Report
  const { eyes, posture } = s.protocol as unknown as Protocol
  // 和 makeReport 保持一致，只能使用第一段的正式指标，其他采集段单独概括质检。
  const first = segments.find((seg) => seg.segment === 1)
  if (!first?.channels.length) throw conflict('首段通道分析结果缺失')
  const folder = jobPath(s, a.id)
  const duration = first.elapsed + 1 / hz
  const channels = []
  // 同一采集段各通道共用时间轴，不重复传输 48 份时间戳。
  const axis: Record<string, (number | null)[]> = {
    task: Array.from({ length: 25 * hz }, (_, i) => i / hz - 5),
  }
  const relative = (times: (number | null)[], origin: number) =>
    times.map((t) => (t == null ? null : t - origin))
  for (const q of first.channels) {
    const channel = q.channel
    const data = await readSignal(join(folder, '1-' + channel + '.dat'), first.frames * width)
    for (let j = 0; j < data.length; j += width) {
      if (!Number.isFinite(data[j]) || (j && data[j] <= data[j - width])) {
        throw conflict('通道时间戳无效，请重新分析')
      }
    }
    if (Math.abs(data[data.length - width] - first.elapsed) > 1e-6) {
      throw conflict('通道时间与采集时长不符，请重新分析')
    }
    const light = relative(overviewCurve(data, 0, duration - 10, 10), duration)
    const rest =
      s.mode === 'REST'
        ? relative(overviewCurve(data, 0, first.baselineSeconds, 300), first.baselineSeconds)
        : []
    if (!channels.length) {
      axis.light = light
      axis.rest = rest
    } else if (
      [light, rest].some((times, i) => {
        const base = i ? axis.rest : axis.light
        return times.length !== base.length || times.some((t, j) => t !== base[j])
      })
    ) {
      throw conflict('各通道的测评时间轴不一致，请重新分析')
    }
    const metrics = []
    for (const m of first.metrics.filter((row) => row.channel === channel)) {
      const results = [0, 1, 2].map((i) => report.results[metricKey(m, i, q)])
      const task = m.item === 'STAR' || m.item === 'MEMORY'
      const aligned =
        task && results.some((r) => r?.value != null)
          ? await readSignal(join(folder, '1-' + channel + '-' + m.item + '.dat'), 25 * hz * 3)
          : null
      const components = results.map((r, i) => ({
        value: r?.value ?? null,
        reason: r?.reason ?? m.reason,
        curve: r?.value == null ? [] : metricCurve(data, first.baselineSeconds, aligned, i, r.value),
      }))
      metrics.push({ item: m.item, count: m.count, components })
    }
    const waves = q.waves.map((w) => {
      const index = [730, 808, 850].indexOf(w.wave)
      if (index < 0) throw conflict('未识别的光强波长')
      return {
        wave: w.wave,
        usable: w.usable,
        cv: w.cv,
        low: w.low,
        high: w.high,
        missing: w.missing,
        jumps: w.jumps,
        curve: overviewCurve(data, 2 + index, duration - 10, 10),
      }
    })
    channels.push({
      channel,
      source: q.source,
      detector: q.detector,
      level: q.level,
      included: q.included,
      excluded: q.excluded,
      reasons: q.reasons ?? [],
      validRatio: q.validRatio,
      waves,
      metrics,
    })
  }
  return {
    time: s.collectedAt,
    age: s.age,
    mode: s.mode,
    source: s.source,
    eyes,
    posture,
    scope: report.scope,
    rule: report.rule,
    version,
    advice: enabled('ADVICE'),
    trials: s.mode === 'TASK' ? independentTrials(a.snapshot) : [],
    baseline: first.baselineSeconds,
    channels,
    axis,
    segments: segments.map((seg) => ({
      segment: seg.segment,
      seconds: Math.round(seg.elapsed + 1 / hz),
      channels: seg.channels.length,
      good: seg.channels.filter((q) => q.level === 'GOOD' && q.included).length,
    })),
  }
}
