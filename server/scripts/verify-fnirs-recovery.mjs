/** 专用测试库内中止自建的 HTTP 子进程，检查脱离后端的 TCP 接收与重启对账。 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { hashPassword } from '../src/utils/password.ts'

const env = process.env
const url = new URL(env.TEST_DATABASE_URL)
assert.equal(url.host, '127.0.0.1:56683')
assert.ok(['/fnirs_empty', '/fnirs_test'].includes(url.pathname))
assert.equal(env.DATABASE_URL, env.TEST_DATABASE_URL)
assert.equal(env.FNIRS_LAB, 'true')
const port = 4379
const base = 'http://127.0.0.1:' + port
const db = new PrismaClient()
const account = { username: 'lab-' + randomUUID().slice(0, 12), password: randomUUID() }
let service
let cookie
async function launch() {
  const node = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
    env: {
      ...env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_BASE_URL: base,
      LOG_LEVEL: 'error',
      ENABLE_TASK_RUNNER: 'false',
      WEB_DIST_DIR: '',
      COOKIE_SECURE: 'false',
    },
  })
  service = node
  for (let i = 0; i < 100; i++) {
    if (node.exitCode !== null) throw Error('测试服务启动失败')
    try {
      const result = await fetch(base + '/api/v1/health')
      if (result.ok) break
    } catch {}
    await delay(250)
  }
  const result = await fetch(base + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  })
  assert.equal(result.status, 200)
  cookie = result.headers.get('set-cookie').split(';')[0]
}
async function stop() {
  if (!service || service.exitCode !== null) return
  const stopped = once(service, 'exit')
  service.kill('SIGKILL')
  await stopped
  service = undefined
}
async function call(route, payload) {
  const res = await fetch(base + '/api/v1/fnirs' + route, {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { cookie, 'Content-Type': 'application/json' } : { cookie },
    body: payload ? JSON.stringify(payload) : undefined,
  })
  const data = await res.json()
  assert.ok(res.ok, JSON.stringify(data.error))
  return data.data
}
async function waitFor(fn, interval = 250) {
  for (let i = 0; i < 240; i++) {
    const found = await fn()
    if (found) return found
    await delay(interval)
  }
  throw Error('等待作业超时')
}
try {
  const user = await db.user.create({
    data: {
      username: account.username,
      passwordHash: await hashPassword(account.password),
      displayName: '接收恢复测试',
    },
  })
  const subject = await db.fnirsSubject.create({
    data: { alias: '接收恢复测试-' + randomUUID() },
  })
  await db.fnirsGrant.create({
    data: {
      subjectId: subject.id,
      userId: user.id,
      view: true,
      collect: true,
      export: false,
      approvedBy: user.id,
    },
  })
  await launch()
  // 在真实的 22 秒预采集中并行读取三个波长，覆盖文件发布时刻。
  const liveSession = await call('/learners/' + subject.id + '/sessions', {
    age: 8,
    mode: 'REST',
    source: 'LOOPBACK',
    realtime: true,
    requestId: randomUUID(),
  })
  const pathPrefix = '/sessions/' + liveSession.id
  await call(pathPrefix + '/preview', {})
  let reads = 0
  const seen = new Set()
  await waitFor(async () => {
    const state = await call(pathPrefix + '/status')
    assert.ok(['PREVIEW', 'REVIEW'].includes(state.state))
    await Promise.all(
      [730, 808, 850].map(async (wave) => {
        const live = await call(pathPrefix + '/live?channel=2&wave=' + wave)
        if (!live) return
        reads++
        seen.add(live.frames)
        assert.equal(live.traces.length, 48)
        assert.equal(live.detail.length, Math.min(live.frames, 220))
        assert.equal(live.traces[1].values.length, Math.min(live.frames, 110))
        assert.equal(live.traces[1].values.at(-1), live.detail.at(-1)[[730, 808, 850].indexOf(wave)])
      }),
    )
    return state.state === 'REVIEW'
  }, 650)
  await call(pathPrefix + '/finish', {})
  assert.ok(seen.size >= 10 && seen.has(242), '实际快照末帧 ' + [...seen].join(','))
  console.log('并发读短窗', reads, '次，复核', seen.size, '个快照，帧数与末值一致')
  const { id } = await call('/learners/' + subject.id + '/sessions', {
    age: 8,
    mode: 'TASK',
    source: 'LOOPBACK',
    requestId: randomUUID(),
  })
  const endpoint = '/sessions/' + id
  await call(endpoint + '/preview', { bad: [1] })
  const status = () => call(endpoint + '/status')
  await waitFor(async () => (await status()).state === 'REVIEW')
  const preview = (await status()).captures[0]
  assert.deepEqual(
    preview.checks.map((x) => x.ok),
    [false, true],
  )
  await call(endpoint + '/preview/finish', {})
  const job = await call(endpoint + '/formal', { snapshot: preview.id })
  const dir = path.join(env.FNIRS_ROOT, 'synthetic', id, job.job)
  const length = async () =>
    stat(path.join(dir, 'raw.bin')).then(
      (f) => f.size,
      () => 0,
    )
  const before = await waitFor(length)
  await stop()
  const done = await waitFor(() => readFile(path.join(dir, 'done.json'), 'utf8').then(JSON.parse, () => null))
  assert.equal(done.result.complete, true)
  assert.ok((await length()) > before)
  const hash = async (name) =>
    createHash('sha256')
      .update(await readFile(path.join(dir, name)))
      .digest('hex')
  assert.equal(await hash('raw.bin'), await hash('input.bin'))
  console.log('HTTP 停止前后原始字节', before, await length(), 'SHA-256 一致')
  await launch()
  const sealed = await status()
  assert.equal(sealed.state, 'SEALED')
  assert.equal(sealed.captures.length, 2)
  const events = await call(endpoint + '/events')
  assert.equal(events.length, 33)
  assert.ok(events.every((x) => x.task === 'MEMORY'))
  await call(endpoint + '/analyze', {})
  await waitFor(async () => (await status()).state === 'COMPLETE')
  const report = await call(endpoint + '/report?item=MEMORY')
  assert.equal(report.items[0].reason, '未开展')
  assert.equal(report.items[1].count, 3)
  assert.equal(report.items[1].delta, null)
  assert.equal(report.items[1].change, null)
  console.log('原编号恢复成功，跳过寻找星星，图形记忆三轮可用，不沿用双项目参考或历史')
} finally {
  await stop()
  await db.user.updateMany({ where: { username: account.username }, data: { status: 'DISABLED' } })
  await db.$disconnect()
}
