$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

Write-Host '=========================================='
Write-Host '  星耀童行 3D 场景辅助训练系统 - 停止'
Write-Host '=========================================='
Write-Host ''

$npmInfo = Get-Command npm.cmd -ErrorAction SilentlyContinue
$npm = if ($npmInfo) { $npmInfo.Source } else { 'C:\Program Files\nodejs\npm.cmd' }

Write-Host '[1/2] 停止前端与后端进程...'
foreach ($port in 5173, 4000) {
  $connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($connections) {
    $connections.OwningProcess | Sort-Object -Unique | ForEach-Object {
      Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
    }
  }
}
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
  Where-Object {
    $_.CommandLine -and
    $_.CommandLine -like '*xingyao-training-platform-fullstack-main*' -and
    ($_.CommandLine -match 'vite|tsx|npm-cli\.js')
  } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host ''

Write-Host '[2/2] 停止本地数据库...'
if (Test-Path $npm) {
  Push-Location (Join-Path $root 'server')
  try {
    & $npm run db:stop
  } finally {
    Pop-Location
  }
} else {
  Write-Host '[提示] 未找到 npm，跳过数据库停止。'
}
Write-Host ''

Write-Host '已全部停止。'
