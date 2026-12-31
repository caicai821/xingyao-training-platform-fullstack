import type { FnirsSession, PrismaClient } from '@prisma/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { input, layout, memberSimulation, protocol, scope, type Summary } from '../src/services/fnirs/protocol.js'
import { compare, makeReport, selectHistory, type Report } from '../src/services/fnirs/reports.js'

const key = 'REST/S1-D1/HbO'
const bounds = { center: 2, lower: 1, upper: 3, n: 40 }
const p = protocol(input.parse({
  requestId: '00000000-0000-4000-8000-000000000001', mode: 'REST', source: 'SYNTHETIC', age: 8,
}))
const summary: Summary = {
  version: 'test',
  segments: [{
    segment: 1, frames: 4070, elapsed: 4070 / 11, layout, baselineSeconds: 60,
    channels: [{ channel: 1, source: 1, detector: 1, ppf: 6, included: true, level: 'GOOD', waves: [] }],
    metrics: [{ channel: 1, item: 'REST', values: [6, 1, 2], reason: null, count: 3300, rounds: [] }],
  }],
}

function history(id: string, value: number | null, reference = 'v1', rule = 'lab-review-1') {
  const report: Report = {
    scope: scope(p, 8), reference, rule,
    results: { [key]: { ...compare(value, bounds), reason: null, advice: null, basis: null, historyId: null } },
  }
  return {
    id, revision: 1, collectedAt: new Date(id),
    analyses: [{ id: id + '-analysis', revision: 1, report }],
  }
}

const latest = history('2026-02-01', 5)
async function prepare(selected: ReturnType<typeof history>, source = 'SYNTHETIC') {
  const now = new Date('2026-03-01')
  const s: FnirsSession = {
    id: 'current', source, mode: 'REST', subjectId: 'test', protocol: p, age: 8,
    operatorId: 'tester', requestId: 'request', collectedAt: now, updatedAt: now, createdAt: now,
    state: 'COMPLETE', deviceLock: null, rawDigest: null, acquisitionId: null, activeJob: null,
    error: null, revision: 1, exclusions: [],
  }
  const findFirst = vi.fn().mockResolvedValue(selected)
  const db = {
    fnirsSession: { findFirst, findMany: async () => [latest] },
    fnirsReference: { findUnique: async () => ({ version: 'v1', metrics: { [key]: bounds } }) },
  } as unknown as PrismaClient
  const report = await makeReport(db, s, summary)
  return { report, findFirst, select: () => selectHistory(db, s, report, selected.id) }
}

describe('近红外本人历史复核', () => {
  beforeEach(() => {
    vi.stubEnv('FNIRS_REFERENCE', 'true')
    vi.stubEnv('FNIRS_ADVICE', 'true')
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each([2, 4, null])('改选更早的历史值 %s 后不沿用相邻记录的建议和日期', async (value) => {
    const older = history('2026-01-01', value)
    const { report, select } = await prepare(older)
    expect(report.results[key]).toMatchObject({
      historyId: latest.id, previous: 5, change: 1, advice: '连续同向越界，重点复核',
      basis: latest.collectedAt.toISOString(),
    })
    expect(await select()).toBe(older.analyses[0].id)
    expect(report.results[key]).toMatchObject({
      historyId: older.id, previous: value, change: value == null ? null : 6 - value,
      advice: '按相同条件复核', basis: null,
    })
  })

  it('重新选中最近的同条件记录才保留连续复核提示', async () => {
    const { report, select } = await prepare(latest)
    await select()
    expect(report.results[key]).toMatchObject({
      previous: 5, change: 1, advice: '连续同向越界，重点复核', basis: latest.collectedAt.toISOString(),
    })
  })

  it.each([
    history(latest.id, 2), history(latest.id, null), history(latest.id, 5, 'v2'),
    history(latest.id, 5, 'v1', 'lab-review-2'),
  ])('同一测评重分析后重新核对数值、参考和规则（%#）', async (updated) => {
    const { report, select } = await prepare(updated)
    await select()
    expect(report.results[key]).toMatchObject({ advice: '按相同条件复核', basis: null })
  })

  it('本次指标无效时只保留质检建议', async () => {
    const { report, select } = await prepare(history('2026-01-01', 4))
    report.results[key] = {
      ...compare(null, bounds), reason: '通道待复核或已排除',
      historyId: latest.id, advice: '核查采集条件与质检', basis: null,
    }
    await select()
    expect(report.results[key]).toMatchObject({
      previous: 4, change: null, advice: '核查采集条件与质检', basis: null,
    })
  })

  it('生成或查看时禁用建议均不显示建议或依据日期', async () => {
    for (const enabled of ['true', 'false']) {
      vi.stubEnv('FNIRS_ADVICE', enabled)
      const { report, select } = await prepare(latest)
      vi.stubEnv('FNIRS_ADVICE', enabled === 'true' ? 'false' : 'true')
      await select()
      expect(report.results[key]).toMatchObject({ previous: 5, change: 1, advice: null, basis: null })
    }
  })

  it('模拟数据只允许匹配本人模拟历史且不产生建议', async () => {
    const { report, select, findFirst } = await prepare(latest, memberSimulation)
    await select()
    expect(findFirst.mock.calls[0][0].where).toMatchObject({
      subjectId: 'test', source: { equals: memberSimulation }, mode: 'REST',
    })
    expect(report.results[key]).toMatchObject({ reference: null, advice: null, basis: null })
  })
})
