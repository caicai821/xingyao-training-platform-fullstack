import { spawn } from 'node:child_process'
import type { AppConfig, SceneTunnelConfig } from '../config/env.js'
import { probeSceneConnection } from '../providers/sceneConnection.js'
import {
  defaultSshCommand,
  isLoopbackHost,
  sshTunnelArgs,
  type SpawnTunnelProcess,
  type TunnelProcess,
} from './sshTunnel.js'

export type SceneProbeStatus = 'online' | 'offline' | 'unauthorized' | 'unverified'
export type SceneConnectStatus = SceneProbeStatus | 'mock' | 'unconfigured' | 'invalid'

export interface SceneQuickConnectResult {
  ok: boolean
  status: SceneConnectStatus
  message: string
  /** 本次请求是否新建了 SSH 隧道；服务本来就可达时为 false */
  started: boolean
  checkedAt: string
}

type ProbeFn = (url: string, token: string) => Promise<{ status: SceneProbeStatus }>

export interface SceneTunnelOptions {
  probe?: ProbeFn
  spawnProcess?: SpawnTunnelProcess
  sshCommand?: string
  waitTimeoutMs?: number
  pollIntervalMs?: number
}

export { defaultSshCommand }
export type { SpawnTunnelProcess, TunnelProcess }

const STATUS_MESSAGES: Record<SceneConnectStatus, string> = {
  mock: '场景生成服务使用演示模式，无需建立 SSH 隧道',
  unconfigured: '后端尚未配置场景生成服务的地址或访问令牌',
  invalid: '场景生成服务地址无效',
  online: '连接成功，访问令牌已验证',
  offline: '无法连接生成服务，请检查 SSH 隧道或服务器地址',
  unauthorized: '生成服务可达，访问令牌校验失败',
  unverified: '服务已响应，请核对生成服务地址与接口路径',
}

const TUNNEL_ALIVE_OFFLINE = 'SSH 隧道已建立，但生成服务未响应，请检查 GPU 服务器上的适配器是否正在运行'
const TUNNEL_SPAWN_FAILED = '无法启动 SSH 隧道，请检查本机是否已安装 OpenSSH 客户端'
const TUNNEL_WAIT_MS = 22_000
const PROBE_INTERVAL_MS = 400

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function sceneEndpoint(url: string): URL | undefined {
  try {
    const endpoint = new URL(url)
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
      return undefined
    }
    return endpoint
  } catch {
    return undefined
  }
}

/** 与桌面版「一键直连」一致：本机回环端口转发到 GPU 服务器适配器端口，密钥免密 + 固定主机密钥。 */
export function sceneTunnelArgs(tunnel: SceneTunnelConfig, localPort: number): string[] {
  return sshTunnelArgs(tunnel, localPort)
}

function tunnelFailureMessage(details: string, localPort: number): string {
  if (/permission denied|authentication failed/i.test(details)) {
    return 'SSH 免密登录失败，请检查后端所在机器的 SSH 密钥配置'
  }
  if (/host key verification failed|host identification has changed|remote host identification has changed/i.test(details)) {
    return 'SSH 主机身份验证失败，请核对服务器主机密钥'
  }
  if (/address already in use|cannot listen|could not request local forwarding|bind \[/i.test(details)) {
    return `本机 ${localPort} 端口已占用，请检查是否有其他隧道在运行`
  }
  if (/could not resolve hostname|timed out|connection refused|network is unreachable|no route to host/i.test(details)) {
    return '无法连接 SSH 服务器，请检查服务器地址与网络'
  }
  return '后台隧道未连通生成服务，请检查服务器与网络后重试'
}

type TunnelAttempt = {
  ok: boolean
  status: SceneProbeStatus
  started: boolean
  message?: string
}

export function createSceneTunnelConnector(options: SceneTunnelOptions = {}) {
  const probe: ProbeFn = options.probe ?? ((url, token) => probeSceneConnection(url, token))
  const spawnProcess: SpawnTunnelProcess =
    options.spawnProcess ??
    ((command, args) =>
      spawn(command, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      }) as unknown as TunnelProcess)
  const sshCommand = options.sshCommand ?? defaultSshCommand()
  const waitTimeoutMs = options.waitTimeoutMs ?? TUNNEL_WAIT_MS
  const pollIntervalMs = options.pollIntervalMs ?? PROBE_INTERVAL_MS

  let active: { process: TunnelProcess; localPort: number; exited: boolean } | undefined
  let pending: Promise<SceneQuickConnectResult> | undefined

  function makeResult(
    ok: boolean,
    status: SceneConnectStatus,
    started: boolean,
    message = STATUS_MESSAGES[status],
  ): SceneQuickConnectResult {
    return { ok, status, message, started, checkedAt: new Date().toISOString() }
  }

  function keepTunnel(process: TunnelProcess, localPort: number) {
    const record = { process, localPort, exited: false }
    active = record
    const release = () => {
      record.exited = true
      if (active === record) active = undefined
    }
    process.on('close', release)
    process.on('error', release)
    process.stderr?.destroy?.()
    process.unref()
  }

  async function openTunnel(
    config: AppConfig,
    url: string,
    token: string,
    localPort: number,
  ): Promise<TunnelAttempt> {
    let child: TunnelProcess
    try {
      child = spawnProcess(sshCommand, sceneTunnelArgs(config.sceneTunnel, localPort))
    } catch {
      return { ok: false, status: 'offline', started: false, message: TUNNEL_SPAWN_FAILED }
    }

    let details = ''
    let exited = false
    let spawnError = false
    child.stderr?.on('data', (chunk) => {
      details = (details + String(chunk)).slice(-2048)
    })
    let markClosed: () => void = () => undefined
    const closed = new Promise<void>((resolve) => {
      markClosed = resolve
    })
    child.on('close', () => {
      exited = true
      markClosed()
    })
    child.on('error', () => {
      exited = true
      spawnError = true
      markClosed()
    })

    const stop = async () => {
      try {
        child.kill()
      } catch {
        // 进程可能已经退出
      }
      await Promise.race([closed, delay(500)])
    }

    const deadline = Date.now() + waitTimeoutMs
    let status: SceneProbeStatus = 'offline'
    while (Date.now() < deadline) {
      if (exited) break
      status = (await probe(url, token)).status
      if (status !== 'offline') break
      if (exited) break
      await Promise.race([delay(pollIntervalMs), closed])
    }

    // 健康检查已通过（或服务可达）：保留隧道，交给后续请求复用
    if (status !== 'offline') {
      if (!exited) keepTunnel(child, localPort)
      return { ok: status === 'online', status, started: !exited }
    }
    if (exited) {
      await closed
      return {
        ok: false,
        status: 'offline',
        started: false,
        message: spawnError ? TUNNEL_SPAWN_FAILED : tunnelFailureMessage(details, localPort),
      }
    }
    // SSH 连接仍在但生成服务迟迟不响应：不保留无效隧道，返回可操作的提示
    await stop()
    return { ok: false, status: 'offline', started: false, message: TUNNEL_ALIVE_OFFLINE }
  }

  async function connect(config: AppConfig): Promise<SceneQuickConnectResult> {
    const provider = config.sceneProvider
    if (provider.mode === 'mock') return makeResult(false, 'mock', false)
    const url = provider.url?.trim()
    const token = provider.token?.trim()
    if (!url || !token) return makeResult(false, 'unconfigured', false)
    const endpoint = sceneEndpoint(url)
    if (!endpoint) return makeResult(false, 'invalid', false)

    const initial = await probe(url, token)
    if (initial.status !== 'offline') {
      return makeResult(initial.status === 'online', initial.status, false)
    }
    // 只有指向本机回环地址的服务地址才能通过本机 SSH 隧道补齐
    if (!isLoopbackHost(endpoint.hostname)) return makeResult(false, 'offline', false)
    if (!config.sceneTunnel.host) {
      return makeResult(false, 'unconfigured', false, '本机服务未连通，请在 server/.env 中配置 SCENE_TUNNEL_HOST')
    }

    const localPort = Number(endpoint.port || (endpoint.protocol === 'https:' ? 443 : 80))
    if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535) {
      return makeResult(false, 'invalid', false)
    }
    if (active && active.localPort === localPort) {
      if (!active.exited) return makeResult(false, 'offline', false, TUNNEL_ALIVE_OFFLINE)
      active = undefined
    }

    const attempt = await openTunnel(config, url, token, localPort)
    return makeResult(attempt.ok, attempt.status, attempt.started, attempt.message)
  }

  function quickConnect(config: AppConfig): Promise<SceneQuickConnectResult> {
    if (!pending) {
      pending = connect(config)
        .catch((error: unknown) =>
          makeResult(
            false,
            'offline',
            false,
            `一键直连失败：${error instanceof Error ? error.message : '未知错误'}`,
          ),
        )
        .finally(() => {
          pending = undefined
        })
    }
    return pending
  }

  return { quickConnect }
}

const sharedConnector = createSceneTunnelConnector()

/** 网页端「一键直连」：按需在本机建立 SSH 隧道，并验证场景生成服务与访问令牌。 */
export function quickConnectSceneProvider(config: AppConfig): Promise<SceneQuickConnectResult> {
  return sharedConnector.quickConnect(config)
}
