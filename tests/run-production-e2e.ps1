# Запуск браузерных тестов производственного пакета (Node.js + Edge/Chrome, без зависимостей)
# Тест-страница tests\production.e2e.html — копия интерфейса с подключённым скриптом проверок;
# открывает app через <base href="../app/">, печатает результаты в <pre id="testOut">.
param(
  [string]$Browser = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$page = Join-Path $root 'tests\production.e2e.html'
if (-not (Test-Path -LiteralPath $page)) { throw "Нет $page" }
if (-not $Browser) {
  foreach ($c in @('C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Google\Chrome\Application\chrome.exe', 'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe')) {
    if (Test-Path -LiteralPath $c) { $Browser = $c; break }
  }
}
if (-not $Browser) { throw 'Не найден Edge/Chrome — укажите путь в -Browser' }
$prof = Join-Path $env:TEMP ('sw-e2e-' + [guid]::NewGuid().ToString('N'))
$url = 'file:///' + ($page -replace '\\', '/')
$ErrorActionPreference = 'Continue'
$dom = & $Browser --headless=new --disable-gpu --no-first-run --no-default-browser-check "--user-data-dir=$prof" --virtual-time-budget=120000 --dump-dom $url 2>$null | Out-String
$ErrorActionPreference = 'Stop'
Remove-Item -LiteralPath $prof -Recurse -Force -ErrorAction SilentlyContinue
$m = [regex]::Match($dom, '(?s)<pre id="testOut">(.*?)</pre>')
if (-not $m.Success) { Write-Output 'Нет результата теста (страница не выполнилась)'; exit 1 }
$txt = [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value)
$txt -split "`n" | Where-Object { $_ -match '^FAIL|^EXCEPTION|^RESULT' } | ForEach-Object { Write-Output $_ }
if ($txt -match 'RESULT: pass=\d+ fail=0') { exit 0 } else { exit 1 }
