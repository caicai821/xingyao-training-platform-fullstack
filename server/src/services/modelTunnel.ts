import { spawn } from 'node:child_process'
import {
  DEFAULT_LLM_MODEL,
  type AppConfig,
  type LlmThinking,
  type SshTunnelConfig,
} from '../config/env.js'
import { probeLlmConnection } from '../providers/llmClient.js'
import {
  defaultSshCommand,
  isLoopbackHost,
  sshExecArgs,
  sshTunnelArgs,
  type SpawnTunnelProcess,
  type TunnelProcess,
} from './sshTunnel.js'

export type QwenProbeStatus = 'online' | 'offline' | 'unauthorized' | 'unverified'
export type ModelConnectStatus =
  | QwenProbeStatus
  | 'starting'
  | 'unconfigured'
  | 'invalid'
  | 'external'

export interface ModelQuickConnectResult {
  ok: boolean
  status: ModelConnectStatus
  message: string
  /** 本次请求是否新建了 SSH 隧道；服务本来就可达时为 false */
  started: boolean
  /** 本次请求是否向 GPU 服务器发出了启动 Qwen 服务的指令 */
  serviceStarted: boolean
  checkedAt: string
}

export interface QwenTarget {
  baseUrl: string
  apiKey: string
  model: string
  thinking: LlmThinking
  chatTemplateKwargs?: Record<string, unknown>
  healthUrl: string
  localPort: number
}

export interface QwenProbeResult {
  status: QwenProbeStatus
  message?: string
}

export interface RemoteCommandResult {
  code: number | null
  stdout: string
  stderr: string
}

type ProbeFn = (target: QwenTarget) => Promise<QwenProbeResult>
type HealthFn = (healthUrl: string) => Promise<boolean>
type RemoteRunner = (tunnel: SshTunnelConfig, command: string) => Promise<RemoteCommandResult>

export interface QwenTunnelOptions {
  probe?: ProbeFn
  probeHealth?: HealthFn
  runRemote?: RemoteRunner
  spawnProcess?: SpawnTunnelProcess
  sshCommand?: string
  /** 隧道建立后等待本机转发端口可就绪的时间 */
  waitTimeoutMs?: number
  /** 远端 Qwen 服务启动/加载模型时等待 /health 就绪的时间 */
  startWaitMs?: number
  pollIntervalMs?: number
}

export type QwenConnectConfig = Pick<AppConfig, 'sharedLlmProvider' | 'qwenTunnel' | 'qwenServiceDir'>

const QWEN_SERVICE_UNIT = 'qwen4-local.service'
const TUNNEL_WAIT_MS = 22_000
const START_WAIT_MS = 60_000
const PROBE_INTERVAL_MS = 400
const REMOTE_COMMAND_TIMEOUT_MS = 20_000

const STATUS_MESSAGES: Record<ModelConnectStatus, string> = {
  online: '连接成功，Qwen 模型已验证',
  unconfigured: '后端未配置自部署 Qwen 的地址或访问令牌，请检查 server/.env 中的 LLM_BASE_URL 与 LLM_API_KEY',
  invalid: '模型服务地址无效',
  external: '后端默认模型不是本机回环地址上的自部署 Qwen，无需建立 SSH 隧道',
  offline: '无法连接 Qwen 模型服务，请检查 SSH 隧道或 GPU 服务器',
  unauthorized: 'Qwen 服务可达，访问令牌校验失败，请检查 server/.env 中的 LLM_API_KEY',
  unverified: 'Qwen 服务已响应，但模型未就绪或返回异常',
  starting: 'Qwen 服务正在加载模型，请稍后重试',
}

const TUNNEL_ALIVE_OFFLINE =
  'SSH 隧道已建立，但 Qwen 服务未响应，请检查 GPU 服务器上的 qwen4-local.service 是否正在运行'
const TUNNEL_SPAWN_FAILED = '无法启动 SSH 隧道，请检查本机是否已安装 OpenSSH 客户端'

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function modelEndpoint(url: string): URL | undefined {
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

function modelHealthUrl(endpoint: URL): string {
  const health = new URL(endpoint)
  health.pathname = '/health'
  health.search = ''
  health.hash = ''
  return health.toString()
}

async function defaultProbeHealth(healthUrl: string): Promise<boolean> {
  try {
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(1500), redirect: 'error' })
    if (!response.ok) return false
    const body = (await response.json().catch(() => null)) as { status?: string } | null
    return body?.status === 'ok'
  } catch {
    return false
  }
}

async function defaultProbe(target: QwenTarget): Promise<QwenProbeResult> {
  if (!(await defaultProbeHealth(target.healthUrl))) return { status: 'offline' }
  const result = await probeLlmConnection({
    baseUrl: target.baseUrl,
    apiKey: target.apiKey,
    model: target.model,
    thinking: target.thinking,
    chatTemplateKwargs: target.chatTemplateKwargs,
  })
  if (result.ok) return { status: 'online', message: result.message }
  if (/密钥校验失败|HTTP 401|HTTP 403/.test(result.message)) {
    return { status: 'unauthorized', message: result.message }
  }
  return { status: 'unverified', message: result.message }
}

function sshFailureMessage(details: string, localPort?: number): string {
  if (/permission denied|authentication failed/i.test(details)) {
    return 'SSH 免密登录失败，请检查后端所在机器的 SSH 密钥配置'
  }
  if (/host key verification failed|host identification has changed|remote host identification has changed/i.test(details)) {
    return 'SSH 主机身份验证失败，请核对服务器主机密钥'
  }
  if (/address already in use|cannot listen|could not request local forwarding|bind \[/i.test(details)) {
    return `本机 ${localPort ?? ''} 端口已占用，请检查是否有其他隧道在运行`
  }
  if (/could not resolve hostname|timed out|connection refused|network is unreachable|no route to host|connection reset/i.test(details)) {
    return '无法连接 SSH 服务器，请检查服务器地址与网络'
  }
  return 'SSH 连接 GPU 服务器失败，请检查服务器地址、网络与免密密钥配置'
}

function isSshTransportFailure(result: RemoteCommandResult): boolean {
  return (
    result.code === 255 ||
    /permission denied|host key verification failed|host identification has changed|could not resolve hostname|connection timed out|connection refused|network is unreachable|no route to host/i.test(
      result.stderr,
    )
  )
}

function lastLine(text: string): string {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .at(-1)
      ?.slice(0, 200) ?? ''
  )
}

function createRemoteRunner(tunnel: SshTunnelConfig, sshCommand: string): RemoteRunner {
  return (_tunnel, command) =>
    new Promise((resolve) => {
      let stdout = ''
      let stderr = ''
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = (result: RemoteCommandResult) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        resolve(result)
      }
      let child: ReturnType<typeof spawn>
      try {
        child = spawn(sshCommand, sshExecArgs(tunnel, command), {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      } catch (error) {
        resolve({
          code: -1,
          stdout: '',
          stderr: error instanceof Error ? error.message : '无法启动 SSH 客户端',
        })
        return
      }
      timer = setTimeout(() => {
        try {
          child.kill()
        } catch {
          // 进程可能已经退出
        }
        finish({ code: -1, stdout, stderr: `${stderr}\nSSH 命令执行超时` })
      }, REMOTE_COMMAND_TIMEOUT_MS)
      child.stdout?.on('data', (chunk) => {
        stdout += String(chunk)
      })
      child.stderr?.on('data', (chunk) => {
        stderr += String(chunk)
      })
      child.on('error', (error) => {
        finish({ code: -1, stdout, stderr: `${stderr}${error.message}` })
      })
      child.on('close', (code) => {
        finish({ code, stdout, stderr })
      })
    })
}

type RemoteServiceState = {
  ok: boolean
  /** 远端服务已在运行或已发出启动指令，但模型尚未就绪 */
  starting: boolean
  /** 本次是否执行了启动脚本 */
  started: boolean
  message?: string
}

async function ensureRemoteQwenService(
  config: QwenConnectConfig,
  runRemote: RemoteRunner,
): Promise<RemoteServiceState> {
  const tunnel = config.qwenTunnel
  const healthCommand = `curl --noproxy '*' -fsS --max-time 4 http://127.0.0.1:${tunnel.remotePort}/health`
  const status = await runRemote(
    tunnel,
    `printf 'state='; systemctl is-active ${QWEN_SERVICE_UNIT} 2>/dev/null || true; printf '\\nhealth='; ${healthCommand} 2>/dev/null || true`,
  )
  if (isSshTransportFailure(status)) {
    return { ok: false, starting: false, started: false, message: sshFailureMessage(status.stderr) }
  }
  if (status.code !== 0) {
    const detail = lastLine(status.stderr || status.stdout)
    return {
      ok: false,
      starting: false,
      started: false,
      message: `无法检查 GPU 服务器上的 Qwen 服务${detail ? `：${detail}` : '，请检查 SSH 免密登录配置'}`,
    }
  }
  const state = /(?:^|\r?\n)state=([^\r\n]*)/.exec(status.stdout)?.[1]?.trim() ?? ''
  const healthLine = /(?:^|\r?\n)health=([^\r\n]*)/.exec(status.stdout)?.[1] ?? ''
  const healthy = /"status"\s*:\s*"ok"/.test(healthLine)
  if (state === 'active' && healthy) {
    return { ok: true, starting: false, started: false }
  }
  if (state === 'active' || state === 'activating' || state === 'reloading' || state === 'refreshing') {
    return { ok: true, starting: true, started: false }
  }

  const start = await runRemote(
    tunnel,
    `bash ${config.qwenServiceDir}/scripts/start.sh`,
  )
  if (isSshTransportFailure(start)) {
    return { ok: false, starting: false, started: false, message: sshFailureMessage(start.stderr) }
  }
  if (start.code !== 0) {
    const detail = lastLine(start.stderr || start.stdout)
    return {
      ok: false,
      starting: false,
      started: false,
      message: `Qwen 服务启动失败${detail ? `：${detail}` : '，请检查 GPU 服务器上的服务配置'}`,
    }
  }
  return { ok: true, starting: true, started: true }
}

export function createQwenTunnelConnector(options: QwenTunnelOptions = {}) {
  const probe: ProbeFn = options.probe ?? defaultProbe
  const probeHealth: HealthFn = options.probeHealth ?? defaultProbeHealth
  const spawnProcess: SpawnTunnelProcess =
    options.spawnProcess ??
    ((command, args) =>
      spawn(command, args, {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      }) as unknown as TunnelProcess)
  const sshCommand = options.sshCommand ?? defaultSshCommand()
  const waitTimeoutMs = options.waitTimeoutMs ?? TUNNEL_WAIT_MS
  const startWaitMs = options.startWaitMs ?? START_WAIT_MS
  const pollIntervalMs = options.pollIntervalMs ?? PROBE_INTERVAL_MS

  let active: { process: TunnelProcess; localPort: number; exited: boolean } | undefined
  let pending: Promise<ModelQuickConnectResult> | undefined

  function makeResult(
    ok: boolean,
    status: ModelConnectStatus,
    started: boolean,
    serviceStarted: boolean,
    message?: string,
  ): ModelQuickConnectResult {
    return {
      ok,
      status,
      message: message || STATUS_MESSAGES[status],
      started,
      serviceStarted,
      checkedAt: new Date().toISOString(),
    }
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

  async function waitForHealth(healthUrl: string, waitMs: number): Promise<boolean> {
    const deadline = Date.now() + waitMs
    while (Date.now() < deadline) {
      if (await probeHealth(healthUrl)) return true
      await delay(pollIntervalMs)
    }
    return false
  }

  async function openTunnel(
    tunnelConfig: SshTunnelConfig,
    target: QwenTarget,
    waitMs: number,
    keepOnTimeout: boolean,
  ): Promise<{
    healthy: boolean
    exited: boolean
    started: boolean
    kept: boolean
    message?: string
  }> {
    let child: TunnelProcess
    try {
      child = spawnProcess(sshCommand, sshTunnelArgs(tunnelConfig, target.localPort))
    } catch {
      return { healthy: false, exited: true, started: false, kept: false, message: TUNNEL_SPAWN_FAILED }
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

    const deadline = Date.now() + waitMs
    let healthy = false
    while (Date.now() < deadline) {
      if (exited) break
      if (await probeHealth(target.healthUrl)) {
        healthy = true
        break
      }
      if (exited) break
      await Promise.race([delay(pollIntervalMs), closed])
    }

    if (healthy) {
      if (!exited) keepTunnel(child, target.localPort)
      return { healthy: true, exited, started: !exited, kept: !exited }
    }
    if (exited) {
      await closed
      return {
        healthy: false,
        exited: true,
        started: false,
        kept: false,
        message: spawnError ? TUNNEL_SPAWN_FAILED : sshFailureMessage(details, target.localPort),
      }
    }
    if (keepOnTimeout) {
      keepTunnel(child, target.localPort)
      return { healthy: false, exited: false, started: true, kept: true }
    }
    await stop()
    return { healthy: false, exited: false, started: false, kept: false }
  }

  async function connect(config: QwenConnectConfig): Promise<ModelQuickConnectResult> {
    const provider = config.sharedLlmProvider
    const url = provider.url?.trim()
    const token = provider.token?.trim()
    if (!url || !token) return makeResult(false, 'unconfigured', false, false)
    const endpoint = modelEndpoint(url)
    if (!endpoint) return makeResult(false, 'invalid', false, false)
    const localPort = Number(endpoint.port || (endpoint.protocol === 'https:' ? 443 : 80))
    if (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535) {
      return makeResult(false, 'invalid', false, false)
    }
    const target: QwenTarget = {
      baseUrl: url,
      apiKey: token,
      model: provider.model?.trim() || DEFAULT_LLM_MODEL,
      thinking: provider.thinking ?? 'disabled',
      chatTemplateKwargs: provider.chatTemplateKwargs,
      healthUrl: modelHealthUrl(endpoint),
      localPort,
    }

    const initial = await probe(target)
    if (initial.status !== 'offline') {
      return makeResult(
        initial.status === 'online',
        initial.status,
        false,
        false,
        initial.message,
      )
    }
    // 只有指向本机回环地址的模型服务才能通过本机 SSH 隧道补齐
    if (!isLoopbackHost(endpoint.hostname)) return makeResult(false, 'external', false, false)
    if (!config.qwenTunnel.host) {
      return makeResult(false, 'unconfigured', false, false, '本机服务未连通，请在 server/.env 中配置 SCENE_TUNNEL_HOST')
    }

    const runRemote: RemoteRunner =
      options.runRemote ?? ((tunnel, command) => createRemoteRunner(tunnel, sshCommand)(tunnel, command))
    const remote = await ensureRemoteQwenService(config, runRemote)
    if (!remote.ok) return makeResult(false, 'offline', false, false, remote.message)
    const waitMs = remote.starting ? startWaitMs : waitTimeoutMs
    const startingMessage = remote.started
      ? '已启动 Qwen 服务，模型仍在加载，请稍后再次点击「一键直连」'
      : 'Qwen 服务正在加载模型，请稍后再次点击「一键直连」'

    // 已有存活隧道（例如之前建立过）：直接等待远端服务恢复，不重复占用本地端口
    if (active && active.localPort === localPort && !active.exited) {
      const healthy = await waitForHealth(target.healthUrl, waitMs)
      if (healthy) {
        const verified = await probe(target)
        return makeResult(
          verified.status === 'online',
          verified.status,
          false,
          remote.started,
          verified.message,
        )
      }
      if (remote.starting) return makeResult(false, 'starting', false, remote.started, startingMessage)
      return makeResult(false, 'offline', false, false, TUNNEL_ALIVE_OFFLINE)
    }
    if (active) active = undefined

    const opened = await openTunnel(config.qwenTunnel, target, waitMs, remote.starting)
    if (opened.healthy) {
      const verified = await probe(target)
      return makeResult(
        verified.status === 'online',
        verified.status,
        opened.started,
        remote.started,
        verified.message,
      )
    }
    if (opened.exited) return makeResult(false, 'offline', false, false, opened.message)
    if (remote.starting && opened.kept) {
      return makeResult(false, 'starting', opened.started, remote.started, startingMessage)
    }
    return makeResult(false, 'offline', false, false, TUNNEL_ALIVE_OFFLINE)
  }

  function quickConnect(config: QwenConnectConfig): Promise<ModelQuickConnectResult> {
    if (!pending) {
      pending = connect(config)
        .catch((error: unknown) =>
          makeResult(
            false,
            'offline',
            false,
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

const sharedConnector = createQwenTunnelConnector()

/** 网页端「一键直连」：按需启动 GPU 服务器上的自部署 Qwen、建立 SSH 隧道并验证模型。 */
export function quickConnectQwenModel(config: QwenConnectConfig): Promise<ModelQuickConnectResult> {
  return sharedConnector.quickConnect(config)
}
