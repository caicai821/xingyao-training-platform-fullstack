param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

Write-Host '=========================================='
Write-Host '  星耀童行 3D 场景辅助训练系统 - 启动'
Write-Host '=========================================='
Write-Host ''

if (-not (Test-Path (Join-Path $root 'package.json'))) {
  Write-Host "[错误] 未找到项目目录：$root"
  exit 1
}

$npmInfo = Get-Command npm.cmd -ErrorAction SilentlyContinue
$npm = if ($npmInfo) { $npmInfo.Source } else { 'C:\Program Files\nodejs\npm.cmd' }
if (-not (Test-Path $npm)) {
  Write-Host '[错误] 未找到 npm，请确认 Node.js 已安装并加入 PATH。'
  exit 1
}

Set-Location $root
if (-not (Test-Path 'logs')) { New-Item -ItemType Directory -Path 'logs' | Out-Null }

function Test-Port([int]$port) {
  return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

Write-Host '[1/3] 启动本地数据库（端口 55432）...'
Push-Location (Join-Path $root 'server')
try {
  & $npm run db:start
} finally {
  Pop-Location
}
Write-Host ''

Write-Host '[2/3] 启动后端 API（端口 4000）...'
if (-not (Test-Port 4000)) {
  $runner = Join-Path $root 'logs\run-backend.cmd'
  $content = "@echo off`r`ncd /d `"$root\server`"`r`n`"$npm`" run dev > `"$root\logs\backend.log`" 2>&1`r`n"
  Set-Content -LiteralPath $runner -Value $content -Encoding Ascii
  Start-Process -FilePath $runner -WindowStyle Hidden
} else {
  Write-Host '[后端] 已在运行，跳过启动'
}
Write-Host ''

Write-Host '[3/3] 启动前端（端口 5173）...'
if (-not (Test-Port 5173)) {
  $runner = Join-Path $root 'logs\run-frontend.cmd'
  $content = "@echo off`r`ncd /d `"$root`"`r`n`"$npm`" run dev > `"$root\logs\frontend.log`" 2>&1`r`n"
  Set-Content -LiteralPath $runner -Value $content -Encoding Ascii
  Start-Process -FilePath $runner -WindowStyle Hidden
} else {
  Write-Host '[前端] 已在运行，跳过启动'
}
Write-Host ''

Write-Host '等待服务就绪...'
$backendOk = $false
$frontendOk = $false
for ($i = 0; $i -lt 30; $i++) {
  if (-not $backendOk) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:4000/api/v1/health' -TimeoutSec 3
      if ($response.StatusCode -eq 200) { $backendOk = $true }
    } catch { }
  }
  if (-not $frontendOk) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:5173/' -TimeoutSec 3
      if ($response.StatusCode -eq 200) { $frontendOk = $true }
    } catch { }
  }
  if ($backendOk -and $frontendOk) { break }
  Start-Sleep -Seconds 2
}

if ($backendOk) { Write-Host '[后端] 健康检查通过' } else { Write-Host '[后端] 尚未就绪，请查看 logs\backend.log' }
if ($frontendOk) { Write-Host '[前端] 页面可访问' } else { Write-Host '[前端] 尚未就绪，请查看 logs\frontend.log' }

Write-Host ''
Write-Host '打开浏览器：http://localhost:5173'
if (-not $NoBrowser) { Start-Process 'http://localhost:5173' }
Write-Host ''
Write-Host '登录账号：admin / admin'
Write-Host '关闭本窗口不会停止服务；需要停止请运行「停止项目」脚本。'
