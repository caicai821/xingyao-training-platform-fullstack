import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config/env.js'
import {
  createQwenTunnelConnector,
  type QwenProbeResult,
  type QwenTarget,
  type RemoteCommandResult,
} from '../src/services/modelTunnel.js'
import {
  sshExecArgs,
  sshTunnelArgs,
  type SpawnTunnelProcess,
  type TunnelProcess,
} from '../src/services/sshTunnel.js'

function testConfig(overrides: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused/test',
    SCENE_TUNNEL_HOST: 'gpu.example.test',
    SCENE_TUNNEL_PORT: '2222',
    SCENE_TUNNEL_USER: 'linux',
    SCENE_TUNNEL_IDENTITY_FILE: '~/.ssh/xingyao-scene',
    SCENE_TUNNEL_KNOWN_HOSTS_FILE: '~/.ssh/known_hosts_xingyao_scene',
    LLM_BASE_URL: 'http://127.0.0.1:18080/v1',
    LLM_API_KEY: 'qwen-test-key',
    LLM_MODEL: 'qwen4-35b-a3b',
    ...overrides,
  })
}

class FakeTunnel extends EventEmitter {
  stderr = new PassThrough()
  killed = false
  unrefed = false

  kill() {
    this.killed = true
    this.emit('close', null)
    return true
  }

  unref() {
    this.unrefed = true
  }
}

function fakeSpawner(onSpawn?: (process: FakeTunnel, args: string[]) => void) {
  const calls: Array<{ command: string; args: string[] }> = []
  const processes: FakeTunnel[] = []
  const spawnProcess: SpawnTunnelProcess = (command, args) => {
    calls.push({ command, args })
    const process = new FakeTunnel()
    processes.push(process)
    onSpawn?.(process, args)
    return process as unknown as TunnelProcess
  }
  return { calls, processes, spawnProcess }
}

const ACTIVE_HEALTHY = 'state=active\nhealth={"status":"ok"}\n'
const INACTIVE = 'state=inactive\nhealth=\n'

function remoteStub(handler: (command: string) => RemoteCommandResult) {
  const calls: string[] = []
  const runRemote = vi.fn(async (_tunnel: unknown, command: string) => {
    calls.push(command)
    return handler(command)
  })
  return { calls, runRemote }
}

const offlineProbe = async (): Promise<QwenProbeResult> => ({ status: 'offline' })
const onlineProbe = async (): Promise<QwenProbeResult> => ({
  status: 'online',
  message: '模型连接成功，已验证对话与 JSON 输出',
})

describe('Qwen model tunnel quick connect', () => {
  it('builds SSH args forwarding loopback model port and remote exec args', () => {
    const config = testConfig()
    expect(config.qwenTunnel.remotePort).toBe(18080)
    expect(config.qwenServiceDir).toBe('/home/linux/qwen4-35b-local')
    const tunnel = { ...config.qwenTunnel, identityFile: 'C:\\Users\\me\\.ssh\\key', knownHostsFile: 'C:\\Users\\me\\.ssh\\kh' }
    const args = sshTunnelArgs(tunnel, 18080)
    expect(args).toContain('-N')
    expect(args[args.indexOf('-p') + 1]).toBe('2222')
    expect(args[args.indexOf('-i') + 1]).toBe('C:/Users/me/.ssh/key')
    expect(args[args.indexOf('-L') + 1]).toBe('127.0.0.1:18080:127.0.0.1:18080')
    expect(args.at(-1)).toBe('linux@gpu.example.test')

    const execArgs = sshExecArgs(tunnel, 'systemctl is-active qwen4-local.service')
    expect(execArgs).not.toContain('-N')
    expect(execArgs).not.toContain('-L')
    expect(execArgs.at(-1)).toBe('systemctl is-active qwen4-local.service')
  })

  it('没有配置主机时不执行远端命令', async () => {
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({ probe: offlineProbe, runRemote })
    const result = await connector.quickConnect(testConfig({ SCENE_TUNNEL_HOST: '' }))
    expect(result.status).toBe('unconfigured')
    expect(runRemote).not.toHaveBeenCalled()
  })

  it('reports unconfigured without touching SSH when key is missing', async () => {
    const spawn = fakeSpawner()
    const probe = vi.fn(offlineProbe)
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({ probe, spawnProcess: spawn.spawnProcess, runRemote })

    const result = await connector.quickConnect(testConfig({ LLM_API_KEY: '' }))
    expect(result).toMatchObject({ ok: false, status: 'unconfigured', started: false, serviceStarted: false })
    expect(probe).not.toHaveBeenCalled()
    expect(runRemote).not.toHaveBeenCalled()
    expect(spawn.calls).toHaveLength(0)
  })

  it('returns online immediately when the model service is already reachable', async () => {
    const spawn = fakeSpawner()
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({
      probe: onlineProbe,
      spawnProcess: spawn.spawnProcess,
      runRemote,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: true, status: 'online', started: false, serviceStarted: false })
    expect(runRemote).not.toHaveBeenCalled()
    expect(spawn.calls).toHaveLength(0)
  })

  it('does not start an SSH tunnel for external model addresses', async () => {
    const spawn = fakeSpawner()
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      spawnProcess: spawn.spawnProcess,
      runRemote,
    })
    const result = await connector.quickConnect(testConfig({ LLM_BASE_URL: 'https://api.deepseek.com/v1' }))
    expect(result).toMatchObject({ ok: false, status: 'external', started: false })
    expect(runRemote).not.toHaveBeenCalled()
    expect(spawn.calls).toHaveLength(0)
  })

  it('starts the SSH tunnel when the remote service is active and reports online', async () => {
    const spawn = fakeSpawner()
    let tunnelUp = false
    const probe = vi.fn(async () => (tunnelUp ? onlineProbe() : offlineProbe()))
    const { calls, runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({
      probe,
      probeHealth: async () => tunnelUp,
      runRemote,
      spawnProcess: (command, args) => {
        const process = spawn.spawnProcess(command, args)
        setTimeout(() => {
          tunnelUp = true
        }, 10)
        return process
      },
      sshCommand: '/fake/ssh',
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
    })
    const config = testConfig()
    const result = await connector.quickConnect(config)
    expect(result).toMatchObject({ ok: true, status: 'online', started: true, serviceStarted: false })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('systemctl is-active qwen4-local.service')
    expect(spawn.calls).toHaveLength(1)
    expect(spawn.calls[0].command).toBe('/fake/ssh')
    expect(spawn.calls[0].args[spawn.calls[0].args.indexOf('-L') + 1]).toBe(
      '127.0.0.1:18080:127.0.0.1:18080',
    )
    expect(spawn.processes[0].killed).toBe(false)
    expect(spawn.processes[0].unrefed).toBe(true)
  })

  it('starts the remote Qwen service before waiting for health through the tunnel', async () => {
    const spawn = fakeSpawner()
    let tunnelUp = false
    let healthChecks = 0
    const probe = vi.fn(async () => (tunnelUp ? onlineProbe() : offlineProbe()))
    const { calls, runRemote } = remoteStub((command) => {
      if (command.includes('systemctl is-active')) return { code: 0, stdout: INACTIVE, stderr: '' }
      return { code: 0, stdout: '', stderr: '' }
    })
    const connector = createQwenTunnelConnector({
      probe,
      probeHealth: async () => {
        healthChecks += 1
        if (healthChecks >= 3) tunnelUp = true
        return tunnelUp
      },
      runRemote,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
      startWaitMs: 1000,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: true, status: 'online', started: true, serviceStarted: true })
    expect(calls).toHaveLength(2)
    expect(calls[1]).toBe('bash /home/linux/qwen4-35b-local/scripts/start.sh')
    expect(spawn.processes[0].killed).toBe(false)
    expect(spawn.processes[0].unrefed).toBe(true)
  })

  it('reports the remote start failure without opening a tunnel', async () => {
    const spawn = fakeSpawner()
    const { runRemote } = remoteStub((command) => {
      if (command.includes('systemctl is-active')) return { code: 0, stdout: INACTIVE, stderr: '' }
      return {
        code: 1,
        stdout: '',
        stderr: 'Failed to start qwen4-local.service: Interactive authentication required.\n',
      }
    })
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      spawnProcess: spawn.spawnProcess,
      runRemote,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'offline', started: false, serviceStarted: false })
    expect(result.message).toContain('Qwen 服务启动失败')
    expect(result.message).toContain('Interactive authentication required')
    expect(spawn.calls).toHaveLength(0)
  })

  it('maps SSH authentication failures during the remote service check', async () => {
    const spawn = fakeSpawner()
    const { runRemote } = remoteStub(() => ({
      code: 255,
      stdout: '',
      stderr: 'linux@gpu.example.test: Permission denied (publickey).\r\n',
    }))
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      spawnProcess: spawn.spawnProcess,
      runRemote,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'offline' })
    expect(result.message).toContain('SSH 免密登录失败')
    expect(spawn.calls).toHaveLength(0)
  })

  it('keeps the tunnel and reports starting while the model is still loading', async () => {
    const spawn = fakeSpawner()
    const { calls, runRemote } = remoteStub((command) => {
      if (command.includes('systemctl is-active')) return { code: 0, stdout: INACTIVE, stderr: '' }
      return { code: 0, stdout: '', stderr: '' }
    })
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      probeHealth: async () => false,
      runRemote,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      startWaitMs: 30,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'starting', started: true, serviceStarted: true })
    expect(result.message).toContain('已启动 Qwen 服务')
    expect(calls).toHaveLength(2)
    expect(spawn.processes[0].killed).toBe(false)
    expect(spawn.processes[0].unrefed).toBe(true)
  })

  it('does not restart an active service that is still loading', async () => {
    const spawn = fakeSpawner()
    const { calls, runRemote } = remoteStub(() => ({
      code: 0,
      stdout: 'state=active\nhealth=\n',
      stderr: '',
    }))
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      probeHealth: async () => false,
      runRemote,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      startWaitMs: 30,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'starting', started: true, serviceStarted: false })
    expect(result.message).toContain('正在加载模型')
    expect(calls).toHaveLength(1)
    expect(spawn.processes[0].unrefed).toBe(true)
  })

  it('maps SSH bind failures to a port-occupied message', async () => {
    const spawn = fakeSpawner((process) => {
      queueMicrotask(() => {
        process.stderr.write('bind [127.0.0.1]:18080: Address already in use\r\n')
        process.emit('close', 255)
      })
    })
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      probeHealth: async () => false,
      runRemote,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 100,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'offline', started: false })
    expect(result.message).toContain('18080 端口已占用')
  })

  it('maps SSH key failures on tunnel startup', async () => {
    const spawn = fakeSpawner((process) => {
      queueMicrotask(() => {
        process.stderr.write('linux@gpu.example.test: Permission denied (publickey).\r\n')
        process.emit('close', 255)
      })
    })
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({
      probe: offlineProbe,
      probeHealth: async () => false,
      runRemote,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 100,
    })
    const result = await connector.quickConnect(testConfig())
    expect(result.message).toContain('SSH 免密登录失败')
  })

  it('reuses a live tunnel when the remote service recovers later', async () => {
    const spawn = fakeSpawner()
    let tunnelUp = false
    let recover = false
    const probe = vi.fn(async () => (recover ? onlineProbe() : offlineProbe()))
    const { runRemote } = remoteStub((command) => {
      if (recover && !command.includes('start.sh')) {
        return { code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }
      }
      if (command.includes('systemctl is-active')) return { code: 0, stdout: INACTIVE, stderr: '' }
      return { code: 0, stdout: '', stderr: '' }
    })
    const connector = createQwenTunnelConnector({
      probe,
      probeHealth: async () => tunnelUp && recover,
      runRemote,
      spawnProcess: (command, args) => {
        const process = spawn.spawnProcess(command, args)
        setTimeout(() => {
          tunnelUp = true
        }, 5)
        return process
      },
      pollIntervalMs: 5,
      waitTimeoutMs: 30,
      startWaitMs: 30,
    })
    const config = testConfig()
    const first = await connector.quickConnect(config)
    expect(first).toMatchObject({ ok: false, status: 'starting', started: true })
    expect(spawn.calls).toHaveLength(1)

    recover = true
    const second = await connector.quickConnect(config)
    expect(second).toMatchObject({ ok: true, status: 'online', started: false })
    expect(spawn.calls).toHaveLength(1)
  })

  it('deduplicates concurrent quick-connect requests into one tunnel', async () => {
    const spawn = fakeSpawner()
    let tunnelUp = false
    const probe = vi.fn(async (_target: QwenTarget) => (tunnelUp ? onlineProbe() : offlineProbe()))
    const { runRemote } = remoteStub(() => ({ code: 0, stdout: ACTIVE_HEALTHY, stderr: '' }))
    const connector = createQwenTunnelConnector({
      probe,
      probeHealth: async () => tunnelUp,
      runRemote,
      spawnProcess: (command, args) => {
        const process = spawn.spawnProcess(command, args)
        setTimeout(() => {
          tunnelUp = true
        }, 10)
        return process
      },
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
    })
    const config = testConfig()
    const [first, second] = await Promise.all([connector.quickConnect(config), connector.quickConnect(config)])
    expect(first).toEqual(second)
    expect(first).toMatchObject({ ok: true, status: 'online', started: true })
    expect(runRemote).toHaveBeenCalledTimes(1)
    expect(spawn.calls).toHaveLength(1)
  })
})
