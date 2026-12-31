import { z } from 'zod'
import type { FnirsSession, PrismaClient } from '@prisma/client'
import { badRequest, notFound } from '../../utils/errors.js'
import {
  enabled,
  input,
  layout,
  historySources,
  memberSimulation,
  memberSources,
  metricKey,
  processing,
  protocol,
  scope,
  type Protocol,
  type Summary,
} from './protocol.js'

const label = z.string().trim().min(1).max(120)
export const manifestSchema = z.strictObject({
  version: label,
  source: label,
  authorization: label,
  approval: label,
  inclusion: label,
  device: z.literal('NirScan-48-LAB'),
  synthetic: z.literal(true),
  processing: z.literal(processing),
  layout: z.literal(layout),
  mode: z.enum(['REST', 'TASK']),
  eyes: z.enum(['OPEN', 'CLOSED']),
  posture: z.enum(['SITTING', 'SUPINE']),
  ageGroup: z.enum(['6-8', '9-11']),
  interval: z.literal('P05-P95'),
  unit: z.literal('µmol/L'),
  window: z.enum(['SD[60;360)', 'MEAN[5;20)-MEAN[-5;0)']),
  metricVersion: z.literal('lab-1'),
  input: z.literal('KEYBOARD'),
  baseline: z.literal(60),
})
type Manifest = z.infer<typeof manifestSchema>
export type Bounds = {
  center: number
  lower: number
  upper: number
  n: number
  band?: [number, number, number][]
}
export type Library = Record<string, Bounds>
const header = 'item,pairId,component,n,center,lower,upper,tSec'
export function example(mode: 'REST' | 'TASK', pairs: string[]) {
  const manifest: Manifest = {
    version: mode + '-lab-1',
    source: '独立合成汇总',
    authorization: '限软件验收',
    approval: 'LAB-1',
    inclusion: '合成样本',
    synthetic: true,
    device: 'NirScan-48-LAB',
    processing,
    layout,
    mode,
    eyes: 'OPEN',
    posture: 'SITTING',
    ageGroup: '6-8',
    interval: 'P05-P95',
    unit: 'µmol/L',
    metricVersion: 'lab-1',
    input: 'KEYBOARD',
    baseline: 60,
    window: mode === 'REST' ? 'SD[60;360)' : 'MEAN[5;20)-MEAN[-5;0)',
  }
  const rows = [header]
  for (const item of mode === 'REST' ? ['REST'] : ['STAR', 'MEMORY'])
    for (const pair of pairs)
      for (const component of ['HbO', 'HbR', 'HbT']) {
        const center = mode === 'REST' ? 0.06 : 0
        const prefix = [item, pair, component, 40].join(',')
        rows.push([prefix, center, center - 0.04, center + 0.04, ''].join(','))
        if (mode === 'TASK' && pair === pairs[0])
          for (let t = -5; t < 20; t++) {
            const x = 0.03 * Math.sin(t / 6)
            rows.push([prefix, x, x - 0.05, x + 0.05, t].join(','))
          }
      }
  return { manifest, csv: rows.join('\n') }
}
export function parseLibrary(m: Manifest, csv: string, pairs: string[]) {
  const p = protocol(
    input.parse({
      mode: m.mode,
      eyes: m.eyes,
      posture: m.posture,
      age: 8,
      source: 'SYNTHETIC',
      requestId: '00000000-0000-4000-8000-000000000001',
    }),
  )
  if ((m.mode === 'REST') !== m.window.startsWith('SD')) throw badRequest('协议与指标窗口不一致')
  const lines = csv
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
  if (lines.shift() !== header || !lines.length) throw badRequest('第 1 行须使用汇总模板，禁止个人明细')
  const metrics: Library = {}
  for (const [i, line] of lines.entries()) {
    const cols = line.split(',').map((s) => s.trim())
    const [item, pair, hb] = cols
    const [n, center, lower, upper, t] = cols.slice(3).map(Number)
    const key = [item, pair, hb].join('/')
    const invalid = (msg: string) => badRequest('第 ' + (i + 2) + ' 行' + msg)
    if (
      cols.length !== 8 ||
      cols.slice(0, 7).some((v) => !v) ||
      !p.executed.includes(item) ||
      !pairs.includes(pair) ||
      !['HbO', 'HbR', 'HbT'].includes(hb)
    )
      throw invalid('项目、光路或分量不匹配')
    if (
      !Number.isSafeInteger(n) ||
      n < 2 ||
      ![center, lower, upper].every(Number.isFinite) ||
      lower > center ||
      center > upper ||
      (m.mode === 'REST' && lower < 0)
    )
      throw invalid('人数或参考区间无效')
    if (cols[7]) {
      const row = metrics[key]
      if (
        !row ||
        row.n !== n ||
        m.mode !== 'TASK' ||
        !Number.isFinite(t) ||
        t < -5 ||
        t >= 20 ||
        (row.band?.at(-1)?.[0] ?? -6) >= t
      )
        throw invalid('时间轴或配套汇总值无效')
      row.band ??= []
      row.band.push([t, lower, upper])
    } else {
      if (metrics[key]) throw invalid('重复光路指标')
      metrics[key] = { n, center, lower, upper }
    }
  }
  return { metrics, scope: scope(p, m.ageGroup === '6-8' ? 8 : 9) }
}

export function compare(value: number | null, bounds?: Bounds, previous?: number | null) {
  const direction =
    value == null || !bounds ? null : value < bounds.lower ? 'LOW' : value > bounds.upper ? 'HIGH' : 'IN'
  return {
    value,
    reference: bounds ?? null,
    previous: previous ?? null,
    direction,
    excess: !bounds || value == null ? null : Math.max(bounds.lower - value, value - bounds.upper, 0),
    delta: value != null && bounds ? value - bounds.center : null,
    change: value != null && previous != null ? value - previous : null,
  }
}
type Result = ReturnType<typeof compare> & {
  reason: string | null
  advice: string | null
  historyId: string | null
  basis: string | null
}
export type Report = {
  reference: string | null
  scope: string
  rule: string
  results: Record<string, Result>
}
function review(
  report: Report,
  key: string,
  current: Pick<Result, 'direction' | 'reason'>,
  preceding: { snapshot: Report; collectedAt: Date } | undefined,
  allowAdvice: boolean,
): Pick<Result, 'advice' | 'basis'> {
  if (!allowAdvice || !enabled('ADVICE')) return { advice: null, basis: null }
  if (current.reason) return { advice: '核查采集条件与质检', basis: null }
  if (current.direction !== 'HIGH' && current.direction !== 'LOW') return { advice: null, basis: null }
  const last = preceding?.snapshot.results[key]
  if (
    preceding && last?.value != null && last.direction === current.direction &&
    preceding.snapshot.reference === report.reference && preceding.snapshot.rule === report.rule
  ) {
    return { advice: '连续同向越界，重点复核', basis: preceding.collectedAt.toISOString() }
  }
  return { advice: '按相同条件复核', basis: null }
}

export async function makeReport(db: PrismaClient, s: FnirsSession, summary: Summary): Promise<Report> {
  const p = s.protocol as unknown as Protocol
  const key = scope(p, s.age)
  const memberRecording = memberSources.includes(s.source)
  const simulation = s.source === memberSimulation
  const ref = !memberRecording && !simulation && enabled('REFERENCE')
    ? await db.fnirsReference.findUnique({ where: { activeScope: key } })
    : null
  const library = ref?.metrics as unknown as Library | undefined
  const report: Report = { scope: key, reference: ref?.version ?? null, rule: 'lab-review-1', results: {} }
  if (s.mode === 'UNKNOWN') return report
  const older = await db.fnirsSession.findMany({
    where: {
      subjectId: s.subjectId,
      mode: s.mode,
      source: historySources(s.source),
      collectedAt: { lt: s.collectedAt },
      analyses: { some: {} },
    },
    orderBy: { collectedAt: 'desc' },
    select: {
      id: true,
      collectedAt: true,
      revision: true,
      analyses: { take: 1, orderBy: { version: 'desc' }, select: { report: true, revision: true } },
    },
  })
  const histories = older.flatMap((h) => {
    const prev = h.analyses[0]
    const snapshot = prev.report as unknown as Report
    return prev.revision === h.revision && snapshot.scope === key ? [{ ...h, snapshot }] : []
  })
  const segment = summary.segments[0]
  for (const m of segment.metrics) {
    const q = segment.channels[m.channel - 1]
    const invalid =
      segment.layout !== layout ||
      p.processing !== processing ||
      q.ppf !== 6 ||
      !q.included ||
      q.level !== 'GOOD'
    for (let index = 0; index < 3; index++) {
      const id = metricKey(m, index, q)
      const reason = m.reason || (invalid ? '布局、处理或质量不匹配' : null)
      const value = reason ? null : (m.values?.[index] ?? null)
      const h = histories.find((h) => h.snapshot.results[id]?.value != null)
      const last = h?.snapshot.results[id]
      const comparison = compare(value, library?.[id], last?.value)
      report.results[id] = {
        ...comparison,
        reason,
        historyId: h?.id ?? null,
        ...review(report, id, { direction: comparison.direction, reason }, h, !simulation),
      }
    }
  }
  return report
}

export async function selectHistory(db: PrismaClient, s: FnirsSession, report: Report, id: string) {
  const old = await db.fnirsSession.findFirst({
    where: {
      id,
      subjectId: s.subjectId,
      mode: s.mode,
      source: historySources(s.source),
      collectedAt: { lt: s.collectedAt },
    },
    select: {
      collectedAt: true,
      revision: true,
      analyses: {
        orderBy: { version: 'desc' }, take: 1,
        select: { id: true, revision: true, report: true },
      },
    },
  })
  if (!old || !old.analyses.length) throw notFound()
  const prev = old.analyses[0].report as unknown as Report
  if (prev.scope !== report.scope || old.revision !== old.analyses[0].revision)
    throw badRequest('所选历史条件或分析版本不匹配')
  const selected = { snapshot: prev, collectedAt: old.collectedAt }
  for (const [key, row] of Object.entries(report.results)) {
    // 每项指标的最近有效记录可能不同。手选更早的记录不能作为连续越界的依据。
    const preceding = row.historyId === id ? selected : undefined
    const allowAdvice = s.source !== memberSimulation && row.advice != null
    Object.assign(row, review(report, key, row, preceding, allowAdvice))
    row.previous = prev.results[key]?.value ?? null
    row.historyId = id
    row.change = row.value == null || row.previous == null ? null : row.value - row.previous
  }
  return old.analyses[0].id
}
