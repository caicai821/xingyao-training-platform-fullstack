#!/usr/bin/env node
/**
 * 停止由 start-local.mjs 本次拉起的本地服务。
 * 只杀状态文件记录且命令行仍属于本项目的进程，避免误杀复用 PID 的其它程序。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolvePwshCommand } from './pwsh-runtime.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const serverRoot = path.join(projectRoot, 'server')
const stateFile = path.join(projectRoot, 'logs', 'local-launcher.json')

function log(message) {
  console.log(`[星耀童行] ${message}`)
}

function commandLine(pid) {
  if (process.platform !== 'win32') return ''
  const result = spawnSync(
    resolvePwshCommand(),
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' | Select-Object -ExpandProperty CommandLine) -join ''`,
    ],
    { encoding: 'utf8', windowsHide: true },
  )
  return result.stdout || ''
}

function killProjectPid(pid) {
  if (!pid) return
  try {
    process.kill(pid, 0)
  } catch {
    return
  }
  const line = commandLine(pid)
  const normalizedLine = line.replace(/\//g, '\\').toLowerCase()
  const normalizedRoot = projectRoot.replace(/\//g, '\\').toLowerCase()
  if (process.platform === 'win32' && !line) {
    // 无法确认命令行时按「不确定」处理：宁可留下进程，也不误杀复用该 PID 的程序
    log(`无法确认 PID ${pid} 的命令行（PowerShell 7 不可用或查询失败），已跳过。`)
    return
  }
  if (process.platform === 'win32' && !normalizedLine.includes(normalizedRoot)) {
    log(`PID ${pid} 已不属于本项目，跳过。`)
    return
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    })
  } else {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // 已退出
    }
  }
  log(`已停止进程 ${pid}`)
}

async function main() {
  if (!fs.existsSync(stateFile)) {
    log('没有找到本次启动记录。若服务仍在运行，请在启动窗口按 Ctrl+C，或手动停止对应端口进程。')
    return
  }
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  // 通知仍在运行的启动器：这是外部手动停止，不要按崩溃报错。
  fs.writeFileSync(
    path.join(projectRoot, 'logs', 'local-launcher.stopping'),
    new Date().toISOString(),
    'utf8',
  )
  killProjectPid(state.frontendPid)
  killProjectPid(state.backendPid)
  killProjectPid(state.asrTunnelPid)
  if (state.dbStartedByUs) {
    const deadline = Date.now() + 10000
    while (fs.existsSync(stateFile) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  if (state.dbStartedByUs && fs.existsSync(stateFile)) {
    const result = spawnSync(
      process.execPath,
      [path.join(serverRoot, 'scripts', 'local-db.mjs'), 'stop'],
      { cwd: serverRoot, stdio: 'inherit', windowsHide: true },
    )
    if (result.status !== 0) {
      log('数据库停止命令返回非零退出码，请查看 server/.devdb/postgres.log。')
    }
  }
  killProjectPid(state.launcherPid)
  fs.rmSync(stateFile, { force: true })
  fs.rmSync(path.join(projectRoot, 'logs', 'local-launcher.stopping'), { force: true })
  log('停止完成。')
}

main().catch((error) => {
  console.error(`[星耀童行] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})