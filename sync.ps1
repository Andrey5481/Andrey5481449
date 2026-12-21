# Синхронизация веб-интерфейса SportWire Studio.
# app\  -> site\  (локальная статическая копия)
# и, если указан -RepoRoot, -> корень репозитория, docs\, app\, site\ этого репозитория.
#
# Примеры:
#   .\sync.ps1
#   .\sync.ps1 -RepoRoot "C:\Users\GovnukPc\Documents\deepseek-harness\default-workspace\SportWire-github"
param([string]$RepoRoot = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$webFiles = @('index.html', 'css\app.css', 'js\app.js', 'js\lib.js')

function Copy-WebSet([string]$targetRoot) {
  foreach ($f in $webFiles) {
    $src = Join-Path $root "app\$f"
    if (-not (Test-Path -LiteralPath $src)) { throw "Нет исходника: $src" }
    $dst = Join-Path $targetRoot $f
    $dir = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }
}

# 1) app -> site
Copy-WebSet (Join-Path $root 'site')
Write-Output 'app -> site : OK'

# 2) экспорт / репозиторий
if ($RepoRoot) {
  if (-not (Test-Path -LiteralPath $RepoRoot)) { throw "RepoRoot не найден: $RepoRoot" }
  foreach ($sub in @('', 'docs', 'app', 'site')) {
    $target = if ($sub) { Join-Path $RepoRoot $sub } else { $RepoRoot }
    if ($sub -and -not (Test-Path -LiteralPath $target)) { New-Item -ItemType Directory -Path $target -Force | Out-Null }
    Copy-WebSet $target
  }
  # исходники хоста и сборки (если репозиторий рядом с проектом)
  foreach ($f in @('src\Program.cs', 'src\app.manifest', 'src\app.ico', 'build.ps1', 'sync.ps1', 'backup.ps1', 'tests\harness-materials.test.js', 'tests\production.e2e.html', 'tests\production.e2e.js', 'tests\build-e2e.py', 'tests\run-production-e2e.ps1', 'tools\sportwire-mcp.js', 'MCP.md')) {
    $src = Join-Path $root $f
    if (Test-Path -LiteralPath $src) {
      $dst = Join-Path $RepoRoot $f
      $dir = Split-Path -Parent $dst
      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
      Copy-Item -LiteralPath $src -Destination $dst -Force
    }
  }
  Write-Output "app -> репозиторий ($RepoRoot) : OK (root, docs, app, site + src/build/tests)"
} else {
  Write-Output 'RepoRoot не указан — обновлён только site\.'
}
