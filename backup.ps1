# Резервная копия SportWire Studio с номером версии.
# Копирует собранный dist\SportWire.exe, архив исходников и version-info.txt
# в <Base>\v<версия>, где версия читается из APP_VERSION в app\js\app.js.
#
# Примеры:
#   .\backup.ps1
#   .\backup.ps1 -RepoRoot "C:\...\SportWire-github"
#   .\backup.ps1 -Base "E:\Приложения\SportWier Studio" -NoZip
param(
  [string]$Base = 'E:\Приложения\SportWier Studio',
  [string]$RepoRoot = '',
  [switch]$NoZip
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# --- версия из app.js (единый источник) ---
$appJs = Join-Path $root 'app\js\app.js'
if (-not (Test-Path -LiteralPath $appJs)) { throw "Не найден $appJs" }
$js = [System.IO.File]::ReadAllText($appJs, [System.Text.Encoding]::UTF8)
$m = [regex]::Match($js, "APP_VERSION\s*=\s*'([0-9][0-9A-Za-z.\-+]*)'")
if (-not $m.Success) { throw 'В app\js\app.js не найдена константа APP_VERSION' }
$ver = $m.Groups[1].Value
$dst = Join-Path $Base "v$ver"

$exe = Join-Path $root 'dist\SportWire.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw "Нет собранного $exe — сначала запустите .\build.ps1" }
$vi = (Get-Item -LiteralPath $exe).VersionInfo
if ($vi.ProductVersion -and ($vi.ProductVersion -notlike "$ver*")) {
  Write-Warning "Версия exe ($($vi.ProductVersion)) не совпадает с APP_VERSION ($ver). Пересоберите build.ps1."
}

New-Item -ItemType Directory -Path $dst -Force | Out-Null
Copy-Item -LiteralPath $exe -Destination (Join-Path $dst 'SportWire.exe') -Force
Write-Output "SportWire.exe -> $dst"

$zipPath = Join-Path $dst 'SportWire-github.zip'
if (-not $NoZip) {
  if (-not $RepoRoot -or -not (Test-Path -LiteralPath $RepoRoot)) {
    throw 'Для архива укажите -RepoRoot (папка репозитория/экспорта) или используйте -NoZip.'
  }
  $tmp = Join-Path $env:TEMP ("sw-backup-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp -Force | Out-Null
  try {
    $exclude = @('.git', 'dist', '.wv2sdk', 'wv2', 'node_modules')
    Get-ChildItem -LiteralPath $RepoRoot -Force | Where-Object { $exclude -notcontains $_.Name } | ForEach-Object {
      Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $tmp $_.Name) -Recurse -Force
    }
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($tmp, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
    Write-Output ("SportWire-github.zip -> " + $zipPath)
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$info = @(
  "SportWire Studio — резервная копия",
  "Версия: v$ver",
  "Дата: $(Get-Date -Format 'yyyy-MM-dd HH:mm')",
  "",
  "SportWire.exe — настольное приложение (Windows 10/11 x64, нужен Microsoft Edge WebView2 Runtime)",
  "  размер: $((Get-Item -LiteralPath (Join-Path $dst 'SportWire.exe')).Length) байт",
  "  SHA-256: $((Get-FileHash -LiteralPath (Join-Path $dst 'SportWire.exe') -Algorithm SHA256).Hash)",
  "  FileVersion: $($vi.FileVersion)   ProductVersion: $($vi.ProductVersion)"
)
if (-not $NoZip -and (Test-Path -LiteralPath $zipPath)) {
  $info += ""
  $info += "SportWire-github.zip — полный архив исходников и веб-версии (без dist, PDF и пользовательских данных)"
  $info += "  размер: $((Get-Item -LiteralPath $zipPath).Length) байт"
  $info += "  SHA-256: $((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash)"
}
$info += ""
$info += "Версия задаётся константой APP_VERSION в app/js/app.js и должна совпадать с тегом релиза на GitHub (v$ver)."
Set-Content -LiteralPath (Join-Path $dst 'version-info.txt') -Value ($info -join "`r`n") -Encoding UTF8
Write-Output "version-info.txt -> $dst"
