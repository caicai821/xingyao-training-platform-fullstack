import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'

// 在隔离沙箱运行启动入口，替代文件、时钟、进程和端口，不读真实配置或启停服务。
const source = readFileSync(new URL('./start-local.mjs', import.meta.url), 'utf8')
const body = source.slice(source.indexOf('const projectRoot ='))
for (const scenario of ['转写在线', '转写离线', '未配置', '复用实例', '探测时退出']) {
  test(scenario, async () => {
    const events = []
    const owned = []
    const stopped = []
    const proc = Object.assign(new EventEmitter(), {
      versions: { node: '24.16.0' }, platform: 'win32', pid: 33, execPath: 'node',
      env: {}, exit(code) { assert.equal(code, 0) },
    })
    let state
    const fs = {
      existsSync: () => true, mkdirSync() {}, rmSync() {},
      readFileSync(file) {
        if (file.endsWith('.env')) return scenario === '未配置' ? '' : 'ASR_BASE_URL=http://localhost:10001'
        return state
      },
      writeFileSync(_file, data) { state = data },
      createWriteStream() { return { write() {}, end() {} } },
    }
    let pid = 50
    function spawn(name) {
      events.push(name)
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, signalCode: null,
        unref() {}, pid: ++pid,
      })
      if (name !== 'explorer.exe') owned.push(child.pid)
      return child
    }
    function spawnSync(name, args) {
      if (name === 'taskkill') stopped.push(Number(args[1]))
      return { status: 0 }
    }
    async function fetch(url) {
      const port = new URL(url).port
      if (port === '10001') {
        events.push('探测转写')
        if (scenario === '探测时退出') proc.emit('SIGTERM')
        if (scenario !== '转写在线') throw Error('离线')
      }
      return { ok: scenario === '复用实例' || owned.length >= (port === '4000' ? 1 : 2) }
    }
    let clock = 0
    const errors = []
    vm.runInNewContext(body, {
      __dirname: path.resolve('scripts'), path, process: proc, fs, spawn, spawnSync, fetch, URL, AbortSignal,
      resolvePwshCommand: () => 'pwsh.exe',
      Date: class extends Date { static now() { return clock } },
      console: { log() {}, error(message) { errors.push(message) } },
      setTimeout(fn, ms) { clock += ms; queueMicrotask(fn) },
    })
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(events.includes('explorer.exe'))
    if (scenario === '未配置' || scenario === '复用实例') assert.ok(!events.includes('探测转写'))
    else assert.ok(events.indexOf('explorer.exe') < events.indexOf('探测转写'))
    assert.equal(events.includes('pwsh.exe'), scenario === '转写离线')
    if (scenario === '复用实例') {
      assert.equal(state, undefined)
      assert.deepEqual(owned, [])
      return
    }
    if (scenario === '转写离线') {
      assert.equal(JSON.parse(state).asrTunnelPid, owned.at(-1))
      assert.match(errors.join(''), /20 秒/)
    } else assert.deepEqual(errors, [])
    proc.emit('SIGINT')
    assert.deepEqual(stopped, owned.reverse())
  })
}
