import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { behavior, checkItems, input, protocol, schedule } from '../src/services/fnirs/protocol.js'
import { root, jobPath } from '../src/services/fnirs/jobs.js'
import { readFile, appendFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { compare, example, parseLibrary } from '../src/services/fnirs/reports.js'
import { createPrisma, createApp, login, resetDatabase, seedUsers, multipart } from './helpers.js'
import { hashPassword } from '../src/utils/password.js'
import { query, statistics, trace, windowReason } from '../src/services/fnirs/signals.js'
import { independentTrials, overviewCurve } from '../src/services/fnirs/comparison.js'
import { renderPair } from '../../src/pages/fnirs/pairOverview.js'
import type { Summary } from '../src/services/fnirs/protocol.js'
import type { FastifyInstance } from 'fastify'

const config = (mode = 'TASK', source = 'SYNTHETIC') => ({ age: 8, source, mode, requestId: randomUUID() })
const p = protocol(input.parse(config()))
it('波形逐点保留时序、原值与断点，不跨采集窗口连线', () => {
  const data = new Float64Array(22 * 12)
  const values = [9, 1, 8, 4, -3, 1, 2, 3, NaN, 6, 5, -8]
  values.forEach((n, i) => {
    data[i * 22] = i / 11
    data[i * 22 + 14] = n
  })
  data[6 * 22 + 1] = 1
  expect(overviewCurve(data, 14, 1 / 11, 10 / 11))
    .toEqual([1, 8, 4, -3, 1, null, 2, 3, null, 6, 5])
  expect(overviewCurve(data, 14, 0, 1).at(-1)).toBe(5)
  data[11 * 22] = 15 / 11
  expect(overviewCurve(data, 14, 0, 2).slice(-3)).toEqual([5, null, -8])
})
it('只允许同条件完整窗口，按真实时间排除受影响片段', () => {
  const events = schedule(p)
  expect(windowReason(events, 60, 80)).toBeNull()
  expect(windowReason(events, 65, 85)).toContain('条件')
  expect(
    windowReason([...events, { time: 61, kind: 'INTERRUPT', segment: 1, clock: 'MANUAL' }], 60, 80),
  ).toContain('干扰')
})
it('家长页只采用首段自主作答，排除观察、提示、重复和回放', () => {
  const rows = behavior(schedule(p), true)
  const snapshot = { protocol: { realtime: true }, behavior: rows }
  expect(independentTrials(snapshot)).toHaveLength(57)
  expect(independentTrials({ ...snapshot, protocol: { realtime: false } })).toEqual([])
  expect(independentTrials({ ...snapshot, behavior: [...rows, rows[0]] })).toHaveLength(56)
  const invalid = [{ ...rows[0], assistance: 'PROMPT' }, { ...rows[1], segment: 2 }, { ...rows[2], interrupted: true }]
  expect(independentTrials({ ...snapshot, behavior: invalid })).toEqual([])
})
it('过程作答与辅助分离，离线未作答不计漏按', () => {
  const events = schedule(p)
  expect(behavior(events, false).every((x) => x.outcome === null)).toBe(true)
  expect(behavior(events, true).filter((x) => x.outcome === '漏按')).toHaveLength(29)
  expect(behavior([...events, { ...events[0], time: 60.25, kind: 'ANSWER' }], true)[0].reactionMs).toBe(250)
  expect(behavior([...events, { ...events[0], time: 60.25, kind: 'PROXY' }], true)[0].reactionMs).toBeNull()
})
it('逐项复查必需光路、覆盖下限和双任务刺激数', () => {
  for (const [bad, expected] of [
    [[4], [true, true]],
    [[1], [false, true]],
    [[2], [false, false]],
    [Array.from({ length: 12 }, (_, i) => 48 - i), [true, true]],
    [Array.from({ length: 13 }, (_, i) => 48 - i), [false, false]],
  ] as const) {
    const traces = Array.from({ length: 48 }, (_, i) => ({
      channel: i + 1,
      band: (bad as readonly number[]).includes(i + 1) ? 'poor' : 'good',
      valid: 110,
      expected: 110,
      valid808: 110,
      issues: [],
      cvPercent: 0,
    }))
    expect(checkItems(p, traces).map((c) => c.ok)).toEqual(expected)
  }
  const trials = schedule(p).filter((e) => e.kind === 'STIMULUS')
  expect(trials.filter((e) => e.task === 'STAR' && e.expected === 'PRESS')).toHaveLength(20)
  expect(trials.filter((e) => e.task === 'MEMORY' && e.expected === 'PRESS')).toHaveLength(9)
  expect(trials.filter((e) => e.expected === 'OBSERVE')).toHaveLength(3)
  expect(schedule({ ...p, executed: ['MEMORY'] })[0]).toMatchObject({ time: 60, task: 'MEMORY' })
})
it('左闭右开，空值、缺口与中位数差分别判断', () => {
  const data = new Float64Array(7481 * 22)
  for (let i = 0; i <= 7480; i++) {
    data[i * 22] = i / 11
    data[i * 22 + 14] = i
  }
  expect(statistics(data, 14, 60, 680).n).toBe(6820)
  expect(statistics(data, 14, 65, 680).n).toBe(6765)
  data[720 * 22 + 1] = 1
  expect(statistics(data, 14, 65, 680).stats).toBeNull()
  const r = compare(0.05, { lower: 0.03, upper: 0.06, center: 0.04, n: 50 }, 0.055)
  expect(r.direction).toBe('IN')
  expect(r.delta).toBeCloseTo(0.01)
  expect(r.change).toBeCloseTo(-0.005)
  expect(compare(null).delta).toBeNull()
  expect(compare(0.04, undefined, 0.04).change).toBe(0)
})
it('参考只接受匹配的汇总字段', () => {
  const pairs = ['S1-D1'],
    { manifest, csv } = example('REST', pairs)
  expect(Object.keys(parseLibrary(manifest, csv, pairs).metrics)).toHaveLength(3)
  for (const bad of [
    csv.replace('pairId', 'name'),
    csv.replace('S1-D1', 'S1-D2'),
    csv.replace('40,0.06', '40,1.1'),
  ])
    expect(() => parseLibrary(manifest, bad, pairs)).toThrow()
})
it('总览轨迹按通道抽稀并输出光强、光密度与最终浓度', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fnirs-trace-'))
  try {
    const frames = 2000
    const data = new Float64Array(frames * 22)
    for (let i = 0; i < frames; i++) {
      const o = i * 22
      data[o] = i / 11
      data[o + 2] = 100 + i
      data[o + 3] = 200
      data[o + 4] = 300
      data[o + 5] = 0.1
      data[o + 6] = 0.2
      data[o + 7] = 0.3
      data[o + 8] = 0.4
      data[o + 9] = 0.5
      data[o + 10] = 0.6
      data[o + 14] = 1
      data[o + 15] = -1
      data[o + 16] = 0.5
    }
    data[1 * 22 + 1] = 1
    await writeFile(path.join(dir, '1-3.dat'), Buffer.from(data.buffer))
    const summary = {
      version: 'test',
      segments: [{ segment: 1, frames, elapsed: (frames - 1) / 11, channels: [], metrics: [] }],
    } as unknown as Summary
    const result = await trace(dir, summary, query.parse({ channel: '3', end: '90' }))
    expect(result.channel).toBe(3)
    expect(result.frames).toBe(frames)
    expect(result.downsample).toBe(3)
    expect(result.raw.length).toBeLessThanOrEqual(901)
    expect(result.raw[0]).toEqual([0, 100, 200, 300])
    expect(result.raw[1]).toEqual([3 / 11, 103, 200, 300, 1])
    expect(result.raw.at(-1)?.[0]).toBeCloseTo((frames - 1) / 11)
    expect(result.corrected[0]).toEqual([0, 0.4, 0.5, 0.6])
    expect(result.final[0]).toEqual([0, 1, -1, 0.5])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

describe('近红外独立权限及采集', () => {
  let db: ReturnType<typeof createPrisma>,
    app: FastifyInstance,
    admin: string,
    one: string,
    two: string,
    a: string,
    b: string,
    guide: string
  const prev = process.env.FNIRS_LAB
  async function call(cookie: string, url: string, body?: unknown, status?: number) {
    const r = await app.inject({
      method: body === undefined ? 'GET' : 'POST',
      url: '/api/v1/fnirs' + url,
      headers: { cookie },
      payload: body === undefined ? undefined : (body as object),
    })
    expect(status ? [status] : [200, 201], url + ' ' + r.body.slice(0, 300)).toContain(r.statusCode)
    return r.json().data
  }
  const grant = (userId: string, alias: string, view = true, collect = true) =>
    call(admin, '/grants', { userId, alias, view, collect, export: false })
  beforeAll(async () => {
    process.env.FNIRS_LAB = 'true'
    db = createPrisma()
    await resetDatabase(db)
    await db.fnirsReference.deleteMany()
    await db.fnirsSubject.deleteMany()
    await seedUsers(db)
    const u = await db.user.create({
      data: {
        displayName: '指导二',
        username: 'teacher2',
        passwordHash: await hashPassword('test-password-123'),
      },
    })
    guide = (await db.user.findUniqueOrThrow({ where: { username: 'guide' } })).id
    app = (await createApp(db)).app
    admin = await login(app)
    one = await login(app, 'guide')
    two = await login(app, 'teacher2')
    a = (await grant(guide, '林知夏')).subjectId
    b = (await grant(u.id, '陈子安')).subjectId
  })
  afterAll(async () => {
    await app.close()
    await db.$disconnect()
    if (prev == null) delete process.env.FNIRS_LAB
    else process.env.FNIRS_LAB = prev
  })
  it('登录、跨学员、撤权、实档和同意边界', async () => {
    await call('', '/learners', undefined, 401)
    expect(await call(admin, '/learners')).toHaveLength(2)
    expect(await call(one, '/learners')).toHaveLength(1)
    await call(one, '/grants', undefined, 403)
    await call(two, '/learners/' + a + '/sessions', undefined, 404)
    await call(one, '/learners/' + b + '/sessions', undefined, 404)
    await grant(guide, '林知夏', false, false)
    await call(one, '/learners/' + a + '/sessions', undefined, 404)
    await grant(guide, '林知夏')
    const l = await db.learner.create({ data: { code: 'TEST', name: '学员', ageGroup: '6-8' } })
    const g = await call(admin, '/grants', {
      learnerId: l.id,
      userId: guide,
      view: true,
      collect: true,
      export: false,
    })
    await call(one, '/learners/' + g.subjectId + '/sessions', config(), 403)
    await call(admin, '/learners/' + l.id + '/consents', {
      state: 'GRANTED',
      version: 'v1',
      evidenceRef: '123',
    })
    await call(one, '/learners/' + g.subjectId + '/sessions', config(), 403)
    await call(admin, '/learners/' + l.id + '/consents', {
      state: 'WITHDRAWN',
      version: 'v1',
      evidenceRef: '123',
    })
    await call(one, '/learners/' + g.subjectId + '/sessions', undefined, 403)
    const members = await call(admin, '/learners')
    expect(members.find((r: { id: string }) => r.id === 'member.' + l.id)?.view).toBe(true)
    expect(await call(admin, '/learners/' + g.subjectId + '/sessions')).toEqual([])
    await call(admin, '/learners/member.' + l.id + '/sessions')
    await call(one, '/learners/member.' + l.id + '/sessions', undefined, 404)
    await call(one, '/learners/' + a + '/sessions', { ...config(), host: 'localhost' }, 400)
    await call(one, '/learners/' + a + '/sessions', { ...config(), age: 5 }, 400)
    expect(await db.fnirsAudit.count()).toBeGreaterThan(0)
  })
  it('正式入口只显示本人采集，保留无记录和归档学员', async () => {
    const member = await db.learner.create({ data: { code: 'AUTO', name: '学员甲', ageGroup: '6-8' } })
    const retired = await db.learner.create({
      data: { code: 'HIS', name: '学员乙', ageGroup: '6-8', archivedAt: new Date() },
    })
    const subject = await db.fnirsSubject.create({ data: { learnerId: member.id } })
    const sessionData = {
      subjectId: subject.id, operatorId: guide, age: 8, protocol: p, state: 'SEALED',
    }
    const actual = await db.fnirsSession.create({
      data: {
        ...sessionData, requestId: randomUUID(), source: 'UPLOAD', mode: 'UNKNOWN',
        rawDigest: 'a'.repeat(64), collectedAt: new Date('2026-11-01'),
      },
    })
    const synthetic = await db.fnirsSession.create({
      data: {
        ...sessionData, requestId: randomUUID(), source: 'SYNTHETIC', mode: 'TASK',
        rawDigest: 'b'.repeat(64), collectedAt: new Date('2026-11-02'),
      },
    })
    const simulation = await db.fnirsSession.create({
      data: {
        ...sessionData, requestId: randomUUID(), source: 'SIMULATION', mode: 'REST', state: 'COMPLETE',
        rawDigest: 'c'.repeat(64), collectedAt: new Date('2026-11-03'),
      },
    })
    await call(admin, '/grants', { learnerId: member.id, userId: guide, view: true, collect: false, export: true })
    await call(admin, '/learners/' + member.id + '/consents', {
      state: 'GRANTED', version: 'v1', evidenceRef: '123',
    })
    process.env.FNIRS_LAB = 'false'
    try {
      const roster = await call(admin, '/learners')
      expect(roster.every((s: { synthetic: boolean }) => !s.synthetic)).toBe(true)
      expect(roster.find((s: { code: string }) => s.code === 'AUTO')).toMatchObject({
        recordedCount: 1, hasSimulation: true,
      })
      expect(roster.find((s: { code: string }) => s.code === 'HIS')).toMatchObject({
        archived: true, recordedCount: 0,
      })
      const path = '/learners/member.' + member.id + '/sessions'
      const pair = '/sessions/' + simulation.id + '/pair-report?other='
      await call(admin, pair + actual.id, undefined, 404)
      await call(admin, pair + simulation.id, undefined, 400)
      await call(one, pair + simulation.id, undefined, 404)
      expect(await call(admin, path + '?pageSize=1')).toMatchObject([{ id: actual.id }])
      expect(await call(admin, path + '?page=2&pageSize=1')).toEqual([])
      expect(await call(admin, path + '?data=simulation')).toMatchObject([{ id: simulation.id, source: 'SIMULATION' }])
      expect(await call(admin, '/sessions/' + simulation.id + '/status')).toMatchObject({ id: simulation.id })
      await call(admin, '/sessions/' + simulation.id + '/signals.csv', undefined, 403)
      await call(admin, '/sessions/' + simulation.id + '/analyze', {}, 403)
      expect(await call(one, '/learners/' + subject.id + '/sessions')).toMatchObject([{ id: actual.id }])
      await call(one, '/learners/' + subject.id + '/sessions?data=simulation', undefined, 404)
      await call(one, '/sessions/' + simulation.id + '/status', undefined, 404)
      expect(await call(admin, '/learners/member.' + retired.id + '/sessions')).toEqual([])
      expect(await call(admin, '/sessions/' + actual.id + '/status')).toMatchObject({ id: actual.id })
      for (const id of [synthetic.id, 'show.' + member.id + '.0123456789abcdef']) {
        for (const endpoint of [
          '/status', '/report', '/series', '/trace', '/features', '/frames', '/signals.csv', '/quality.csv',
          '/events', '/events.csv',
        ])
          await call(admin, '/sessions/' + id + endpoint, undefined, 404)
      }
      await call(two, path, undefined, 404)
    } finally {
      process.env.FNIRS_LAB = 'true'
    }
  })
  it('慧创回放仅允许隔离本机与合成学员，正式接收须先预采集', async () => {
    const sessions = '/learners/' + a + '/sessions'
    const replay = () => config('REST', 'HUICHUANG_REPLAY')
    vi.stubEnv('FNIRS_DEVICE_REPLAY', 'true')
    vi.stubEnv('FNIRS_DEVICE_PORT', '49001')
    vi.stubEnv('FNIRS_DEVICE_HOST', '127.0.0.1')
    vi.stubEnv('FNIRS_ISOLATED_DB', 'false')
    try {
      await call(admin, sessions, replay(), 403)
      vi.stubEnv('FNIRS_ISOLATED_DB', 'true')
      vi.stubEnv('FNIRS_DEVICE_HOST', '192.0.2.10')
      await call(admin, sessions, replay(), 403)
      vi.stubEnv('FNIRS_DEVICE_HOST', '127.0.0.1')
      await call(admin, sessions, config('REST', 'HUICHUANG'), 400)
      await call(admin, sessions, config('TASK', 'HUICHUANG_REPLAY'), 400)
      const realSubject = await db.fnirsSubject.create({
        data: { learner: { create: { code: 'REPLAY-BOUNDARY', name: '学员丙', ageGroup: '6-8' } } },
      })
      await call(admin, '/learners/' + realSubject.id + '/sessions', replay(), 403)
      const { id, state } = await call(admin, sessions, replay(), 201)
      expect(state).toBe('PREPARED')
      await call(admin, sessions, replay(), 409)
      await call(admin, '/sessions/' + id + '/formal', {}, 409)
      await call(admin, '/sessions/' + id + '/finish', {})
      expect(await db.fnirsSession.findUniqueOrThrow({ where: { id } })).toMatchObject({
        source: 'HUICHUANG_REPLAY',
        state: 'CANCELLED',
        deviceLock: null,
        rawDigest: null,
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })
  const wait = async (id: string, state: string) => {
    for (let i = 0; i < 180; i++) {
      const s = await call(one, '/sessions/' + id + '/status')
      if (s.state === state) return s
      if (s.error || ['INTERRUPTED', 'FAILED'].includes(s.state))
        throw new Error(JSON.stringify(s).slice(0, 700))
      await new Promise((r) => setTimeout(r, 1000))
    }
    throw new Error('等待超时 ' + state)
  }
  const run = async (mode: string, source: string) => {
    const payload = config(mode, source)
    const { id } = await call(one, '/learners/' + a + '/sessions', payload)
    expect((await call(one, '/learners/' + a + '/sessions', payload)).id).toBe(id)
    const url = '/sessions/' + id
    let snapshot
    if (source === 'LOOPBACK') {
      await call(one, '/learners/' + a + '/sessions', config(mode, source), 409)
      await call(one, url + '/preview', { bad: [2] })
      let s = await wait(id, 'REVIEW')
      expect(s.captures[0].checks.every((x: { ok: boolean }) => !x.ok)).toBe(true)
      await call(one, url + '/preview/finish', {}, 409)
      await call(one, url + '/preview', {})
      s = await wait(id, 'REVIEW')
      snapshot = s.captures[1].id
      expect((await call(one, url + '/live')).detail.length).toBe(220)
      await call(one, url + '/preview/finish', {})
      await call(one, url + '/formal', { snapshot: s.captures[0].id }, 409)
    }
    await call(one, url + '/formal', { snapshot })
    if (source === 'LOOPBACK') {
      await app.close()
      await new Promise((r) => setTimeout(r, 2500))
      app = (await createApp(db)).app
    }
    const sealed = await wait(id, 'SEALED')
    expect(sealed.captures.at(-1).manifest.identical).toBe(true)
    await call(one, url + '/analyze', {})
    await wait(id, 'COMPLETE')
    await call(two, url + '/report', undefined, 404)
    await call(one, url + '/events.csv', undefined, 403)
    await call(one, url + '/signals.csv', undefined, 403)
    await call(one, url + '/quality.csv', undefined, 403)
    return url
  }
  it.runIf(process.env.FNIRS_E2E === 'true')(
    '原包离线九项、无事件、重算和历史版本',
    async () => {
      const url = await run('UNKNOWN', 'SAMPLE')
      const report = await call(one, url + '/report')
      expect(report.items).toHaveLength(0)
      expect(report.channels).toHaveLength(48)
      expect(report.segment.frames).toBe(990)
      const tail = url + '/frames?segment=1&page=20&pageSize=50&channel='
      const a = await call(one, tail + '1')
      const b = await call(one, tail + '48')
      expect(a.total).toBe(990)
      expect(a.frames).toHaveLength(40)
      expect(b.frames).toHaveLength(40)
      for (let i = 0; i < 40; i++) {
        const { frame, elapsed, deviceMs } = a.frames[i]
        expect(a.frames[i].channel).toBe(1)
        expect(b.frames[i]).toMatchObject({ frame, elapsed, deviceMs, channel: 48 })
      }
      expect((await call(one, url + '/frames?page=21')).frames).toEqual([])
      await call(two, tail + '1', undefined, 404)
      await call(one, url + '/signals.csv', undefined, 403)
      // 索引命中也要复核文件身份。损坏的封存文件既不能分页，也不能开始流式导出。
      const saved = await db.fnirsSession.findUniqueOrThrow({
        where: { id: url.split('/')[2] },
        include: { captures: { where: { phase: 'FORMAL' } } },
      })
      const file = path.join(jobPath(saved, saved.captures[0].id), 'segment-1', 'signals.csv')
      const original = await readFile(file)
      try {
        await appendFile(file, 'tamper')
        await call(one, tail + '1', undefined, 409)
        await call(admin, url + '/signals.csv', undefined, 409)
      } finally {
        await writeFile(file, original)
      }
      expect(await call(one, tail + '1')).toEqual(a)
      const f = await call(one, url + '/features')
      expect(f.matrix[0].stats.mean).toBeCloseTo(0.10360454, 7)
      expect(f.matrix[0].stats.range).toBeCloseTo(0.34294573, 7)
      for (const [component, expected] of [
        ['HbO', [0.1036, 0.1036, 0.12284, 0.25873, -0.08422, 0.34295, -0.0109, 3.10814, 11.273]],
        ['HbR', [-0.10743, -0.10743, 0.10818, 0.0721, -0.25651, 0.3286, 0.00988, -3.22291, 28.273]],
        ['HbT', [-0.00383, -0.00383, 0.03255, 0.05348, -0.05988, 0.11336, -0.00102, -0.11478, 14]],
      ] as const) {
        const rows = (await call(one, url + '/features?component=' + component)).matrix
        expect(rows).toHaveLength(48)
        expect(
          rows.every(
            (row: { stats: object }) => Object.values(row.stats).filter(Number.isFinite).length === 9,
          ),
        ).toBe(true)
        const names = ['mean', 'relative', 'sd', 'max', 'min', 'range', 'slope', 'area', 'peakAt']
        expected.forEach((v, i) => expect(rows[0].stats[names[i]]).toBeCloseTo(v, i === 8 ? 3 : 5))
      }
      expect(f.trend.map((r: { mid: number }) => r.mid)).toEqual([70, 75, 80])
      expect((await call(one, url + '/features?start=0&end=60')).matrix[0].stats.sd).toBeCloseTo(
        0.04251666,
        7,
      )
      expect((await call(one, url + '/features?start=80&end=90')).matrix[0].stats.mean).toBeCloseTo(
        -0.05305299,
        7,
      )
      await call(one, url + '/features?stage=pre', undefined, 400)
      await call(one, url + '/comparison?stage=raw', undefined, 400)
      await call(one, url + '/exclusions', { exclusions: [{ channel: 1, reason: '复核' }] })
      expect((await call(one, url + '/report')).stale).toBe(true)
      await call(one, url + '/analyze', {})
      await wait(url.split('/')[2], 'COMPLETE')
      expect((await call(one, url + '/features')).matrix[0].stats).toBeNull()
      expect((await call(one, url + '/features?version=1')).matrix[0].stats).not.toBeNull()
    },
    240000,
  )
  it.runIf(process.env.FNIRS_E2E === 'true')(
    '文件摘要核验、重复上传、同账号跨人比较和失败保留',
    async () => {
      const upload = async (id: string, filename: string) => {
        const bytes = await readFile(path.join(root(), 'fixtures', filename))
        const { payload, contentType } = multipart(bytes, 'renamed.bin', 'application/octet-stream')
        return app.inject({
          url: '/api/v1/fnirs/sessions/' + id + '/artifacts',
          method: 'POST',
          headers: { cookie: one, 'content-type': contentType },
          payload,
        })
      }
      let last = ''
      await grant(guide, '陈子安')
      for (const mode of ['REST', 'TASK']) {
        const { id } = await call(one, '/learners/' + b + '/sessions', config(mode, 'UPLOAD'))
        const file = mode + '-1.bin'
        expect((await upload(id, mode === 'REST' ? 'TASK-2.bin' : 'REST-2.bin')).statusCode).toBe(400)
        expect((await upload(id, file)).statusCode).toBe(201)
        await wait(id, 'SEALED')
        await call(one, '/sessions/' + id + '/analyze', {})
        await wait(id, 'COMPLETE')
        const result = await call(one, '/sessions/' + id + '/report')
        expect(result.items[0].count).toBe(mode === 'REST' ? 3300 : 3)
        const other = await call(one, '/learners/' + a + '/sessions', config(mode, 'UPLOAD'))
        expect((await upload(other.id, file)).statusCode).toBe(409)
        last = id
      }
      const old = await db.fnirsSession.findUniqueOrThrow({
        where: { id: last },
        include: { captures: true },
      })
      await appendFile(path.join(jobPath(old, old.captures[0].id), 'raw.bin'), 'tamper')
      await call(one, '/sessions/' + last + '/analyze', {})
      const failed = await wait(last, 'FAILED')
      expect(failed.error).toContain('摘要')
      expect((await call(one, '/sessions/' + last + '/report')).version).toBe(1)
    },
    180000,
  )
  it.runIf(process.env.FNIRS_E2E === 'true')(
    '静息与任务分别离线和 TCP、停服恢复、参考回退及历史比较',
    async () => {
      for (const mode of ['REST', 'TASK']) {
        const draft = await call(admin, '/reference-template?mode=' + mode)
        const ref = await call(admin, '/reference-versions', draft)
        const transition = (action: string) =>
          call(admin, '/reference-versions/' + ref.id + '/' + action, { reason: '验收' })
        await transition('approve')
        await transition('activate')
        const first = await run(mode, 'SYNTHETIC')
        await call(one, first + '/events.csv', undefined, 403)
        await call(one, first + '/comparison?item=' + (mode === 'REST' ? 'STAR' : 'REST'), undefined, 400)
        const other = await db.fnirsSession.findFirstOrThrow({ where: { subjectId: b, mode } })
        await call(one, first + '/comparison?historySessionId=' + other.id, undefined, 404)
        const r1 = await call(one, first + '/report')
        expect(r1.items[0].change).toBeNull()
        expect(r1.items[0].delta).toBeTypeOf('number')
        if (mode === 'TASK') await transition('retire')
        const second = await run(mode, 'LOOPBACK')
        const report = await call(one, second + '/report?item=' + (mode === 'TASK' ? 'STAR' : 'REST'))
        const item = report.items[0]
        const pairUrl = second + '/pair-report?other=' + first.split('/')[2]
        await call(one, pairUrl, undefined, 403)
        await call(admin, second + '/pair-report?other=' + other.id, undefined, 404)
        const records = await call(admin, pairUrl)
        expect(records.map((record: { source: string }) => record.source)).toEqual(['SYNTHETIC', 'LOOPBACK'])
        const fallback = await call(admin, pairUrl + '&narrative=1')
        expect(fallback.records).toHaveLength(2)
        expect(fallback.narrative).toMatchObject({ source: 'rule', overview: null, signal: null })
        expect(records[0]).not.toHaveProperty('events')
        expect(records[0]).not.toHaveProperty('parts')
        expect(records[1].channels).toHaveLength(48)
        const channel = records[1].channels[0]
        expect(channel.waves).toHaveLength(3)
        expect(channel.waves[0].curve.length).toBeLessThanOrEqual(110)
        expect(channel.metrics[0].components[0].curve).toHaveLength(mode === 'REST' ? 3300 : 275)
        expect(channel.metrics[0].components[0].value).toBeCloseTo(item.value, 10)
        // 直接从分析文件按字节读取，避免波长或分量错列后只靠点数检查漏报。
        const session = await db.fnirsSession.findUniqueOrThrow({
          where: { id: second.split('/')[2] },
          include: { analyses: { orderBy: { version: 'desc' }, take: 1 } },
        })
        const folder = jobPath(session, session.analyses[0].id)
        const raw = await readFile(path.join(folder, '1-1.dat'))
        for (const [k, wave] of channel.waves.entries()) {
          expect(wave.wave).toBe([730, 808, 850][k])
          expect(wave.curve).toEqual(
            Array.from({ length: 110 }, (_, j) => raw.readDoubleLE(raw.length + ((j - 110) * 22 + 2 + k) * 8)),
          )
        }
        for (const metric of channel.metrics) {
          const aligned = mode === 'TASK' ? await readFile(path.join(folder, '1-1-' + metric.item + '.dat')) : null
          for (const [k, component] of metric.components.entries()) {
            expect(component.curve).toEqual(
              Array.from({ length: aligned ? 275 : 3300 }, (_, j) =>
                aligned
                  ? aligned.readDoubleLE(8 * (3 * j + k))
                  : raw.readDoubleLE(8 * ((records[1].baseline * 11 + j) * 22 + 14 + k)),
              ),
            )
          }
        }
        const html = renderPair({ name: '<学员>', records, template: '<!--PAGES-->' })
        const pages = html.match(/<section>/g) ?? []
        expect(pages).toHaveLength(mode === 'REST' ? 3 : 4)
        expect(pages.length).toBeLessThanOrEqual(10)
        expect(html).toContain('data-samples="' + (mode === 'REST' ? 3300 : 275) + '"')
        expect(html).not.toContain('data-samples="110"')
        expect(html).toContain('&lt;学员&gt;')
        expect(html).toContain('48 通道采集质量总览')
        expect(html).toContain('血红蛋白指标')
        expect(html).not.toContain('阅读提示')
        expect(html).not.toContain('数值升降不能单独说明')
        expect(html).toContain(mode === 'REST' ? '静息波动' : '没有可以配对的独立作答记录')
        expect(html).not.toContain('漏按 / 应按')
        expect(html).toContain('共 ' + (mode === 'REST' ? 3 : 4) + ' 页')
        expect(html).not.toMatch(/<(script|button|details|a |select|input)|NaN|undefined/)
        if (mode === 'TASK') {
          const rest = await db.fnirsSession.findFirstOrThrow({
            where: { subjectId: a, source: 'SYNTHETIC', mode: 'REST', state: 'COMPLETE' },
          })
          const tasks = schedule(p)
          const snapshot = (rows: ReturnType<typeof behavior>) =>
            independentTrials({protocol: {realtime:true}, behavior: rows})
          const before = snapshot(behavior(tasks, true))
          const after = snapshot(behavior([...tasks, {...tasks[0], kind:'ANSWER', time:60.5}], true))
          const family = renderPair({
            name:'学员',
            records: [{...records[0], trials: before}, {...records[1], trials: after}],
            template:'<!--PAGES-->',
          })
          expect(family).toContain('少漏按1次')
          expect(family).toContain('漏按 / 应按')
          expect(family).toContain('下一次在家怎么练')
          const mixed = await call(admin, second + '/pair-report?other=' + rest.id)
          const pages = renderPair({ name: '学员', records: mixed, template: '<!--PAGES-->' })
          expect(pages.match(/<section>/g)).toHaveLength(2)
          expect(pages).toContain('未计算差值')
          expect(pages).not.toContain('差值中位数')
        }
        expect(report.segment.frames).toBe(mode === 'REST' ? 4070 : 3630)
        expect(item.count).toBe(mode === 'REST' ? 3300 : 3)
        expect(item.change).toBeCloseTo(item.value - r1.items[0].value, 10)
        expect(item.historyId).toBe(first.split('/')[2])
        if (mode === 'TASK') {
          expect(report.current).toHaveLength(275)
          expect(report.previous).toHaveLength(275)
          expect(item.delta).toBeNull()
          await transition('activate')
          expect((await call(one, second + '/report')).reference).toBeNull()
          const rest = await db.fnirsSession.findFirstOrThrow({
            where: { subjectId: a, mode: 'REST', state: 'COMPLETE' },
          })
          await call(one, second + '/comparison?historySessionId=' + rest.id, undefined, 404)
        } else expect(item.delta).toBeTypeOf('number')
        const seq = (await call(one, second + '/status')).sequence + 1
        const body = { sequence: seq, event: { kind: 'DISTURBANCE', time: 67 } }
        await call(one, second + '/events', body)
        await call(one, second + '/events', body)
        await call(one, second + '/events', { ...body, sequence: seq + 2 }, 409)
        await call(one, second + '/analyze', {})
        await wait(second.split('/')[2], 'COMPLETE')
        const revised = (await call(one, second + '/report')).items[0]
        expect(revised.count).toBe(mode === 'TASK' ? 2 : 0)
      }
    },
    600000,
  )
})
