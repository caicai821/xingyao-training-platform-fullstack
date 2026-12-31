#!/usr/bin/env node
/**
 * Optional local PostgreSQL for environments without Docker.
 * Uses embedded-postgres (PostgreSQL binaries distributed via npm).
 *
 * On Windows, PostgreSQL refuses to run under an elevated Administrator token,
 * so the foreground process is launched through `runas /trustlevel:0x20000`
 * when the current shell is elevated.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createConnection } from 'node:net'
import { appendFileSync, closeSync, existsSync, openSync, rmSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const labDb = process.env.FNIRS_ISOLATED_DB === 'true'
const stateDir = labDb ? path.join(root, '.tools', 'fnirs-db') : path.join(root, '.devdb')
const dataDir = path.join(stateDir, 'data')
const stateFile = path.join(stateDir, 'state.json')
const logFile = path.join(stateDir, 'postgres.log')

// 凭据以 server/.env 的 DATABASE_URL 为单一来源，避免脚本与配置两处硬编码。
const dbUrl = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null
const user = dbUrl ? decodeURIComponent(dbUrl.username) : 'postgres'
const password = dbUrl ? decodeURIComponent(dbUrl.password) : 'postgres'
const database = dbUrl ? dbUrl.pathname.replace(/^\//, '') || 'qicheng' : 'qicheng'
const port = Number(process.env.LOCAL_DB_PORT || (dbUrl ? dbUrl.port : '') || 55432)
if (labDb && (port !== 56683 || dbUrl?.hostname !== '127.0.0.1' ||
    dbUrl.port !== '56683' || !['fnirs_web', 'fnirs_test'].includes(database))) {
  throw new Error('近红外演练仅支持独立本机集群 56683')
}
// 历史集群曾用该弱密码初始化；仅用于一次性轮换，轮换成功后不再使用。
const LEGACY_PASSWORD = 'postgres'

function maskedUrl() {
  return `postgresql://${user}:****@127.0.0.1:${port}/${database}`
}

/** 后台守护进程自行写日志，避免 cmd 重定向的旧句柄锁死日志文件。 */
function appendLog(message) {
  const text = String(message ?? '')
  try {
    appendFileSync(logFile, text.endsWith('\n') ? text : `${text}\n`, 'utf8')
  } catch {
    // 日志写入失败不影响数据库进程
  }
}

async function connectWith(candidatePassword, databaseName = database) {
  const { default: pg } = await import('pg')
  const client = new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    password: candidatePassword,
    database: databaseName,
    connectionTimeoutMillis: 1000,
  })
  await client.connect()
  return client
}

/** 把角色密码轮换为目标密码（幂等；旧集群首次启动时自愈）。 */
async function ensurePassword() {
  try {
    // 新集群的业务库还未创建，先通过系统维护库校验角色密码。
    const client = await connectWith(password, 'postgres')
    await client.end()
    return
  } catch {
    // 目标密码连不上：可能是旧密码集群，尝试轮换
  }
  if (labDb) throw new Error('近红外演练库认证失败，请核对本机演练配置')
  const client = await connectWith(LEGACY_PASSWORD, 'postgres')
  try {
    // ALTER ROLE 是工具语句，不支持绑定参数；密码来自本机 .env，转义单引号后内联
    const escaped = password.replace(/'/g, "''")
    await client.query(`ALTER ROLE ${JSON.stringify(user)} PASSWORD '${escaped}'`)
    console.log('[local-db] rotated legacy database password to the configured one')
  } finally {
    await client.end()
  }
}

function isWindows() {
  return process.platform === 'win32'
}

function isElevated() {
  if (!isWindows()) return false
  const result = spawnSync('net', ['session'], { stdio: 'ignore', windowsHide: true })
  return result.status === 0
}

async function readState() {
  try {
    return JSON.parse(await readFile(stateFile, 'utf8'))
  } catch {
    return null
  }
}

async function labListening() {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

async function canConnect() {
  try {
    const client = await connectWith(password)
    await client.query('SELECT 1')
    await client.end()
    return true
  } catch {
    return false
  }
}

async function waitUntilReady(timeoutMs = 90000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (await canConnect()) return true
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
  return false
}

function pgCtlPath() {
  const platformPackages = {
    win32: ['@embedded-postgres/windows-x64', 'pg_ctl.exe'],
    darwin: ['@embedded-postgres/darwin-x64', 'pg_ctl'],
    linux: ['@embedded-postgres/linux-x64', 'pg_ctl'],
  }
  const entry = platformPackages[process.platform]
  if (!entry) return null
  const candidate = path.join(root, 'node_modules', entry[0], 'native', 'bin', entry[1])
  return existsSync(candidate) ? candidate : null
}

function stopPostgres(mode = 'fast') {
  const pgCtl = pgCtlPath()
  if (!pgCtl || !existsSync(dataDir)) return
  spawnSync(pgCtl, ['-D', dataDir, 'stop', '-m', mode], {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 15000,
  })
}

function forceSelfExit() {
  // 绕过 embedded-postgres 的 async-exit-hook：子进程已退出时其 stop() 会永久等待，
  // 留下占用日志文件的僵尸守护进程，导致后续启动静默卡住。
  process.kill(process.pid, 'SIGKILL')
}

async function runForeground() {
  const EmbeddedPostgres = (await import('embedded-postgres')).default
  // 不使用默认信号钩子，改为下面的同步停止逻辑，避免 stop() 悬挂。
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.removeAllListeners(signal)
  await mkdir(stateDir, { recursive: true })
  appendLog(`\n===== local-db run ${new Date().toISOString()} =====`)

  let stopped = false
  let serverStarted = false
  const stop = (reason, mode = 'fast') => {
    if (stopped) return
    stopped = true
    appendLog(`[local-db] ${reason}`)
    if (serverStarted) stopPostgres(mode)
    try {
      rmSync(stateFile, { force: true })
    } catch {
      // 状态文件可能已被清理
    }
    forceSelfExit()
  }

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user,
    password,
    port,
    persistent: true,
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
    onLog: (message) => appendLog(message),
    onError: (error) => appendLog(error?.stack || error),
  })

  try {
    const initialised = existsSync(path.join(dataDir, 'PG_VERSION'))
    if (!initialised) {
      const message = `[local-db] initialising cluster at ${dataDir}`
      appendLog(message)
      console.log(message)
      await pg.initialise()
    }

    await pg.start()
    serverStarted = true
    const child = pg.process
    if (child) {
      child.once('exit', (code, signal) => {
        stop(`PostgreSQL exited unexpectedly (code=${code}, signal=${signal})`, 'immediate')
      })
      if (child.exitCode !== null || child.signalCode !== null) {
        stop(`PostgreSQL exited unexpectedly (code=${child.exitCode}, signal=${child.signalCode})`, 'immediate')
      }
    }

    // 先自愈密码再建库：createDatabase 用新密码连接，旧密码集群必须先轮换
    await ensurePassword()
    try {
      await pg.createDatabase(database)
    } catch (error) {
      if (!String(error).toLowerCase().includes('already exists')) throw error
    }

    await writeFile(
      stateFile,
      JSON.stringify({ pid: process.pid, port, dataDir, startedAt: new Date().toISOString() }, null, 2),
    )
    const ready = `[local-db] ready: ${maskedUrl()}`
    appendLog(ready)
    console.log(ready)
  } catch (error) {
    appendLog(`[local-db] failed to start: ${error?.stack || error}`)
    stop('startup failed', 'immediate')
  }

  process.on('SIGINT', () => stop('received SIGINT'))
  process.on('SIGTERM', () => stop('received SIGTERM'))
  if (process.platform === 'win32') process.on('SIGBREAK', () => stop('received SIGBREAK'))
  setInterval(() => undefined, 1 << 30)
}

async function start() {
  if (!labDb && await canConnect()) {
    console.log(`[local-db] already running on port ${port}`)
    return
  }
  if (labDb && await labListening()) {
    await ensurePassword()
    const client = await connectWith(password, 'postgres')
    try {
      const location = await client.query('SHOW data_directory')
      if (path.relative(dataDir, location.rows[0].data_directory)) throw new Error('端口并非演练集群，停止操作')
      const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database])
      if (!existing.rowCount) await client.query('CREATE DATABASE "' + database + '"')
    } finally {
      await client.end()
    }
    return
  }
  // 集群可能在用旧密码运行：直接就地把密码轮换掉，而不是再拉一个进程。
  if (!labDb) {
    try {
      const legacyClient = await connectWith(LEGACY_PASSWORD)
      await legacyClient.end()
      await ensurePassword()
      console.log(`[local-db] already running on port ${port} (password rotated)`)
      return
    } catch {
      // 未运行或旧密码也不匹配，走正常启动流程
    }
  }
  await mkdir(stateDir, { recursive: true })
  const scriptPath = fileURLToPath(import.meta.url)

  if (isWindows()) {
    // Windows 上 detached 控制台进程会弹出独立窗口，且 windowsHide 对其无效。
    // 通过 GUI 子系统的 wscript 启动隐藏批处理，数据库进程仍独立于启动命令。
    const wrapper = path.join(stateDir, 'run-db.cmd')
    const newline = String.fromCharCode(13) + String.fromCharCode(10)
    await writeFile(
      wrapper,
      [
        '@echo off',
        `cd /d "${root}"`,
        `"${process.execPath}" "${scriptPath}" run`,
        '',
      ].join(newline),
    )
    const hidden = path.join(stateDir, 'run-db-hidden.vbs')
    await writeFile(
      hidden,
      [
        'Set shell = CreateObject("WScript.Shell")',
        'q = Chr(34)',
        'wrapper = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\\")) & "run-db.cmd"',
        'cmd = "cmd.exe /c " & q & "call " & q & q & wrapper & q & q & q',
        'shell.Run cmd, 0, False',
        '',
      ].join(newline),
    )
    const wscript = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe')
    if (isElevated()) {
      const outer = path.join(stateDir, 'run-db-elevated.vbs')
      await writeFile(
        outer,
        [
          'Set shell = CreateObject("WScript.Shell")',
          'q = Chr(34)',
          'inner = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\\")) & "run-db-hidden.vbs"',
          'cmd = "runas /trustlevel:0x20000 " & q & "wscript.exe //B //NoLogo " & q & q & inner & q & q & q',
          'shell.Run cmd, 0, False',
          '',
        ].join(newline),
      )
      const result = spawnSync(wscript, ['//B', '//NoLogo', outer], {
        stdio: 'ignore',
        windowsHide: true,
      })
      if (result.error || result.status !== 0) throw new Error('无法启动独立数据库进程')
      console.log('[local-db] elevated shell detected, launched via restricted token')
    } else {
      const result = spawnSync(wscript, ['//B', '//NoLogo', hidden], {
        stdio: 'ignore',
        windowsHide: true,
      })
      if (result.error || result.status !== 0) throw new Error('无法启动独立数据库进程')
    }
  } else {
    // Pass an opened fd instead of a lazily-opened WriteStream: newer Node
    // rejects streams whose fd is still null when validating stdio.
    const logFd = openSync(logFile, 'a')
    const child = spawn(process.execPath, [scriptPath, 'run'], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    })
    child.unref()
    closeSync(logFd)
  }

  const ready = await waitUntilReady()
  if (!ready) {
    console.error(
      `[local-db] failed to start within 90s. See ${logFile} for details.`,
    )
    process.exit(1)
  }
  console.log(`[local-db] ready: ${maskedUrl()}`)
  console.log('[local-db] stop with: npm run db:stop')
}

async function stop() {
  const state = await readState()
  const pgCtl = pgCtlPath()
  if (pgCtl && existsSync(dataDir)) {
    const result = spawnSync(pgCtl, ['-D', dataDir, 'stop', '-m', 'fast'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    if (result.status === 0) {
      console.log('[local-db] stopped')
    } else if (result.stderr) {
      console.error(result.stderr.trim())
    }
  }
  if (state?.pid) {
    if (isWindows()) {
      spawnSync('taskkill', ['/PID', String(state.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
    } else {
      try {
        process.kill(state.pid, 'SIGTERM')
      } catch {
        // Process already exited.
      }
    }
  }
  await rm(stateFile, { force: true })
  if (!pgCtl) {
    console.error(
      '[local-db] pg_ctl binary not found; if the server is still running, stop it manually.',
    )
    process.exit(1)
  }
}

async function status() {
  const running = await canConnect()
  console.log(running ? `[local-db] running on port ${port}` : '[local-db] not running')
  process.exit(running ? 0 : 1)
}

const command = process.argv[2]
if (command === 'start') await start()
else if (command === 'stop') await stop()
else if (command === 'status') await status()
else if (command === 'run') await runForeground()
else {
  console.log('Usage: node scripts/local-db.mjs <start|stop|status|run>')
  process.exit(1)
}
