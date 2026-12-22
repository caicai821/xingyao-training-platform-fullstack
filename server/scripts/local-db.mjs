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
import { closeSync, existsSync, openSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stateDir = path.join(root, '.devdb')
const dataDir = path.join(stateDir, 'data')
const stateFile = path.join(stateDir, 'state.json')
const logFile = path.join(stateDir, 'postgres.log')

// 凭据以 server/.env 的 DATABASE_URL 为单一来源，避免脚本与配置两处硬编码。
const dbUrl = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null
const user = dbUrl ? decodeURIComponent(dbUrl.username) : 'postgres'
const password = dbUrl ? decodeURIComponent(dbUrl.password) : 'postgres'
const database = dbUrl ? dbUrl.pathname.replace(/^\//, '') || 'qicheng' : 'qicheng'
const port = Number(process.env.LOCAL_DB_PORT || (dbUrl ? dbUrl.port : '') || 55432)
// 历史集群曾用该弱密码初始化；仅用于一次性轮换，轮换成功后不再使用。
const LEGACY_PASSWORD = 'postgres'

function maskedUrl() {
  return `postgresql://${user}:****@127.0.0.1:${port}/${database}`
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
  const result = spawnSync('net', ['session'], { stdio: 'ignore' })
  return result.status === 0
}

async function readState() {
  try {
    return JSON.parse(await readFile(stateFile, 'utf8'))
  } catch {
    return null
  }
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

async function runForeground() {
  const EmbeddedPostgres = (await import('embedded-postgres')).default
  await mkdir(stateDir, { recursive: true })

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user,
    password,
    port,
    persistent: true,
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
  })

  const initialised = existsSync(path.join(dataDir, 'PG_VERSION'))
  if (!initialised) {
    console.log(`[local-db] initialising cluster at ${dataDir}`)
    await pg.initialise()
  }

  await pg.start()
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
  console.log(`[local-db] ready: ${maskedUrl()}`)

  const shutdown = async () => {
    try {
      await pg.stop()
      await rm(stateFile, { force: true })
    } finally {
      process.exit(0)
    }
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
  setInterval(() => undefined, 1 << 30)
}

async function start() {
  if (await canConnect()) {
    console.log(`[local-db] already running on port ${port}`)
    return
  }
  // 集群可能在用旧密码运行：直接就地把密码轮换掉，而不是再拉一个进程。
  try {
    const legacyClient = await connectWith(LEGACY_PASSWORD)
    await legacyClient.end()
    await ensurePassword()
    console.log(`[local-db] already running on port ${port} (password rotated)`)
    return
  } catch {
    // 未运行或旧密码也不匹配，走正常启动流程
  }
  await mkdir(stateDir, { recursive: true })
  const scriptPath = fileURLToPath(import.meta.url)

  if (isWindows() && isElevated()) {
    // runas takes one command line; a batch wrapper preserves spaces in paths.
    const wrapper = path.join(stateDir, 'run-db.cmd')
    const newline = String.fromCharCode(13) + String.fromCharCode(10)
    const command = [
      '@echo off',
      `cd /d "${root}"`,
      `"${process.execPath}" "${scriptPath}" run >> "${logFile}" 2>&1`,
      '',
    ].join(newline)
    await writeFile(wrapper, command)
    const child = spawn('runas', ['/trustlevel:0x20000', `cmd.exe /c call "${wrapper}"`], {
      stdio: 'ignore',
      windowsHide: true,
    })
    child.unref()
    console.log('[local-db] elevated shell detected, launched via restricted token')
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
