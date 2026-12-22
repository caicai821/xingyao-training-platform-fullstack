#!/usr/bin/env node
/**
 * 星耀童行本地全栈按需启动器（浏览器版）。
 *
 * 双击桌面「启动星耀童行.cmd」运行：
 *   内置 PostgreSQL → Prisma 迁移 → Fastify 后端 → Vite 前端 → 打开浏览器
 *
 * 设计约束：
 * - 不创建计划任务/自启；保持本窗口运行，Ctrl+C 停止本次启动的服务。
 * - 已在运行的服务直接复用，不重复抢占端口。
 * - 只有本次启动器拉起的数据库才会在退出时停止，避免误停已有实例。
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const serverRoot = path.join(projectRoot, 'server')
const logsDir = path.join(projectRoot, 'logs')
const stateFile = path.join(logsDir, 'local-launcher.json')
const stoppingFile = path.join(logsDir, 'local-launcher.stopping')
const frontendPort = 5173
const frontendUrl = `http://localhost:${frontendPort}`

function readEnvFile(file) {
  const result = {}
  if (!fs.existsSync(file)) return result
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const index = trimmed.indexOf('=')
    if (index <= 0) continue
    result[trimmed.slice(0, index)] = trimmed.slice(index + 1)
  }
  return result
}

const serverEnvFile = readEnvFile(path.join(serverRoot, '.env'))
const backendPort = Number(serverEnvFile.PORT || 4000)
const backendHealthUrl = `http://127.0.0.1:${backendPort}/api/v1/health`
process.env.VITE_API_PROXY_TARGET ||= `http://127.0.0.1:${backendPort}`

fs.mkdirSync(logsDir, { recursive: true })

function log(message) {
  console.log(`[星耀童行] ${message}`)
}

function fail(message) {
  console.error(`[星耀童行] ${message}`)
}

async function isHttpOk(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1800) })
    return response.ok
  } catch {
    return false
  }
}

async function waitForHttp(url, label, timeoutMs = 90000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (await isHttpOk(url)) return true
    await new Promise((resolve) => setTimeout(resolve, 600))
  }
  throw new Error(`${label} 在 ${Math.round(timeoutMs / 1000)} 秒内未就绪：${url}`)
}

function runNodeSync(args, cwd, label) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (result.status !== 0) {
    throw new Error(`${label} 失败（退出码 ${result.status ?? 'unknown'}）`)
  }
}

function openBrowser(url) {
  if (process.env.XINGYAO_NO_BROWSER === '1') return
  try {
    const child = spawn('explorer.exe', [url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.unref()
  } catch {
    log(`请手动打开浏览器访问：${url}`)
  }
}

function spawnLogged(name, args, cwd, logFile) {
  const stream = fs.createWriteStream(logFile, { flags: 'a' })
  stream.write(`\n===== ${name} 启动 ${new Date().toISOString()} =====\n`)
  const child = spawn(process.execPath, args, {
    cwd,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  child.on('error', (error) => {
    stream.write(`\n===== ${name} 启动失败：${error.message} =====\n`)
    stream.end()
    fail(`${name} 进程启动失败：${error.message}`)
    void cleanup(1)
  })
  const relay = (chunk) => {
    const text = chunk.toString()
    stream.write(text)
    const trimmed = text.trimEnd()
    if (trimmed) console.log(`[${name}] ${trimmed}`)
  }
  child.stdout.on('data', relay)
  child.stderr.on('data', relay)
  child.on('exit', (code) => {
    stream.write(`\n===== ${name} 退出 code=${code} =====\n`)
    stream.end()
  })
  return child
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
    } else {
      child.kill('SIGTERM')
    }
  } catch {
    // 进程可能已经退出
  }
}

let backendChild = null
let frontendChild = null
let dbStartedByUs = false
let shuttingDown = false

function writeState() {
  fs.writeFileSync(
    stateFile,
    JSON.stringify(
      {
        startedAt: new Date().toISOString(),
        launcherPid: process.pid,
        frontendUrl,
        backendPort,
        frontendPort,
        dbStartedByUs,
        backendPid: backendChild?.pid ?? null,
        frontendPid: frontendChild?.pid ?? null,
      },
      null,
      2,
    ),
    'utf8',
  )
}

async function cleanup(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  log('正在停止本次启动的服务…')
  killTree(frontendChild)
  killTree(backendChild)
  if (dbStartedByUs) {
    try {
      runNodeSync([path.join(serverRoot, 'scripts', 'local-db.mjs'), 'stop'], serverRoot, '停止数据库')
    } catch (error) {
      fail(error.message)
    }
  }
  try {
    fs.rmSync(stateFile, { force: true })
    fs.rmSync(stoppingFile, { force: true })
  } catch {
    // 忽略状态文件清理失败
  }
  process.exit(exitCode)
}

process.on('SIGINT', () => void cleanup(0))
process.on('SIGTERM', () => void cleanup(0))
process.on('SIGHUP', () => void cleanup(0))

async function main() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 20) {
    throw new Error(`需要 Node.js 20.19 或更高版本，当前为 ${process.versions.node}`)
  }

  const viteBin = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  const tsxCli = path.join(serverRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  if (!fs.existsSync(viteBin) || !fs.existsSync(tsxCli)) {
    throw new Error('依赖不完整。请先在项目根目录运行 npm install，并在 server 目录运行 npm install。')
  }

  // 已有完整服务在运行：直接打开浏览器，不接管生命周期。
  if ((await isHttpOk(backendHealthUrl)) && (await isHttpOk(frontendUrl))) {
    log('检测到项目已在运行，直接打开浏览器。')
    openBrowser(frontendUrl)
    return
  }

  // 1. 数据库
  const dbStatus = spawnSync(
    process.execPath,
    [path.join(serverRoot, 'scripts', 'local-db.mjs'), 'status'],
    { cwd: serverRoot, encoding: 'utf8', windowsHide: true },
  )
  if (dbStatus.status !== 0) {
    log('正在启动内置 PostgreSQL…')
    runNodeSync([path.join(serverRoot, 'scripts', 'local-db.mjs'), 'start'], serverRoot, '启动数据库')
    dbStartedByUs = true
    // 尽早落状态：启动器中途被强杀时仍能追踪到本次拉起的进程
    writeState()
  } else {
    log('内置 PostgreSQL 已在运行，复用现有实例。')
  }

  // 2. 迁移
  log('正在检查数据库迁移…')
  runNodeSync([path.join(serverRoot, 'scripts', 'prisma.mjs'), 'migrate', 'deploy'], serverRoot, '数据库迁移')

  // 3. 后端
  if (await isHttpOk(backendHealthUrl)) {
    log(`后端已在端口 ${backendPort} 运行，复用现有实例。`)
  } else {
    log(`正在启动后端（端口 ${backendPort}）…`)
    backendChild = spawnLogged(
      'backend',
      [tsxCli, path.join(serverRoot, 'src', 'server.ts')],
      serverRoot,
      path.join(logsDir, 'local-backend.log'),
    )
    backendChild.on('exit', (code) => {
      if (!shuttingDown) {
        const externalStop = fs.existsSync(stoppingFile)
        if (!externalStop) fail(`后端进程退出（code=${code}），详见 logs/local-backend.log`)
        void cleanup(externalStop ? 0 : 1)
      }
    })
    writeState()
    await waitForHttp(backendHealthUrl, '后端')
  }

  // 4. 前端
  if (await isHttpOk(frontendUrl)) {
    log(`前端已在端口 ${frontendPort} 运行，复用现有实例。`)
  } else {
    log(`正在启动前端（端口 ${frontendPort}）…`)
    frontendChild = spawnLogged(
      'frontend',
      [viteBin, '--port', String(frontendPort), '--strictPort'],
      projectRoot,
      path.join(logsDir, 'local-frontend.log'),
    )
    frontendChild.on('exit', (code) => {
      if (!shuttingDown) {
        const externalStop = fs.existsSync(stoppingFile)
        if (!externalStop) fail(`前端进程退出（code=${code}），详见 logs/local-frontend.log`)
        void cleanup(externalStop ? 0 : 1)
      }
    })
    writeState()
    await waitForHttp(frontendUrl, '前端')
  }

  writeState()
  log(`启动完成：${frontendUrl}`)
  log('首次使用请在页面创建管理员账号（账号至少 3 位、密码至少 8 位）。')
  log('保持此窗口运行；按 Ctrl+C 停止本次启动的服务。')
  openBrowser(frontendUrl)

  // 若所有服务都是复用的，没有需要托管的子进程，打开浏览器后即可退出。
  if (!backendChild && !frontendChild && !dbStartedByUs) {
    return
  }

  await new Promise(() => {})
}

main().catch(async (error) => {
  fail(error instanceof Error ? error.message : String(error))
  await cleanup(1)
})