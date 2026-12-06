param(
    [string]$TargetDir = "$env:USERPROFILE\ShareLog",
    [switch]$Shortcut
)

$ErrorActionPreference = 'Stop'

$Repo = 'kurniawatiarinaaras-cloud/sharelog-extension'
$ReleaseTag = 'v2.0.0'
$ZipName = 'sharelog-v2.0.0.zip'

$ExtensionFiles = @(
    'manifest.json',
    'firebase-config.js',
    'background.js',
    'popup.html',
    'popup.js',
    'content-script.js',
    'scott48.png',
    'scott128.png'
)
$ExtensionDirs = @('lib', '_locales')

function Find-GhExe {
    $cmd = Get-Command gh -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        "$env:ProgramFiles\GitHub CLI\gh.exe",
        "$env:LOCALAPPDATA\Programs\GitHub CLI\gh.exe"
    )
    foreach ($p in $candidates) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

function Find-ChromeExe {
    $candidates = @(
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
    )
    foreach ($p in $candidates) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

Write-Host "=== ShareLog v2.0 Instant Installer ===" -ForegroundColor Cyan

if (!(Test-Path $TargetDir)) {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
}

$LocalManifest = Join-Path $PSScriptRoot 'manifest.json'
if (Test-Path $LocalManifest) {
    Write-Host "Menyalin file ekstensi dari folder lokal ke: $TargetDir" -ForegroundColor Gray
    foreach ($f in $ExtensionFiles) {
        $src = Join-Path $PSScriptRoot $f
        if (Test-Path $src) {
            Copy-Item -Path $src -Destination (Join-Path $TargetDir $f) -Force
        }
    }
    foreach ($d in $ExtensionDirs) {
        $srcDir = Join-Path $PSScriptRoot $d
        if (Test-Path $srcDir) {
            Copy-Item -Path $srcDir -Destination $TargetDir -Recurse -Force
        }
    }
} else {
    $gh = Find-GhExe
    if (-not $gh) {
        Write-Host ""
        Write-Host "GitHub CLI (gh) tidak ditemukan dan file manifest.json tidak ada di folder ini." -ForegroundColor Yellow
        Write-Host "Download $ZipName dari halaman Releases (login GitHub terlebih dahulu):" -ForegroundColor Yellow
        Write-Host "  https://github.com/$Repo/releases/tag/$ReleaseTag" -ForegroundColor White
        Write-Host "Lalu ekstrak ke $TargetDir dan jalankan ulang script ini." -ForegroundColor Yellow
        exit 1
    }

    $tmpZip = Join-Path $env:TEMP $ZipName
    if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force }

    Write-Host "Mengunduh $ZipName ($ReleaseTag) dari GitHub..." -ForegroundColor Gray
    & $gh release download $ReleaseTag -R $Repo -p $ZipName -O $tmpZip
    if ($LASTEXITCODE -ne 0 -or !(Test-Path $tmpZip)) {
        throw "Gagal mengunduh release. Pastikan sudah menjalankan: gh auth login"
    }

    Write-Host "Mengekstrak ke $TargetDir..." -ForegroundColor Gray
    Expand-Archive -Path $tmpZip -DestinationPath $TargetDir -Force
    Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
}

if (!(Test-Path (Join-Path $TargetDir 'manifest.json'))) {
    throw "Instalasi gagal: manifest.json tidak ditemukan di $TargetDir"
}

try {
    Set-Clipboard -Value $TargetDir
    $clipboardNote = "(Path sudah disalin ke clipboard - tinggal Ctrl+V saat memilih folder!)"
} catch {
    $clipboardNote = ""
}

$chromeExe = Find-ChromeExe

if ($Shortcut) {
    if (-not $chromeExe) {
        Write-Warning "chrome.exe tidak ditemukan di lokasi standar, shortcut tidak dibuat."
    } else {
        $desktop = [Environment]::GetFolderPath('Desktop')
        $lnkPath = Join-Path $desktop 'Chrome (ShareLog).lnk'
        $ws = New-Object -ComObject WScript.Shell
        $sc = $ws.CreateShortcut($lnkPath)
        $sc.TargetPath = $chromeExe
        $sc.Arguments = "--load-extension=`"$TargetDir`""
        $sc.IconLocation = "$chromeExe,0"
        $sc.Save()
        Write-Host "Shortcut dibuat di Desktop: $lnkPath" -ForegroundColor Green
    }
}

Write-Host ""
Write-Host "File ekstensi siap di: $TargetDir" -ForegroundColor Green
if ($clipboardNote) { Write-Host $clipboardNote -ForegroundColor Cyan }
Write-Host ""
Write-Host "Langkah terakhir di Chrome:" -ForegroundColor White
Write-Host "  1. Aktifkan 'Developer mode' (pojok kanan atas)" -ForegroundColor Gray
Write-Host "  2. Klik 'Load unpacked' lalu pilih (Ctrl+V) folder: $TargetDir" -ForegroundColor Gray
Write-Host "     (atau langsung drag & drop folder ShareLog ke halaman Chrome)" -ForegroundColor Gray

Start-Process "explorer.exe" "`"$TargetDir`""
if ($chromeExe) {
    Start-Process $chromeExe "chrome://extensions/"
} else {
    Start-Process "chrome://extensions/" -ErrorAction SilentlyContinue
}
