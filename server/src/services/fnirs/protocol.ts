import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { badRequest } from '../../utils/errors.js'

export const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v))
export const layout = 'a0b0cf2534080673081b020d9cbb953c0123ee4755298816b3262529dca67315'
export const processing = 'toolkit-1/final/11Hz/730-808-850/ppf6/tddr/lp0.2/v1'
export const lab = () => process.env.FNIRS_LAB === 'true'
export const huichuangReplay = 'HUICHUANG_REPLAY'
export const memberSources = ['HUICHUANG', 'UPLOAD']
export const memberSimulation = 'SIMULATION'
export const historySources = (source: string) =>
  source === memberSimulation ? { equals: memberSimulation }
    : memberSources.includes(source) ? { in: memberSources } : { not: memberSimulation }
export const enabled = (flag: 'REST' | 'TASK' | 'REFERENCE' | 'ADVICE' | 'NARRATIVE') =>
  process.env['FNIRS_' + flag] !== 'false'
export const modes = z.enum(['REST', 'TASK', 'UNKNOWN'])
export const tasks = z.enum(['STAR', 'MEMORY'])
export const channel = z.number().int().min(1).max(48)
export const input = z.strictObject({
  requestId: z.uuid(),
  mode: modes,
  age: z.number().int().min(6).max(11),
  source: z.enum(['SAMPLE', 'UPLOAD', 'SYNTHETIC', 'LOOPBACK', huichuangReplay]),
  eyes: z.enum(['OPEN', 'CLOSED']).default('OPEN'),
  posture: z.enum(['SITTING', 'SUPINE']).default('SITTING'),
  baseline: z.union([z.literal(60), z.literal(300), z.literal(600)]).default(60),
  realtime: z.boolean().default(false),
  collectedAt: z.iso.datetime().optional(),
})
export const event = z
  .strictObject({
    kind: z.enum([
      'REST',
      'STIMULUS',
      'END',
      'ANSWER',
      'PROMPT',
      'PROXY',
      'TOLD',
      'INTERRUPT',
      'DISTURBANCE',
      'ABORT',
    ]),
    time: z.number().min(0).max(3600),
    end: z.number().max(3600).optional(),
    segment: z.number().int().positive().max(32).default(1),
    task: tasks.optional(),
    round: z.number().int().min(1).max(3).optional(),
    trial: z.number().int().min(1).max(10).optional(),
    shape: z.enum(['STAR', 'CIRCLE', 'TRIANGLE']).optional(),
    expected: z.enum(['PRESS', 'WAIT', 'OBSERVE']).optional(),
    atMs: z.number().nonnegative().optional(),
    action: z.enum(['SPACE', 'TOUCH', 'TEACHER']).optional(),
  })
  .refine((e) => e.end === undefined || e.end > e.time, '事件结束须晚于开始')
export type Marker = z.infer<typeof event> & { clock: string }
export function protocol(data: z.infer<typeof input>) {
  const { mode, baseline, source, realtime, eyes, posture } = data
  if (
    (source !== 'UPLOAD' && (mode === 'UNKNOWN') !== (source === 'SAMPLE')) ||
    (source === huichuangReplay && mode !== 'REST') ||
    (realtime && source !== 'LOOPBACK') ||
    (source === 'SAMPLE' && baseline !== 60) ||
    (mode === 'TASK' && eyes !== 'OPEN')
  )
    throw badRequest('输入来源、模式或协议不一致')
  const items =
    mode === 'REST'
      ? [{ id: 'REST', required: [1, 2], minimum: 36 }]
      : mode === 'TASK'
        ? [
            { id: 'STAR', required: [1, 2], minimum: 36 },
            { id: 'MEMORY', required: [2, 3], minimum: 36 },
          ]
        : []
  return {
    id: 'lab-' + mode + '-1',
    mode,
    baseline,
    realtime,
    eyes,
    posture,
    items,
    executed: items.map((i) => i.id),
    processing,
    layout,
    input: 'KEYBOARD',
    duration: baseline + (mode === 'REST' ? 310 : 270),
  }
}
export type Protocol = ReturnType<typeof protocol>
export type Trace = {
  channel: number
  band: string
  issues: string[]
  valid: number
  expected: number
  valid808: number
  cvPercent: number | null
}
export type Capture = {
  sha256: string
  bytes: number
  source: string
  phase: string
  complete: boolean
  identical: boolean
  incomplete: boolean
  skipped: number
  rejected: number
  stopped: boolean
  quality?: Trace[]
  segments: {
    segment: number
    frames: number
    signalsHash?: string
    elapsed: number
    gaps: number
    missing: number
    timing: number
    probes: {
      number: number
      source: number
      detector: number
      sx: number
      sy: number
      dx: number
      dy: number
    }[]
  }[]
}
export function checkItems(p: Protocol, traces: Trace[]) {
  const good = traces.filter((t) => t.band === 'good' && t.expected === 110 && t.valid === 110)
  return p.items.map((item) => {
    const missing = item.required.filter((c) => !good.some((t) => t.channel === c))
    return { ...item, available: good.length, missing, ok: !missing.length && good.length >= item.minimum }
  })
}
export function schedule(p: Protocol): Marker[] {
  const list: Marker[] = []
  const base = { segment: 1, clock: 'SYNTHETIC_SYNC' }
  if (p.mode === 'REST') return [{ ...base, kind: 'REST', time: p.baseline, end: p.baseline + 300 }]
  const circles = [
    [2, 5, 8],
    [1, 4, 7],
    [1, 3, 6, 9],
  ]
  const shapes = [
    'STAR',
    'CIRCLE',
    'CIRCLE',
    'TRIANGLE',
    'STAR',
    'STAR',
    'CIRCLE',
    'TRIANGLE',
    'TRIANGLE',
    'CIRCLE',
  ] as const
  for (const [index, id] of p.executed.entries()) {
    const task = tasks.parse(id)
    for (const [r, offset] of [0, 35, 75].entries()) {
      const start = p.baseline + index * 150 + offset
      for (let i = 0; i < 10; i++) {
        const shape = task === 'STAR' ? (circles[r].includes(i) ? 'CIRCLE' : 'STAR') : shapes[i]
        const press = task === 'STAR' ? shape === 'STAR' : i > 0 && shape === shapes[i - 1]
        list.push({
          ...base,
          kind: 'STIMULUS',
          task,
          round: r + 1,
          trial: i + 1,
          shape,
          time: start + 2 * i,
          expected: task === 'MEMORY' && !i ? 'OBSERVE' : press ? 'PRESS' : 'WAIT',
        })
      }
      list.push({ ...base, kind: 'END', task, round: r + 1, time: start + 20 })
    }
  }
  return list
}
export function scope(p: Protocol, age: number) {
  return [
    p.id,
    p.baseline,
    p.eyes,
    p.posture,
    p.input,
    p.processing,
    p.layout,
    p.executed.join('+'),
    age <= 8 ? '6-8' : '9-11',
  ].join('|')
}
// 作答统计只描述过程。没有实际按键采集的信号回放不计漏按。
export function behavior(events: Marker[], realtime: boolean) {
  return events
    .filter((e) => e.kind === 'STIMULUS')
    .map((m) => {
      const same = (e: Marker) => e.segment === m.segment && e.task === m.task && e.round === m.round
      const stop = events.find((e) => same(e) && e.kind === 'END')
      const end = m.time + 2
      const actions = events.filter((e) => e.segment === m.segment && e.time >= m.time && e.time < end)
      const answer = actions.find((e) => e.kind === 'ANSWER' && same(e) && e.trial === m.trial)
      const interrupted = events.some(
        (e) =>
          e.segment === m.segment &&
          e.time < end &&
          (e.kind === 'ABORT' ||
            (['INTERRUPT', 'DISTURBANCE'].includes(e.kind) && (e.end ?? e.time) >= m.time)),
      )
      const assisted = actions.find((e) => ['PROXY', 'PROMPT', 'TOLD'].includes(e.kind))
      const valid =
        realtime && !!stop && stop.time >= end - 0.05 && !interrupted && !assisted && m.expected !== 'OBSERVE'
      const outcome = !valid
        ? null
        : m.expected === 'PRESS'
          ? answer
            ? '命中'
            : '漏按'
          : answer
            ? '误按'
            : '正确等待'
      return {
        segment: m.segment,
        task: m.task,
        round: m.round,
        trial: m.trial,
        expected: m.expected,
        assistance: assisted?.kind,
        interrupted,
        outcome,
        reactionMs: valid && answer ? (answer.time - m.time) * 1000 : null,
      }
    })
}
export type Metric = {
  channel: number
  item: string
  values: number[] | null
  reason: string | null
  count: number
  rounds: unknown[]
}
export type Quality = {
  channel: number
  source: number
  detector: number
  level: string
  included: boolean
  excluded?: boolean
  ppf: number
  distanceMm?: number
  sx?: number
  sy?: number
  dx?: number
  dy?: number
  expected?: number
  paired?: number
  validCount?: number
  rawRatio?: number
  validRatio?: number
  motionCount?: number
  jumpCount?: number
  reasons?: string[]
  waves: {
    wave: number
    usable: boolean
    cv?: number | null
    low?: number
    high?: number
    missing?: number
    jumps?: number
    referenceCount?: number
    reference?: number | null
  }[]
}
export type Summary = {
  version: string
  numpy?: string
  scipy?: string
  hz?: number
  segments: {
    segment: number
    frames: number
    elapsed: number
    layout: string
    baselineSeconds: number
    baselineComplete?: boolean
    baselineCount?: number
    gaps?: number
    inputHash?: string
    settings?: Record<string, unknown>
    minimumFilterSamples?: number
    nominalHz?: number
    extinction?: number[][]
    extinctionSource?: string
    homer3?: string
    channels: Quality[]
    metrics: Metric[]
  }[]
}
export function metricKey(m: Metric, component: number, q: Quality) {
  return [m.item, 'S' + q.source + '-D' + q.detector, ['HbO', 'HbR', 'HbT'][component]].join('/')
}
