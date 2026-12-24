import { existsSync } from 'node:fs'
import path from 'node:path'

/** 本机回环端口转发到 GPU 服务器的 SSH 隧道配置（密钥免密 + 固定主机密钥）。 */
export interface SshTunnelConfig {
  host: string
  port: number
  user: string
  /** 远端目标端口 */
  remotePort: number
  /** 已展开 ~ 的本机私钥路径 */
  identityFile: string
  /** 已展开 ~ 的本机 known_hosts 路径（固定服务器主机密钥） */
  knownHostsFile: string
}

export interface TunnelProcess {
  stderr: {
    on(event: 'data', listener: (chunk: Buffer | string) => void): unknown
    destroy?(): void
  } | null
  on(event: 'close', listener: (code: number | null) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  kill(): unknown
  unref(): void
}

export type SpawnTunnelProcess = (command: string, args: string[]) => TunnelProcess

export function defaultSshCommand(): string {
  if (process.platform === 'win32') {
    const candidate = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
    if (existsSync(candidate)) return candidate
  }
  return 'ssh'
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
}

function sshOptionArgs(tunnel: SshTunnelConfig): string[] {
  const knownHosts = tunnel.knownHostsFile.replace(/\\/g, '/')
  const identity = tunnel.identityFile.replace(/\\/g, '/')
  return [
    '-F', 'none',
    '-T',
    '-p', String(tunnel.port),
    '-i', identity,
    '-o', `UserKnownHostsFile="${knownHosts}"`,
    '-o', 'StrictHostKeyChecking=yes',
    '-o', 'BatchMode=yes',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'ConnectTimeout=12',
  ]
}

/** 端口转发隧道参数：本机 localPort → 远端 tunnel.remotePort。 */
export function sshTunnelArgs(tunnel: SshTunnelConfig, localPort: number): string[] {
  return [
    ...sshOptionArgs(tunnel),
    '-N',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ServerAliveInterval=20',
    '-o', 'ServerAliveCountMax=3',
    '-L', `127.0.0.1:${localPort}:127.0.0.1:${tunnel.remotePort}`,
    `${tunnel.user}@${tunnel.host}`,
  ]
}

/** 通过同一免密身份在 GPU 服务器上执行一条远端命令。 */
export function sshExecArgs(tunnel: SshTunnelConfig, remoteCommand: string): string[] {
  return [
    ...sshOptionArgs(tunnel),
    `${tunnel.user}@${tunnel.host}`,
    remoteCommand,
  ]
}
