'use strict'

/**
 * 内置 PostgreSQL 生命周期管理。
 *
 * 不依赖 embedded-postgres 的 JS API：打包后 asar 内的 .exe 无法执行，
 * 这里直接用 pg_ctl / initdb，二进制位置由调用方给定，路径完全可控。
 */
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { createRequire } = require('node:module')

const IS_WIN = process.platform === 'win32'
const EXE = IS_WIN ? '.exe' : ''

function createPg(pgRoot) {
  return {
    bin: path.join(pgRoot, 'bin'),
    pgCtl: path.join(pgRoot, 'bin', `pg_ctl${EXE}`),
    initdb: path.join(pgRoot, 'bin', `initdb${EXE}`),
  }
}

function isAsciiPath(value) {
  return /^[\x20-\x7E]+$/.test(value)
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) {
      copyTree(source, target)
    } else if (entry.isFile()) {
      fs.copyFileSync(source, target)
    }
  }
}

/**
 * PostgreSQL 的 initdb.exe 在含非 ASCII 字符的路径下会失败
 * （post-bootstrap 阶段报 invalid byte sequence）。
 *
 * 安装目录通常是英文的，可以直接用；开发环境或安装到中文目录时，
 * 需要把 bin/lib/share 复制到纯 ASCII 的运行时目录再启动。
 */
function prepareRuntime({ sourceRoot, targetRoot, version, log }) {
  if (isAsciiPath(sourceRoot)) {
    return { root: sourceRoot, reused: true, copied: false }
  }
  if (!isAsciiPath(targetRoot)) {
    throw new Error(`数据库运行时目录必须是纯英文路径，当前为：${targetRoot}`)
  }

  const marker = path.join(targetRoot, '.prepared.json')
  if (fs.existsSync(marker)) {
    try {
      const info = JSON.parse(fs.readFileSync(marker, 'utf8'))
      if (info.version === version && fs.existsSync(path.join(targetRoot, 'bin'))) {
        return { root: targetRoot, reused: true, copied: false }
      }
    } catch {
      // 标记损坏时重新准备
    }
  }

  log('正在准备内置数据库（首次启动需要复制约 100MB 组件）…')
  fs.rmSync(targetRoot, { recursive: true, force: true })
  for (const sub of ['bin', 'lib', 'share']) {
    copyTree(path.join(sourceRoot, sub), path.join(targetRoot, sub))
  }
  fs.writeFileSync(
    marker,
    JSON.stringify({ version, source: sourceRoot, preparedAt: new Date().toISOString() }, null, 2),
    'utf8',
  )
  return { root: targetRoot, reused: false, copied: true }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen({ port, host: '127.0.0.1' }, () => {
      server.close(() => resolve(true))
    })
  })
}

async function pickPort(preferred, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    const candidate = preferred + i
    if (await isPortFree(candidate)) return candidate
  }
  throw new Error(`端口 ${preferred}–${preferred + attempts - 1} 均被占用，无法启动内置数据库`)
}

/** 从 postmaster.pid 读端口（第 4 行），用于复用已在运行的实例 */
function runningPort(dataDir) {
  try {
    const lines = fs.readFileSync(path.join(dataDir, 'postmaster.pid'), 'utf8').split(/\r?\n/)
    const port = Number(lines[3])
    return Number.isFinite(port) ? port : null
  } catch {
    return null
  }
}

function isClusterRunning(pg, dataDir) {
  if (!fs.existsSync(path.join(dataDir, 'postmaster.pid'))) return false
  const result = spawnSync(pg.pgCtl, ['-D', dataDir, 'status'], {
    encoding: 'utf8',
    windowsHide: true,
  })
  return result.status === 0
}

function runSync(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim()
    throw new Error(`${path.basename(command)} 执行失败（退出码 ${result.status}）${detail ? `：${detail.slice(-600)}` : ''}`)
  }
  return result.stdout || ''
}

function assertBinaries(pg) {
  for (const file of [pg.pgCtl, pg.initdb]) {
    if (!fs.existsSync(file)) {
      throw new Error(`内置数据库组件缺失：${file}。安装包可能不完整，请重新安装。`)
    }
  }
}

/** 首次运行：初始化数据目录 */
function ensureCluster({ pg, dataDir, user, password, log }) {
  assertBinaries(pg)
  if (fs.existsSync(path.join(dataDir, 'PG_VERSION'))) return false

  // initdb 只接受「不存在」或「完全为空」的目录。上一次启动失败可能留下空目录，
  // 这里主动清掉；若目录里有别的东西则明确报错，绝不擅自删用户数据。
  if (fs.existsSync(dataDir)) {
    const entries = fs.readdirSync(dataDir)
    if (entries.length === 0) {
      fs.rmdirSync(dataDir)
    } else {
      throw new Error(
        `数据库目录已存在且非空，但缺少初始化标记（PG_VERSION）：${dataDir}\n` +
          '这通常来自另一次失败的启动。请先备份该目录，再删除后重新启动应用。',
      )
    }
  }
  fs.mkdirSync(path.dirname(dataDir), { recursive: true })

  log('正在初始化内置数据库（首次启动，约需 30 秒）…')
  const pwFile = path.join(path.dirname(dataDir), '.initpw')
  fs.writeFileSync(pwFile, password, { encoding: 'utf8', mode: 0o600 })
  try {
    runSync(pg.initdb, [
      '-D', dataDir,
      '-U', user,
      `--pwfile=${pwFile}`,
      '-A', 'scram-sha-256',
      '-E', 'UTF8',
      '--locale=C',
    ])
  } finally {
    try {
      fs.rmSync(pwFile, { force: true })
    } catch {
      // 忽略清理失败
    }
  }
  log('数据库初始化完成')
  return true
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function tailFile(file, lines = 20) {
  try {
    const content = fs.readFileSync(file, 'utf8').trimEnd().split(/\r?\n/)
    return content.slice(-lines).join('\n')
  } catch {
    return ''
  }
}

/**
 * 后台拉起一个子进程，stdout/stderr 全部写进日志文件。
 *
 * 不能用 spawnSync：postgres 会继承父进程的输出管道，同步等待会一直挂到数据库退出。
 * 也不能像以前那样用 stdio:'ignore'——pg_ctl 的失败信息只走 stderr，
 * 丢掉之后用户只能看到「连不上库」，真正的原因（找不到 postgres、日志文件被占用、
 * 被安全软件拦截…）全部丢失。
 */
function spawnDetached(command, args, outputFile, cwd, append = true) {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true })
  const fd = fs.openSync(outputFile, append ? 'a' : 'w')
  let child
  try {
    child = spawn(command, args, {
      detached: true,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
      cwd,
    })
  } finally {
    fs.closeSync(fd)
  }

  const handle = { command, outputFile, child, exitCode: undefined, error: null }
  child.on('error', (error) => {
    handle.error = error
  })
  child.on('exit', (code) => {
    handle.exitCode = code === null ? -1 : code
  })
  child.unref()
  return handle
}

/** 首选的启动方式：pg_ctl 会等数据库真正可接受连接后才返回 */
function start({ pg, dataDir, port, log }) {
  assertBinaries(pg)
  const logFile = path.join(dataDir, '..', 'postgres.log')
  const ctlLogFile = path.join(dataDir, '..', 'pgctl.log')

  log(`正在启动数据库（端口 ${port}）…`)
  // pg_ctl 的这段输出只对本次启动有效，每次覆盖写，失败时才能精确定位
  const handle = spawnDetached(
    pg.pgCtl,
    [
      '-D', dataDir,
      '-l', logFile,
      '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c max_connections=60`,
      'start',
    ],
    ctlLogFile,
    pg.bin,
    false,
  )
  // 不能 {...handle} 复制：exitCode 是后续由事件写入的，复制会丢更新
  handle.mode = 'pg_ctl'
  handle.logFile = logFile
  handle.ctlLogFile = ctlLogFile
  return handle
}

/**
 * 等待启动命令退出。
 *
 * 返回 true 表示命令成功退出（pg_ctl 退出码 0 即数据库已可连接），
 * 返回 false 表示命令仍在运行（pg_ctl 还在等 postgres 就绪），交由连接探测继续判断。
 * 退出码非 0 时直接抛出命令自身输出的失败原因，不再白等 90 秒。
 */
async function waitStarted(handle, timeoutMs = 90000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (handle.error) {
      throw new Error(`无法执行 ${path.basename(handle.command)}：${handle.error.message}`)
    }
    if (handle.exitCode !== undefined) {
      if (handle.exitCode === 0) return true
      const detail = tailFile(handle.outputFile)
      throw new Error(
        `${path.basename(handle.command)} 启动数据库失败（退出码 ${handle.exitCode}）` +
          `${detail ? `：\n${detail}` : ''}`,
      )
    }
    await sleep(200)
  }
  return false
}

/**
 * 上一次启动被强杀会留下 postmaster.pid，postgres 见到它就拒绝启动。
 * 只有在 pg_ctl status 明确判定集群未运行时才清理，避免误删活动实例的 pid 文件。
 */
function clearStalePid({ pg, dataDir, log }) {
  const pidFile = path.join(dataDir, 'postmaster.pid')
  if (!fs.existsSync(pidFile)) return false
  if (isClusterRunning(pg, dataDir)) return false
  try {
    fs.rmSync(pidFile, { force: true })
    log('已清理上次异常退出残留的 postmaster.pid')
    return true
  } catch (error) {
    log(`清理残留 postmaster.pid 失败：${error.message}`)
    return false
  }
}

/** 数据库启动失败时收集所有相关日志，避免只看到「连接被拒绝」这种无效信息 */
function readDiagnostics(dataDir, lines = 15) {
  const sections = []
  const pgLog = tailFile(path.join(dataDir, '..', 'postgres.log'), lines)
  const ctlLog = tailFile(path.join(dataDir, '..', 'pgctl.log'), lines)
  if (ctlLog) sections.push(`pg_ctl 输出：\n${ctlLog}`)
  if (pgLog) sections.push(`数据库日志：\n${pgLog}`)
  return sections.join('\n\n')
}

function stop({ pg, dataDir, log }) {
  if (!isClusterRunning(pg, dataDir)) return
  try {
    runSync(pg.pgCtl, ['-D', dataDir, '-m', 'fast', '-w', '-t', '60', 'stop'])
    log('数据库已停止')
  } catch (error) {
    log(`数据库停止失败：${error.message}`)
  }
}

function loadPgClient(serverRoot) {
  const req = createRequire(path.join(serverRoot, 'package.json'))
  return req('pg').Client
}

async function connect(serverRoot, options) {
  const Client = loadPgClient(serverRoot)
  const client = new Client({
    host: '127.0.0.1',
    port: options.port,
    user: options.user,
    password: options.password,
    database: options.database || 'postgres',
    connectionTimeoutMillis: 4000,
  })
  await client.connect()
  return client
}

async function waitReady(serverRoot, options, log, timeoutMs = 30000) {
  const startedAt = Date.now()
  let lastError = null
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const client = await connect(serverRoot, options)
      await client.query('SELECT 1')
      await client.end()
      return true
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, 700))
    }
  }
  throw new Error(
    `数据库启动后仍无法连接：${lastError ? lastError.message : '未知原因'}`,
  )
}

async function ensureDatabase(serverRoot, options) {
  const client = await connect(serverRoot, { ...options, database: 'postgres' })
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      options.database,
    ])
    if (exists.rowCount === 0) {
      const safe = options.database.replace(/"/g, '""')
      await client.query(`CREATE DATABASE "${safe}" ENCODING 'UTF8'`)
      return true
    }
    return false
  } finally {
    await client.end()
  }
}

function machineInfo() {
  return { platform: process.platform, arch: process.arch, cpus: os.cpus().length }
}

module.exports = {
  createPg,
  prepareRuntime,
  isAsciiPath,
  readDiagnostics,
  isPortFree,
  pickPort,
  runningPort,
  isClusterRunning,
  clearStalePid,
  ensureCluster,
  start,
  waitStarted,
  stop,
  connect,
  waitReady,
  ensureDatabase,
  machineInfo,
}
