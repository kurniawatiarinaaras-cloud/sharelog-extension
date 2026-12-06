<#
.SYNOPSIS
  Installer ShareLog v2.0 Extension (Chrome & Microsoft Edge) untuk PC Windows baru.
#>
param(
  [string]$RepoOwner = "kurniawatiarinaaras-cloud",
  [string]$RepoName  = "sharelog-extension",
  [string]$Branch    = "main",
  [string]$Token     = $env:GITHUB_TOKEN
)

$ErrorActionPreference = "Stop"

$InstallDir = Join-Path $env:LOCALAPPDATA "ShareLogExtension"
$RequiredFiles = @(
  "manifest.json",
  "firebase-config.js",
  "background.js",
  "popup.html",
  "popup.js",
  "content-script.js",
  "scott48.png",
  "scott128.png"
)
$RequiredDirs = @("lib", "_locales")

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "    ShareLog v2.0 - Extension Installer   " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

$HasLocalFolder = [bool]$PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "manifest.json"))

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null

function Copy-ExtensionPayload {
  param([string]$SourceRoot, [string]$DestRoot)

  foreach ($f in $RequiredFiles) {
    $src = Join-Path $SourceRoot $f
    if (-not (Test-Path $src)) {
      throw "File wajib tidak ditemukan: $src"
    }
    Copy-Item -Path $src -Destination (Join-Path $DestRoot $f) -Force
  }

  foreach ($d in $RequiredDirs) {
    $srcDir = Join-Path $SourceRoot $d
    if (-not (Test-Path $srcDir)) {
      throw "Folder wajib tidak ditemukan: $srcDir"
    }
    $destSub = Join-Path $DestRoot $d
    if (Test-Path $destSub) {
      Remove-Item -Path $destSub -Recurse -Force
    }
    Copy-Item -Path $srcDir -Destination $DestRoot -Recurse -Force
  }
}

if ($HasLocalFolder) {
  Write-Host "[1/2] Menyalin file ShareLog dari folder lokal..." -ForegroundColor Yellow
  Copy-ExtensionPayload -SourceRoot $PSScriptRoot -DestRoot $InstallDir
} else {
  Write-Host "[1/2] Mengunduh ShareLog dari GitHub ($RepoOwner/$RepoName)..." -ForegroundColor Yellow
  $TempDir = Join-Path $env:TEMP ("sharelog_dl_" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
  $ZipPath = "$TempDir.zip"
  New-Item -ItemType Directory -Path $TempDir -Force | Out-Null

  try {
    if ($Token) {
      $ApiUrl = "https://api.github.com/repos/$RepoOwner/$RepoName/zipball/$Branch"
      $Headers = @{
        "User-Agent"    = "ShareLog-Installer"
        "Accept"        = "application/vnd.github+json"
        "Authorization" = "Bearer $Token"
      }
      Invoke-WebRequest -Uri $ApiUrl -Headers $Headers -OutFile $ZipPath -UseBasicParsing
    } else {
      $ArchiveUrl = "https://github.com/$RepoOwner/$RepoName/archive/refs/heads/$Branch.zip"
      Invoke-WebRequest -Uri $ArchiveUrl -Headers @{ "User-Agent" = "ShareLog-Installer" } -OutFile $ZipPath -UseBasicParsing
    }

    Expand-Archive -Path $ZipPath -DestinationPath $TempDir -Force
    $ExtractedRoot = Get-ChildItem -Path $TempDir -Directory | Select-Object -First 1
    if (-not $ExtractedRoot) { throw "Hasil ekstrak ZIP kosong." }

    Copy-ExtensionPayload -SourceRoot $ExtractedRoot.FullName -DestRoot $InstallDir
  } finally {
    Remove-Item -Path $ZipPath -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Write-Host "[2/2] Menyalin lokasi folder ke Clipboard:" -ForegroundColor Green
Write-Host "      $InstallDir" -ForegroundColor White
try {
  Set-Clipboard -Value $InstallDir
} catch {}

Write-Host ""
Write-Host "Selesai! Semua file ShareLog siap di: $InstallDir" -ForegroundColor Cyan
Write-Host "Langkah di Chrome/Edge:" -ForegroundColor White
Write-Host "  1. Aktifkan 'Developer mode'" -ForegroundColor Gray
Write-Host "  2. Klik 'Load unpacked' -> tekan Ctrl+V -> Enter" -ForegroundColor Gray
Write-Host ""

$ChromeCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$ChromeExe = $ChromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($ChromeExe) {
  Start-Process $ChromeExe "chrome://extensions/"
}
