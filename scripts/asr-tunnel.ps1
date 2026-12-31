# Local SenseVoice ASR tunnel: forwards the GPU server's 127.0.0.1:8001 to local 127.0.0.1:8001.
# Reconnects automatically; started at logon via HKCU Run, or run manually.
#Requires -Version 7.0
$ErrorActionPreference = 'Stop'

$sshExe = Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe'
# 只复用后端的 SSH 设置，进程环境变量优先。
$settings = @{}
$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) 'server\.env'
if (Test-Path -LiteralPath $envFile) {
  foreach ($line in Get-Content -LiteralPath $envFile -Encoding UTF8) {
    if ($line -match '^\s*(SCENE_TUNNEL_[A-Z_]+)\s*=\s*(.*)$') {
      $settings[$Matches[1]] = $Matches[2].Trim().Trim('"', "'")
    }
  }
}

function Get-TunnelSetting([string]$Name, [string]$Fallback = '') {
  $value = [Environment]::GetEnvironmentVariable($Name)
  if (-not $value) { $value = $settings[$Name] }
  if (-not $value) { return $Fallback }
  if ($value.StartsWith('~/')) { return Join-Path $env:USERPROFILE $value.Substring(2) }
  return $value
}

$sshHost = Get-TunnelSetting 'SCENE_TUNNEL_HOST'
if (-not $sshHost) { throw 'Set SCENE_TUNNEL_HOST in server/.env before starting the ASR tunnel.' }
$sshPort = [int](Get-TunnelSetting 'SCENE_TUNNEL_PORT' '22')
$sshUser = Get-TunnelSetting 'SCENE_TUNNEL_USER' 'linux'
$identityFile = Get-TunnelSetting 'SCENE_TUNNEL_IDENTITY_FILE' (Join-Path $env:USERPROFILE '.ssh\xingyao-scene')
$knownHostsFile = Get-TunnelSetting 'SCENE_TUNNEL_KNOWN_HOSTS_FILE' (Join-Path $env:USERPROFILE '.ssh\known_hosts_xingyao_scene')
$remotePort = 8001
$localPort = 8001

$logDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'logs'
if (-not (Test-Path -LiteralPath $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}
$logFile = Join-Path $logDir 'asr-tunnel.log'

function Write-TunnelLog([string]$Message) {
  try {
    if ((Test-Path -LiteralPath $logFile) -and ((Get-Item -LiteralPath $logFile).Length -gt 2MB)) {
      Move-Item -LiteralPath $logFile -Destination "$logFile.old" -Force
    }
  } catch {
    # Log rotation failure does not affect the tunnel.
  }
  Add-Content -LiteralPath $logFile -Encoding UTF8 -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message)
}

$arguments = @(
  '-N', '-T',
  '-p', "$sshPort",
  '-i', $identityFile,
  '-o', 'BatchMode=yes',
  '-o', 'StrictHostKeyChecking=yes',
  '-o', "UserKnownHostsFile=$knownHostsFile",
  '-o', 'ExitOnForwardFailure=yes',
  '-o', 'ServerAliveInterval=30',
  '-o', 'ServerAliveCountMax=3',
  '-o', 'ConnectTimeout=15',
  '-L', "127.0.0.1:${localPort}:127.0.0.1:${remotePort}",
  "$sshUser@$sshHost"
)

while ($true) {
  Write-TunnelLog "connecting: localhost:${localPort} -> ${sshHost}:${remotePort}"
  try {
    & $sshExe @arguments 2>&1 | ForEach-Object {
      Write-TunnelLog ("ssh: " + $_)
    }
    Write-TunnelLog "ssh exited, code=$LASTEXITCODE"
  } catch {
    Write-TunnelLog ("ssh error: " + $_.Exception.Message)
  }
  Start-Sleep -Seconds 5
}
