import { EventEmitter } from 'node:events'
import { homedir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config/env.js'
import {
  createSceneTunnelConnector,
  sceneTunnelArgs,
  type SpawnTunnelProcess,
  type TunnelProcess,
} from '../src/services/sceneTunnel.js'

function testConfig(overrides: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused/test',
    SCENE_TUNNEL_HOST: 'gpu.example.test',
    SCENE_TUNNEL_PORT: '2222',
    SCENE_TUNNEL_USER: 'linux',
    SCENE_TUNNEL_IDENTITY_FILE: '~/.ssh/xingyao-scene',
    SCENE_TUNNEL_KNOWN_HOSTS_FILE: '~/.ssh/known_hosts_xingyao_scene',
    SCENE_PROVIDER: 'real',
    SCENE_PROVIDER_URL: 'http://127.0.0.1:8100/api/v1',
    SCENE_PROVIDER_TOKEN: 'scene-token',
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

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('scene tunnel quick connect', () => {
  it('builds key-based SSH args forwarding loopback URL port to the adapter port', () => {
    const config = testConfig()
    expect(config.sceneTunnel.identityFile).toBe(
      path.join(homedir(), '.ssh', 'xingyao-scene'),
    )
    expect(config.sceneTunnel.knownHostsFile).toBe(
      path.join(homedir(), '.ssh', 'known_hosts_xingyao_scene'),
    )
    const args = sceneTunnelArgs(
      { ...config.sceneTunnel, identityFile: 'C:\\Users\\me\\.ssh\\key', knownHostsFile: 'C:\\Users\\me\\.ssh\\kh' },
      8100,
    )
    expect(args).toContain('-F')
    expect(args[args.indexOf('-p') + 1]).toBe('2222')
    expect(args[args.indexOf('-i') + 1]).toBe('C:/Users/me/.ssh/key')
    expect(args).toContain('UserKnownHostsFile="C:/Users/me/.ssh/kh"')
    expect(args[args.indexOf('-L') + 1]).toBe('127.0.0.1:8100:127.0.0.1:8100')
    expect(args.at(-1)).toBe('linux@gpu.example.test')
  })

  it('reports mock and unconfigured without touching SSH', async () => {
    const spawn = fakeSpawner()
    const probe = vi.fn(async () => ({ status: 'online' as const }))
    const connector = createSceneTunnelConnector({ probe, spawnProcess: spawn.spawnProcess })

    expect(await connector.quickConnect(testConfig({ SCENE_PROVIDER: 'mock' }))).toMatchObject({
      ok: false,
      status: 'mock',
      started: false,
    })
    expect(await connector.quickConnect(testConfig({ SCENE_PROVIDER_URL: '', SCENE_PROVIDER_TOKEN: '' }))).toMatchObject({
      ok: false,
      status: 'unconfigured',
      started: false,
    })
    expect(probe).not.toHaveBeenCalled()
    expect(spawn.calls).toHaveLength(0)
  })

  it('returns online immediately when the service is already reachable', async () => {
    const spawn = fakeSpawner()
    const probe = vi.fn(async () => ({ status: 'online' as const }))
    const connector = createSceneTunnelConnector({ probe, spawnProcess: spawn.spawnProcess })

    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: true, status: 'online', started: false })
    expect(result.message).toContain('连接成功')
    expect(spawn.calls).toHaveLength(0)
  })

  it('没有配置主机且本机服务离线时不启动 SSH', async () => {
    const spawn = fakeSpawner()
    const connector = createSceneTunnelConnector({
      probe: async () => ({ status: 'offline' }),
      spawnProcess: spawn.spawnProcess,
    })
    const result = await connector.quickConnect(testConfig({ SCENE_TUNNEL_HOST: '' }))
    expect(result.status).toBe('unconfigured')
    expect(spawn.calls).toHaveLength(0)
  })

  it('does not start a local tunnel for non-loopback addresses', async () => {
    const spawn = fakeSpawner()
    const probe = vi.fn(async () => ({ status: 'offline' as const }))
    const connector = createSceneTunnelConnector({ probe, spawnProcess: spawn.spawnProcess })

    const result = await connector.quickConnect(
      testConfig({ SCENE_PROVIDER_URL: 'https://gpu.example.com/api/v1' }),
    )
    expect(result).toMatchObject({ ok: false, status: 'offline', started: false })
    expect(spawn.calls).toHaveLength(0)
  })

  it('starts the SSH tunnel when offline and reports online once the probe passes', async () => {
    const spawn = fakeSpawner()
    const responses = ['offline', 'offline', 'online'] as const
    let index = 0
    const probe = vi.fn(async () => ({ status: responses[Math.min(index++, responses.length - 1)] }))
    const connector = createSceneTunnelConnector({
      probe,
      spawnProcess: spawn.spawnProcess,
      sshCommand: '/fake/ssh',
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
    })

    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: true, status: 'online', started: true })
    expect(spawn.calls).toHaveLength(1)
    expect(spawn.calls[0].command).toBe('/fake/ssh')
    expect(spawn.calls[0].args.at(-1)).toBe('linux@gpu.example.test')
    expect(spawn.processes[0].killed).toBe(false)
    expect(spawn.processes[0].unrefed).toBe(true)
  })

  it('keeps the tunnel when the service is reachable but rejects the token', async () => {
    const spawn = fakeSpawner()
    let tunnelUp = false
    const probe = vi.fn(async () => ({ status: tunnelUp ? ('unauthorized' as const) : ('offline' as const) }))
    const connector = createSceneTunnelConnector({
      probe,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 200,
    })
    setTimeout(() => {
      tunnelUp = true
    }, 20)

    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'unauthorized', started: true })
    expect(result.message).toContain('访问令牌校验失败')
    expect(spawn.processes[0].killed).toBe(false)
    expect(spawn.processes[0].unrefed).toBe(true)
  })

  it('maps SSH bind failures to a port-occupied message', async () => {
    const spawn = fakeSpawner((process) => {
      queueMicrotask(() => {
        process.stderr.write('bind [127.0.0.1]:8100: Address already in use\r\n')
        process.emit('close', 255)
      })
    })
    const probe = vi.fn(async () => ({ status: 'offline' as const }))
    const connector = createSceneTunnelConnector({
      probe,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
    })

    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'offline', started: false })
    expect(result.message).toContain('8100 端口已占用')
  })

  it('maps SSH authentication failures to a key-configuration hint', async () => {
    const spawn = fakeSpawner((process) => {
      queueMicrotask(() => {
        process.stderr.write('linux@gpu.example.test: Permission denied (publickey).\r\n')
        process.emit('close', 255)
      })
    })
    const connector = createSceneTunnelConnector({
      probe: vi.fn(async () => ({ status: 'offline' as const })),
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
    })

    const result = await connector.quickConnect(testConfig())
    expect(result.message).toContain('SSH 免密登录失败')
  })

  it('kills the tunnel and explains when SSH connects but the adapter never answers', async () => {
    const spawn = fakeSpawner()
    const connector = createSceneTunnelConnector({
      probe: vi.fn(async () => ({ status: 'offline' as const })),
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 40,
    })

    const result = await connector.quickConnect(testConfig())
    expect(result).toMatchObject({ ok: false, status: 'offline', started: false })
    expect(result.message).toContain('适配器')
    expect(spawn.processes[0].killed).toBe(true)
    expect(spawn.processes[0].unrefed).toBe(false)
  })

  it('deduplicates concurrent quick-connect requests into one tunnel', async () => {
    const spawn = fakeSpawner()
    let probes = 0
    const probe = vi.fn(async () => {
      probes += 1
      return { status: probes <= 2 ? ('offline' as const) : ('online' as const) }
    })
    const connector = createSceneTunnelConnector({
      probe,
      spawnProcess: spawn.spawnProcess,
      pollIntervalMs: 5,
      waitTimeoutMs: 500,
    })
    const config = testConfig()
    const [first, second] = await Promise.all([connector.quickConnect(config), connector.quickConnect(config)])
    await flush()
    expect(first).toEqual(second)
    expect(first).toMatchObject({ ok: true, status: 'online', started: true })
    expect(spawn.calls).toHaveLength(1)
  })
})
