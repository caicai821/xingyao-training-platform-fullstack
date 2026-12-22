function Get-NodeVersionInfo([string]$NodePath) {
  try {
    $versionText = (& $NodePath --version 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { return $null }
    $match = [regex]::Match($versionText, 'v?(\d+)\.(\d+)\.(\d+)')
    if (-not $match.Success) { return $null }
    return [pscustomobject]@{
      Major = [int]$match.Groups[1].Value
      Minor = [int]$match.Groups[2].Value
      Patch = [int]$match.Groups[3].Value
      Text = $versionText
    }
  } catch {
    return $null
  }
}

function Download-File([string]$Uri, [string]$OutFile, [int]$TimeoutSec = 300) {
  $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
  if ($curl) {
    & $curl.Source --fail --silent --show-error --location --retry 2 --connect-timeout 15 --max-time $TimeoutSec --output $OutFile $Uri
    if ($LASTEXITCODE -ne 0) { throw "Download failed: $Uri" }
    return
  }
  Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $OutFile -TimeoutSec $TimeoutSec
}

function Install-PortableNode([string]$ProjectRoot) {
  $toolsDir = Join-Path $ProjectRoot '.tools'
  $nodeDir = Join-Path $toolsDir 'node'
  if (Test-Path -LiteralPath $nodeDir) {
    throw "A local Node.js directory already exists but is not usable: $nodeDir. Rename or remove it, then run the startup script again."
  }

  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
  $downloadDir = Join-Path $toolsDir 'downloads'
  $extractDir = Join-Path $env:TEMP ("xy-node-" + [guid]::NewGuid().ToString('N'))
  $completed = $false
  New-Item -ItemType Directory -Path $downloadDir -Force | Out-Null
  New-Item -ItemType Directory -Path $extractDir -Force | Out-Null

  $previousProgress = $ProgressPreference
  $ProgressPreference = 'SilentlyContinue'
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $indexBases = @(
      'https://nodejs.org/dist',
      'https://npmmirror.com/mirrors/node',
      'https://registry.npmmirror.com/-/binary/node'
    )
    $release = $null
    $indexBase = $null
    foreach ($baseUrl in $indexBases) {
      $indexPath = Join-Path $downloadDir ([guid]::NewGuid().ToString('N') + '.json')
      try {
        Write-Host "[deps] Reading Node.js LTS releases from $baseUrl..."
        Download-File -Uri "$baseUrl/index.json" -OutFile $indexPath -TimeoutSec 60
        $releases = Get-Content -LiteralPath $indexPath -Raw | ConvertFrom-Json
        $candidate = $releases | Where-Object { $_.lts } | Select-Object -First 1
        if ($candidate) {
          $release = $candidate
          $indexBase = $baseUrl
          break
        }
      } catch {
        Write-Host "[deps] Release source unavailable: $baseUrl"
      } finally {
        Remove-Item -LiteralPath $indexPath -Force -ErrorAction SilentlyContinue
      }
    }
    if (-not $release) { throw 'Unable to resolve a Node.js LTS release from nodejs.org or the npm mirror.' }

    $archiveName = "node-$($release.version)-win-$arch.zip"
    $archivePath = Join-Path $downloadDir $archiveName
    $checksumPath = Join-Path $downloadDir 'SHASUMS256.txt'
    $baseUrls = @($indexBase, 'https://nodejs.org/dist', 'https://npmmirror.com/mirrors/node') | Select-Object -Unique
    $downloadSucceeded = $false
    foreach ($baseUrl in $baseUrls) {
      try {
        Write-Host "[deps] Downloading Node.js $($release.version) ($arch) from $baseUrl..."
        $versionBase = "$baseUrl/$($release.version)"
        Download-File -Uri "$versionBase/$archiveName" -OutFile $archivePath -TimeoutSec 600
        Download-File -Uri "$versionBase/SHASUMS256.txt" -OutFile $checksumPath -TimeoutSec 60
        $checksumLine = Get-Content -LiteralPath $checksumPath |
          Where-Object { $_ -match [regex]::Escape($archiveName) } |
          Select-Object -First 1
        if (-not $checksumLine) { throw "Checksum entry not found for $archiveName." }
        $expectedHash = ($checksumLine -split '\s+')[0].ToLowerInvariant()
        $actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actualHash -ne $expectedHash) { throw "Node.js download checksum mismatch: $archiveName" }
        $downloadSucceeded = $true
        break
      } catch {
        Write-Host "[deps] Download source failed: $baseUrl ($($_.Exception.Message))"
        Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $checksumPath -Force -ErrorAction SilentlyContinue
      }
    }
    if (-not $downloadSucceeded) { throw "Unable to download Node.js $($release.version) from any configured source." }

    Expand-Archive -LiteralPath $archivePath -DestinationPath $extractDir -Force
    $extractedNode = Join-Path $extractDir "node-$($release.version)-win-$arch"
    if (-not (Test-Path -LiteralPath (Join-Path $extractedNode 'node.exe'))) {
      throw "The downloaded Node.js archive is incomplete: $archiveName"
    }
    Move-Item -LiteralPath $extractedNode -Destination $nodeDir
    $completed = $true
    Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $checksumPath -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $extractDir -Recurse -Force -ErrorAction SilentlyContinue
  } finally {
    $ProgressPreference = $previousProgress
    if (-not $completed) { Remove-Item -LiteralPath $extractDir -Recurse -Force -ErrorAction SilentlyContinue }
  }

  return [pscustomobject]@{
    NodePath = Join-Path $nodeDir 'node.exe'
    NpmPath = Join-Path $nodeDir 'npm.cmd'
    Version = (Get-NodeVersionInfo (Join-Path $nodeDir 'node.exe')).Text
    Source = 'project'
  }
}

function Resolve-NodeRuntime {
  param(
    [Parameter(Mandatory = $true)][string]$ProjectRoot,
    [switch]$AllowDownload
  )

  $candidates = @()
  $localNode = Join-Path $ProjectRoot '.tools\node\node.exe'
  if (Test-Path -LiteralPath $localNode) { $candidates += $localNode }
  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($nodeCommand) { $candidates += $nodeCommand.Source }

  foreach ($candidate in ($candidates | Select-Object -Unique)) {
    $version = Get-NodeVersionInfo $candidate
    if (-not $version) { continue }
    $isSupported = $version.Major -gt 20 -or ($version.Major -eq 20 -and $version.Minor -ge 19)
    if (-not $isSupported) { continue }

    $npmPath = Join-Path (Split-Path -Parent $candidate) 'npm.cmd'
    if (-not (Test-Path -LiteralPath $npmPath)) {
      $npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
      if ($npmCommand) { $npmPath = $npmCommand.Source }
    }
    if (-not (Test-Path -LiteralPath $npmPath)) { continue }

    $source = if ($candidate -eq $localNode) { 'project' } else { 'system' }
    return [pscustomobject]@{
      NodePath = $candidate
      NpmPath = $npmPath
      Version = $version.Text
      Source = $source
    }
  }

  if (-not $AllowDownload) {
    throw 'Node.js >= 20.19 and npm are required. Run without -CheckOnly to download a portable Node.js LTS automatically.'
  }

  Write-Host '[deps] A usable Node.js/npm pair was not found. Preparing a project-local runtime...'
  $runtime = Install-PortableNode $ProjectRoot
  $env:Path = "$(Split-Path -Parent $runtime.NodePath);$env:Path"
  return $runtime
}
