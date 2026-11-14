param(
  [Parameter(Mandatory = $true)][string]$CaptureDir,
  [Parameter(Mandatory = $true)][string]$SceneId,
  [string]$SplatFile = 'scene.spz'
)

$ErrorActionPreference = 'Stop'

if ($SceneId -notmatch '^[a-z0-9][a-z0-9-]{1,40}$') {
  throw "SceneId must be lowercase letters, digits and dashes (2-41 chars)."
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$source = Resolve-Path $CaptureDir
$outDir = Join-Path $root "public\scenes\$SceneId"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Write-Host "[3dgs] source: $source"
Write-Host "[3dgs] output: $outDir"

$copied = 0
$candidates = @($SplatFile, 'scene.spz', 'scene.sog', 'proxy.glb', 'actor.webm')
foreach ($name in $candidates) {
  $file = Join-Path $source $name
  if (Test-Path $file) {
    Copy-Item $file (Join-Path $outDir $name) -Force
    Write-Host "[3dgs] copied $name"
    $copied += 1
  }
}

if ($copied -eq 0) {
  Write-Host ""
  Write-Host "[3dgs] No scene.spz / scene.sog / proxy.glb / actor.webm found in $source."
  Write-Host "This script does not run 3DGS training automatically. Use one of:"
  Write-Host "  - Luma AI / Polycam: upload photos, export .spz or .sog"
  Write-Host "  - Local open-source pipeline: COLMAP + 3D Gaussian Splatting / gsplat"
  Write-Host ""
  Write-Host "Then put the exported files in:"
  Write-Host "  $outDir"
  Write-Host "and register the scene package in the '实景重建' page."
  exit 1
}

$checklist = @(
  "Scene: $SceneId",
  "Splat: $SplatFile",
  "Check floaters / holes against real photos.",
  "Keep camera anchors inside well-reconstructed areas.",
  "Register the package in /scenes/capture, then link a confirmed script."
)
$checklist | Set-Content (Join-Path $outDir 'README.txt') -Encoding UTF8

Write-Host "[3dgs] done. Register the package in /scenes/capture."
