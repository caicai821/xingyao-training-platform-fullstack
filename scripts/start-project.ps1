#Requires -Version 7.0
param([switch]$NoBrowser, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$serverRoot = Join-Path $root 'server'
$env:XINGYAO_PWSH_EXE = [Environment]::ProcessPath
. (Join-Path $PSScriptRoot 'node-runtime.ps1')

function Test-RootDependencies {
  return (Test-Path -LiteralPath (Join-Path $root 'node_modules\vite\bin\vite.js')) -and
    (Test-Path -LiteralPath (Join-Path $root 'node_modules\react\package.json'))
}

function Test-ServerDependencies {
  $tsx = Test-Path -LiteralPath (Join-Path $serverRoot 'node_modules\tsx\dist\cli.mjs')
  $prismaClient = Test-Path -LiteralPath (Join-Path $serverRoot 'node_modules\@prisma\client\package.json')
  $postgres = Get-ChildItem -Path (Join-Path $serverRoot 'node_modules\@embedded-postgres') -Filter postgres.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  return $tsx -and $prismaClient -and [bool]$postgres
}

function Test-PrismaClient {
  $generated = Join-Path $serverRoot 'node_modules\.prisma\client'
  return (Test-Path -LiteralPath (Join-Path $generated 'index.js')) -and
    (Test-Path -LiteralPath (Join-Path $generated 'schema.prisma'))
}

function Ensure-EnvFile([string]$Source, [string]$Target) {
  if (-not (Test-Path -LiteralPath $Target)) {
    Copy-Item -LiteralPath $Source -Destination $Target
    Write-Host "[config] Created $Target"
  }
}

function Invoke-Npm([string]$NpmPath, [string]$WorkingDirectory, [string[]]$Arguments) {
  Push-Location $WorkingDirectory
  try {
    & $NpmPath @Arguments
    if ($LASTEXITCODE -ne 0) { throw "npm $($Arguments -join ' ') failed in $WorkingDirectory (exit $LASTEXITCODE)." }
  } finally {
    Pop-Location
  }
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json'))) {
    throw "Project manifest not found: $root"
  }

  $runtime = Resolve-NodeRuntime -ProjectRoot $root -AllowDownload:(-not $CheckOnly)
  $env:Path = "$(Split-Path -Parent $runtime.NodePath);$env:Path"
  $rootReady = Test-RootDependencies
  $serverReady = Test-ServerDependencies
  $prismaReady = Test-PrismaClient

  Write-Host '=========================================='
  Write-Host '  Xingyao Tongxing - startup preflight'
  Write-Host '=========================================='
  Write-Host "[check] PowerShell: $($PSVersionTable.PSVersion) ($env:XINGYAO_PWSH_EXE)"
  Write-Host "[check] Node.js: $($runtime.Version) ($($runtime.Source))"
  Write-Host "[check] Root dependencies: $(if ($rootReady) { 'ready' } else { 'missing' })"
  Write-Host "[check] Server dependencies: $(if ($serverReady) { 'ready' } else { 'missing' })"
  Write-Host "[check] Prisma Client: $(if ($prismaReady) { 'ready' } else { 'missing' })"
  Write-Host "[check] Root .env: $(if (Test-Path -LiteralPath (Join-Path $root '.env')) { 'present' } else { 'will be created' })"
  Write-Host "[check] Server .env: $(if (Test-Path -LiteralPath (Join-Path $serverRoot '.env')) { 'present' } else { 'will be created' })"

  if ($CheckOnly) {
    if (-not $rootReady -or -not $serverReady -or -not $prismaReady) { exit 1 }
    exit 0
  }

  Ensure-EnvFile (Join-Path $root '.env.example') (Join-Path $root '.env')
  Ensure-EnvFile (Join-Path $serverRoot '.env.example') (Join-Path $serverRoot '.env')

  $databaseUrlLine = Get-Content -LiteralPath (Join-Path $serverRoot '.env') |
    Where-Object { $_ -match '^DATABASE_URL=.+' } |
    Select-Object -First 1
  if (-not $databaseUrlLine) { throw 'DATABASE_URL is missing from server/.env.' }

  if (-not $rootReady) {
    Write-Host '[deps] Installing root dependencies with npm ci...'
    Invoke-Npm $runtime.NpmPath $root @('ci')
    $rootReady = Test-RootDependencies
  }
  if (-not $serverReady) {
    Write-Host '[deps] Installing server dependencies with npm ci...'
    Invoke-Npm $runtime.NpmPath $serverRoot @('ci')
  }
  if (-not (Test-PrismaClient)) {
    Write-Host '[deps] Generating Prisma Client...'
    Invoke-Npm $runtime.NpmPath $serverRoot @('run', 'prisma:generate')
  }

  $rootReady = Test-RootDependencies
  $serverReady = Test-ServerDependencies
  if (-not $rootReady) { throw 'Root dependencies are still incomplete after npm ci.' }
  if (-not $serverReady) { throw 'Server dependencies are still incomplete after npm ci.' }
  if (-not (Test-PrismaClient)) { throw 'Prisma Client is still incomplete after prisma generate.' }

  if ($NoBrowser) { $env:XINGYAO_NO_BROWSER = '1' }
  Write-Host '[start] Launching PostgreSQL, migrations, API and Vite...'
  & $runtime.NodePath (Join-Path $PSScriptRoot 'start-local.mjs')
  exit $LASTEXITCODE
} catch {
  Write-Host "[error] $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '[hint] Check network access, free disk space and the messages above. See the handoff document for troubleshooting.'
  exit 1
}
