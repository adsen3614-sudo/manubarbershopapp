$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $scriptDir
$destDir = Join-Path $scriptDir "app\src\main\assets\www"

if (Test-Path $destDir) {
    Remove-Item -Path $destDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $destDir | Out-Null

$rootFiles = @(
    "index.html",
    "app.js",
    "style.css",
    "manifest.json",
    "config.json",
    "ads.json",
    "promos.json"
)

foreach ($file in $rootFiles) {
    $src = Join-Path $repoRoot $file
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $destDir $file) -Force
    }
}

$assetsSrc = Join-Path $repoRoot "assets"
$assetsDest = Join-Path $destDir "assets"
if (Test-Path $assetsSrc) {
    Copy-Item -Path $assetsSrc -Destination $assetsDest -Recurse -Force
    Get-ChildItem -Path $assetsDest -Recurse -Force -Filter ".gitkeep" | Remove-Item -Force -ErrorAction SilentlyContinue
}

$fileCount = (Get-ChildItem -Path $destDir -Recurse -File).Count
$sizeMB = [math]::Round(((Get-ChildItem -Path $destDir -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 2)
Write-Host "Web assets sincronizados: $fileCount archivos ($sizeMB MB) en $destDir"
