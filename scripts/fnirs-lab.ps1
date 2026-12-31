#requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateSet('start','setup','verify','stop')][string]$Action = 'start',
    [string]$Toolkit = (Join-Path $PSScriptRoot '..\..\fNIRS-Toolkit')
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = (Resolve-Path "$PSScriptRoot\..").Path
$lab = (New-Item -ItemType Directory -Force -Path "$repo\.tools\fnirs-lab").FullName
$server = Join-Path $repo server
$bridge = Join-Path $repo 'integrations\fnirs\bridge.py'
$env:FNIRS_ROOT = "$lab\private"
$env:FNIRS_PYTHON = "$lab\venv\Scripts\python.exe"
$env:FNIRS_LAB = 'true'
$env:FNIRS_ISOLATED_DB = 'true'
$env:LOCAL_DB_PORT = '56683'
$env:DOTENV_CONFIG_PATH = "$lab\isolated.env"
$env:MODEL_SETTINGS_DIR = "$lab\models"
$env:UPLOAD_DIR = "$lab\uploads"
$env:COOKIE_SECURE = 'false'
$env:SESSION_COOKIE_NAME = 'xingyao_fnirs_lab'
$env:HOST = '127.0.0.1'
$env:PORT = '4368'
$env:PUBLIC_BASE_URL = 'http://127.0.0.1:4368'
$env:CORS_ORIGINS = $env:PUBLIC_BASE_URL
$env:WEB_DIST_DIR = "$lab\web"
$env:VITE_API_MODE = 'live'
$env:VITE_API_BASE_URL = '/api/v1'
$env:VITE_FNIRS_ENABLED = 'true'
$env:ENABLE_TASK_RUNNER = 'false'
$env:DOCS_ENABLED = 'false'
$env:LLM_API_KEY = ''
$env:SCENE_REFERENCE_UPLOAD_URL = ''
$env:SCENE_REFERENCE_UPLOAD_MODE = 'url'
foreach ($name in 'SCRIPT','PROFILE','SCENE','HANDWRITING','SPEECH','MOTION','INTERACTION') {
    Set-Item -Path "Env:$($name)_PROVIDER" -Value 'mock'
}
$secret = "$lab\database.local"
if (!(Test-Path -LiteralPath $secret)) {
    if (Test-Path -LiteralPath "$server\.tools\fnirs-db\data\PG_VERSION") { throw '已有集群缺少本机配置，停止初始化' }
    [guid]::NewGuid().ToString('N') | Set-Content -LiteralPath $secret
}
$key = (Get-Content -LiteralPath $secret -Raw).Trim()
if ($key -notmatch '^[a-zA-Z0-9_]+$') { throw '独立数据库配置无效' }
$env:DATABASE_URL = "postgresql://postgres:$key@127.0.0.1:56683/fnirs_web"
Push-Location $server
try {
    if ($Action -eq 'stop') {
        node scripts/local-db.mjs stop
        return
    }
    if ($Action -eq 'setup' -or !(Test-Path -LiteralPath "$lab\toolkit\java\Toolkit.java") -or
        !(Test-Path -LiteralPath "$env:FNIRS_ROOT\template.json")) {
        $source = (Resolve-Path -LiteralPath $Toolkit).Path
        if (!(Test-Path -LiteralPath "$lab\toolkit")) {
            Copy-Item -LiteralPath $source -Destination "$lab\toolkit" -Recurse
        }
        if (!(Test-Path -LiteralPath $env:FNIRS_PYTHON)) { python -m venv "$lab\venv" }
        & $env:FNIRS_PYTHON -m pip install -r "$lab\toolkit\requirements.txt" --disable-pip-version-check
    }
    $env:FNIRS_TOOLKIT = "$lab\toolkit"
    $receiver = "$env:FNIRS_ROOT\classes\fnirs\Receiver.class"
    if ($Action -ne 'start' -or !(Test-Path -LiteralPath $receiver) -or
        (Get-Item "$repo\integrations\fnirs\Receiver.java").LastWriteTimeUtc -gt (Get-Item $receiver).LastWriteTimeUtc) {
        & $env:FNIRS_PYTHON -B $bridge setup
        & $env:FNIRS_PYTHON -B $bridge fixtures
    }
    if ($Action -eq 'verify') {
        $env:DATABASE_URL = $env:DATABASE_URL.Replace('/fnirs_web','/fnirs_test')
        $env:TEST_DATABASE_URL = $env:DATABASE_URL
        $env:FNIRS_E2E = 'true'
        $env:WEB_DIST_DIR = ''
    }
    node scripts/local-db.mjs start
    # Prisma 会重排索引和注释。避免在其他进程使用引擎 DLL 时反复覆盖同一客户端。
    $generated = 'node_modules\.prisma\client\schema.prisma'
    if (!(Test-Path -LiteralPath $generated) -or
        (Get-Item 'prisma/schema.prisma').LastWriteTimeUtc -gt (Get-Item $generated).LastWriteTimeUtc -or
        !(Select-String -LiteralPath $generated -Pattern 'model FnirsSession ' -Quiet)) {
        npm run prisma:generate
    }
    npm run migrate:deploy
    if ($Action -eq 'verify') {
        Push-Location $env:FNIRS_TOOLKIT
        try { & $env:FNIRS_PYTHON -B tests/verify.py } finally { Pop-Location }
        & $env:FNIRS_PYTHON -B "$repo\integrations\fnirs\verify.py"
        npm run typecheck
        npm run test
        node --import tsx scripts/verify-fnirs-recovery.mjs
        Set-Location $repo
        npm run build
        return
    }
    # 独立库首次启动直接准备合成学员。管理员可查看全部，无需另行登记。
    @'
import { PrismaClient } from '@prisma/client'
const url = new URL(process.env.DATABASE_URL)
if (url.host !== '127.0.0.1:56683' || url.pathname !== '/fnirs_web') throw Error('非验收库')
const db = new PrismaClient()
try {
  for (const alias of ['林知夏', '陈子安'])
    await db.fnirsSubject.upsert({ where: { alias }, create: { alias }, update: {} })
} finally { await db.$disconnect() }
'@ | node --input-type=module
    $login = "$lab\access.local"
    if (!(Test-Path -LiteralPath $login)) {
        $env:ADMIN_USERNAME = 'fnirs-' + [guid]::NewGuid().ToString('N').Substring(0,8)
        $env:ADMIN_DISPLAY_NAME = '近红外演练管理员'
        $env:ADMIN_PASSWORD = [guid]::NewGuid().ToString('N').Substring(0,20)
        npm run create-admin
        @("账号 $env:ADMIN_USERNAME","密码 $env:ADMIN_PASSWORD") | Set-Content -LiteralPath $login
        Remove-Item Env:ADMIN_PASSWORD
    }
    Set-Location $repo
    npm run build -- --outDir $env:WEB_DIST_DIR
    if ($Action -eq 'setup') { return }
    Set-Location $server
    Write-Host "近红外演练 http://127.0.0.1:4368/neuro/fnirs"
    Write-Host "独立演练账号保存在 $login"
    node --import tsx src/server.ts
} finally {
    Pop-Location
}
