'use strict'

/**
 * 把后端 Fastify 作为子进程托管。
 *
 * 用 Electron 自带的 Node 运行（ELECTRON_RUN_AS_NODE=1），这样安装包里
 * 不需要再捆一个 node.exe，也避免 PATH 上缺少 node 导致启动失败。
 */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

function httpGet(url, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const request = http.get(url, { timeout: timeoutMs }, (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => {
        body += chunk
      })
      response.on('end', () => resolve({ status: response.statusCode, body }))
    })
    request.on('timeout', () => {
      request.destroy()
      resolve({ status: 0, body: '' })
    })
    request.on('error', () => resolve({ status: 0, body: '' }))
  })
}

class BackendProcess {
  constructor({ serverRoot, env, logFile, onLog }) {
    this.serverRoot = serverRoot
    this.env = env
    this.logFile = logFile
    this.onLog = onLog
    this.child = null
    this.exited = false
    this.exitInfo = null
  }

  start() {
    const entry = path.join(this.serverRoot, 'dist', 'server.js')
    if (!fs.existsSync(entry)) {
      throw new Error(`后端程序缺失：${entry}`)
    }

    fs.mkdirSync(path.dirname(this.logFile), { recursive: true })
    const stream = fs.createWriteStream(this.logFile, { flags: 'a' })
    stream.write(`\n===== 启动 ${new Date().toISOString()} =====\n`)

    this.child = spawn(process.execPath, [entry], {
      cwd: this.serverRoot,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...this.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    const relay = (chunk) => {
      const text = chunk.toString()
      stream.write(text)
      if (this.onLog) this.onLog(text.trimEnd())
    }
    this.child.stdout.on('data', relay)
    this.child.stderr.on('data', relay)

    this.child.on('exit', (code, signal) => {
      this.exited = true
      this.exitInfo = { code, signal }
      stream.write(`\n===== 后端退出 code=${code} signal=${signal} =====\n`)
    })

    return this.child
  }

  async waitHealthy(baseUrl, timeoutMs = 60000) {
    const startedAt = Date.now()
    let last = null
    while (Date.now() - startedAt < timeoutMs) {
      if (this.exited) {
        throw new Error(
          `后端进程已退出（code=${this.exitInfo?.code ?? '?'}）。日志：${this.logFile}`,
        )
      }
      const result = await httpGet(`${baseUrl}/api/v1/health`)
      if (result.status === 200) return true
      if (result.status === 503) {
        // 进程活着但数据库不通，继续等一会儿，多数是连接池尚未建立
        last = 'health 返回 503（数据库暂不可用）'
      }
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
    throw new Error(`后端在 60 秒内未就绪${last ? `：${last}` : ''}。日志：${this.logFile}`)
  }

  async stop(timeoutMs = 8000) {
    if (!this.child || this.exited) return
    const child = this.child
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          if (process.platform === 'win32') {
            spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
              windowsHide: true,
              stdio: 'ignore',
            })
          } else {
            child.kill('SIGKILL')
          }
        } catch {
          // 进程可能已经结束
        }
        resolve()
      }, timeoutMs)

      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      try {
        child.kill('SIGTERM')
      } catch {
        clearTimeout(timer)
        resolve()
      }
    })
  }
}

module.exports = { BackendProcess, httpGet }
