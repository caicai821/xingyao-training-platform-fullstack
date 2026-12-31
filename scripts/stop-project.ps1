#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$env:XINGYAO_PWSH_EXE = [Environment]::ProcessPath
. (Join-Path $PSScriptRoot 'node-runtime.ps1')

try {
  $runtime = Resolve-NodeRuntime -ProjectRoot $root -AllowUnsafeVersion
  $env:Path = "$(Split-Path -Parent $runtime.NodePath);$env:Path"
  & $runtime.NodePath (Join-Path $PSScriptRoot 'stop-local.mjs')
  exit $LASTEXITCODE
} catch {
  Write-Host "[error] $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '[hint] Keep the startup window open and press Ctrl+C, or restore the project-local Node.js runtime under .tools\node.'
  exit 1
}
