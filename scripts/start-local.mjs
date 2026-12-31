#!/usr/bin/env node
/**
 * 星耀童行本地全栈按需启动器（浏览器版）。
 *
 * 双击项目根目录「启动项目.bat」运行（通过 PowerShell 7）：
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
import { resolvePwshCommand } from './pwsh-runtime.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const serverRoot = path.join(projectRoot, 'server')
const logsDir = path.join(projectRoot, 'logs')
const stateFile = path.join(logsDir, 'local-launcher.json')
const stoppingFile = path.join(logsDir, 'local-launcher.stopping')
const frontendPort = 5173
const frontendUrl = `http://localhost:${frontendPort}`
const asrTunnelScript = path.join(__dirname, 'asr-tunnel.ps1')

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

function formatExitCode(code) {
  if (typeof code !== 'number') return String(code)
  if (code < 0 || code > 0xffff) {
    const hex = (code >>> 0).toString(16).toUpperCase().padStart(8, '0')
    return `${code} (0x${hex})`
  }
  return String(code)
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
    stream.write(`\n===== ${name} 退出 code=${formatExitCode(code)} =====\n`)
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
let asrTunnelChild = null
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
        asrTunnelPid: asrTunnelChild?.pid ?? null,
      },
      null,
      2,
    ),
    'utf8',
  )
}

function recordAsrTunnelPid(pid) {
  try {
    if (!fs.existsSync(stateFile)) return
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    if (state.launcherPid !== process.pid) return
    state.asrTunnelPid = pid
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8')
  } catch {
    // 退出时状态文件可能已被清理。
  }
}

function isLoopbackUrl(raw) {
  try {
    const url = new URL(raw)
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname.toLowerCase())
    )
  } catch {
    return false
  }
}

async function isAsrReachable(baseUrl) {
  try {
    const response = await fetch(new URL('/health', baseUrl), {
      signal: AbortSignal.timeout(1500),
    })
    await response.body?.cancel()
    return true
  } catch {
    return false
  }
}

async function ensureAsrTunnel() {
  if (process.platform !== 'win32') return
  const asrBaseUrl = (serverEnvFile.ASR_BASE_URL || '').trim()
  if (!asrBaseUrl || !isLoopbackUrl(asrBaseUrl)) return
  if (await isAsrReachable(asrBaseUrl)) {
    log('语音转写服务已连通，复用现有隧道。')
    return
  }
  if (shuttingDown) return
  if (!fs.existsSync(asrTunnelScript)) {
    fail('缺少语音转写隧道脚本 scripts/asr-tunnel.ps1，语音样本分析可能无法使用。')
    return
  }
  log('正在建立语音转写 SSH 隧道…')
  asrTunnelChild = spawn(
    resolvePwshCommand(),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', asrTunnelScript],
    { cwd: projectRoot, stdio: 'ignore', windowsHide: true },
  )
  asrTunnelChild.on('error', (error) => {
    fail(`语音转写隧道启动失败：${error.message}`)
    asrTunnelChild = null
    recordAsrTunnelPid(null)
  })
  asrTunnelChild.on('exit', (code) => {
    if (asrTunnelChild && !shuttingDown) {
      fail(`语音转写隧道进程退出（code=${formatExitCode(code)}），语音样本分析可能无法使用`)
    }
    asrTunnelChild = null
    recordAsrTunnelPid(null)
  })
  asrTunnelChild.unref()
  recordAsrTunnelPid(asrTunnelChild.pid ?? null)
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    if (shuttingDown || !asrTunnelChild) return
    if (await isAsrReachable(asrBaseUrl)) {
      log('语音转写 SSH 隧道已连通。')
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  if (!shuttingDown && asrTunnelChild) fail('语音转写隧道在 20 秒内未连通，请检查 GPU 服务器上的 funasr-server 或 SSH 配置。')
}

async function cleanup(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  log('正在停止本次启动的服务…')
  killTree(asrTunnelChild)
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
  const [nodeMajorText = '0', nodeMinorText = '0'] = process.versions.node.split('.')
  const nodeMajor = Number(nodeMajorText)
  const nodeMinor = Number(nodeMinorText)
  if (nodeMajor < 20 || (nodeMajor === 20 && nodeMinor < 19)) {
    throw new Error(`需要 Node.js 20.19 或更高版本，当前为 ${process.versions.node}`)
  }
  if (process.platform === 'win32' && nodeMajor === 24 && nodeMinor < 16) {
    throw new Error(
      `Windows 上 Node.js 24.0-24.15 存在本机 TCP 连接崩溃问题（0xC0000409），当前为 ${process.versions.node}；请通过「启动项目.bat」启动以自动使用修复版运行时，或升级到 Node.js 24.16 及以上。`,
    )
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
        if (!externalStop) fail(`后端进程退出（code=${formatExitCode(code)}），详见 logs/local-backend.log`)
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
        if (!externalStop) fail(`前端进程退出（code=${formatExitCode(code)}），详见 logs/local-frontend.log`)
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

  // 可选的转写服务由本次启动器在后台管理，不阻塞档案与训练。
  void ensureAsrTunnel().catch((error) => fail('语音转写服务连接失败：' + error.message))
  await new Promise(() => {})
}

main().catch(async (error) => {
  fail(error instanceof Error ? error.message : String(error))
  await cleanup(1)
})