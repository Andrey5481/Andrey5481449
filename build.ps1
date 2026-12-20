param([string]$Wv2Sdk = $env:WEBVIEW2_SDK)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path -LiteralPath $csc)) { throw "Не найден компилятор C#: $csc. Нужен .NET Framework 4.x (Windows)." }

function Test-Wv2Sdk([string]$dir) {
  if (-not $dir) { return $false }
  return (Test-Path -LiteralPath (Join-Path $dir "lib\net462\Microsoft.Web.WebView2.Core.dll")) -and
         (Test-Path -LiteralPath (Join-Path $dir "lib\net462\Microsoft.Web.WebView2.WinForms.dll")) -and
         (Test-Path -LiteralPath (Join-Path $dir "runtimes\win-x64\native\WebView2Loader.dll"))
}
$sdkCandidates = @()
if ($Wv2Sdk) { $sdkCandidates += $Wv2Sdk }
if ($env:WEBVIEW2_SDK) { $sdkCandidates += $env:WEBVIEW2_SDK }
$sdkCandidates += (Join-Path $root ".wv2sdk")
$sdkCandidates += (Join-Path $root "wv2")
if ($env:USERPROFILE) {
  $nugetRoot = Join-Path $env:USERPROFILE ".nuget\packages\microsoft.web.webview2"
  if (Test-Path -LiteralPath $nugetRoot) {
    Get-ChildItem -LiteralPath $nugetRoot -Directory | Sort-Object Name -Descending | ForEach-Object {
      $sdkCandidates += $_.FullName
      $sdkCandidates += (Join-Path $_.FullName "build\native")
    }
  }
}
$sdk = $null
foreach ($cand in $sdkCandidates) { if (Test-Wv2Sdk $cand) { $sdk = $cand; break } }
if (-not $sdk) {
  throw "Не найден WebView2 SDK. Скачайте NuGet-пакет Microsoft.Web.WebView2, распакуйте его в папку .wv2sdk рядом с build.ps1 или передайте путь: .\build.ps1 -Wv2Sdk C:\path\to\wv2. Ожидаются lib\net462\Microsoft.Web.WebView2.Core.dll, lib\net462\Microsoft.Web.WebView2.WinForms.dll и runtimes\win-x64\native\WebView2Loader.dll."
}
Write-Output "WebView2 SDK: $sdk"
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force -Path $dist | Out-Null

# Версия приложения берётся из константы APP_VERSION в app\js\app.js — она же должна совпадать с тегом релиза на GitHub.
$appVersion = "0.0.0"
$appJsPath = Join-Path $root "app\js\app.js"
if (Test-Path -LiteralPath $appJsPath) {
  $jsHead = [System.IO.File]::ReadAllText($appJsPath, [System.Text.Encoding]::UTF8)
  $vm = [regex]::Match($jsHead, "APP_VERSION\s*=\s*'([0-9][0-9A-Za-z.\-+]*)'")
  if ($vm.Success) { $appVersion = $vm.Groups[1].Value }
}
$verParts = @($appVersion -split '[.\-+]' | Where-Object { $_ -match '^\d+$' } | Select-Object -First 4)
while ($verParts.Count -lt 4) { $verParts += '0' }
$asmVersion = (($verParts | ForEach-Object { [int]$_ }) -join '.')
$verFile = Join-Path $dist "AssemblyVersion.g.cs"
$verCode = @"
using System.Reflection;
[assembly: AssemblyTitle("SportWire Studio")]
[assembly: AssemblyProduct("SportWire Studio")]
[assembly: AssemblyVersion("$asmVersion")]
[assembly: AssemblyFileVersion("$asmVersion")]
[assembly: AssemblyInformationalVersion("$appVersion")]
"@
[System.IO.File]::WriteAllText($verFile, $verCode, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "App version: v$appVersion (assembly $asmVersion)"

$iconPath = Join-Path $root "src\app.ico"
if (-not (Test-Path $iconPath)) {
  Add-Type -AssemblyName System.Drawing
  $size = 256
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 56
  $path.AddArc(8, 8, $r, $r, 180, 90)
  $path.AddArc($size - 8 - $r, 8, $r, $r, 270, 90)
  $path.AddArc($size - 8 - $r, $size - 8 - $r, $r, $r, 0, 90)
  $path.AddArc(8, $size - 8 - $r, $r, $r, 90, 90)
  $path.CloseFigure()
  $bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 17, 24, 31))
  $g.FillPath($bg, $path)
  $border = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 43, 57, 72), 6)
  $g.DrawPath($border, $path)
  $orange = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 255, 122, 26), 16)
  $orange.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $orange.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $orange.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $pts = @(
    (New-Object System.Drawing.Point(54, 88)),
    (New-Object System.Drawing.Point(98, 88)),
    (New-Object System.Drawing.Point(120, 168)),
    (New-Object System.Drawing.Point(202, 168))
  )
  $g.DrawLines($orange, [System.Drawing.Point[]]$pts)
  $grey = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 61, 80, 99), 12)
  $grey.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $grey.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLine($grey, 54, 168, 96, 168)
  $g.DrawLine($grey, 160, 88, 204, 88)
  $dot1 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 122, 26))
  $dot2 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 49, 208, 170))
  $g.FillEllipse($dot1, 42, 76, 24, 24)
  $g.FillEllipse($dot2, 190, 156, 24, 24)
  $g.Dispose()
  $msPng = New-Object System.IO.MemoryStream
  $bmp.Save($msPng, [System.Drawing.Imaging.ImageFormat]::Png)
  $png = $msPng.ToArray()
  $bmp.Dispose()
  $ico = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($ico)
  $bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]1)
  $bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([Byte]0); $bw.Write([Byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$png.Length); $bw.Write([UInt32]22)
  $bw.Write($png)
  $bw.Flush()
  [System.IO.File]::WriteAllBytes($iconPath, $ico.ToArray())
  $bw.Dispose()
}

$core = Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.Core.dll"
$forms = Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.WinForms.dll"
$loader = Join-Path $sdk "runtimes\win-x64\native\WebView2Loader.dll"

$args = @(
  "/nologo", "/codepage:65001", "/target:winexe", "/platform:x64", "/optimize+", "/unsafe-",
  "/win32icon:$iconPath",
  "/win32manifest:$root\src\app.manifest",
  "/out:$dist\SportWire.exe",
  "/reference:System.dll",
  "/reference:System.Drawing.dll",
  "/reference:System.Windows.Forms.dll",
  "/reference:System.Web.Extensions.dll",
  "/reference:$core",
  "/reference:$forms",
  "/resource:$root\app\index.html,app.html",
  "/resource:$root\app\css\app.css,app.css",
  "/resource:$root\app\js\lib.js,lib.js",
  "/resource:$root\app\js\app.js,app.js",
  "/resource:$iconPath,app.ico",
  "/resource:$core,wv2core",
  "/resource:$forms,wv2forms",
  "/resource:$loader,wv2loader",
  "$root\src\Program.cs",
  "$verFile"
)
& $csc $args
if ($LASTEXITCODE -ne 0) { throw "Ошибка компиляции: $LASTEXITCODE" }
Remove-Item -LiteralPath $verFile -Force -ErrorAction SilentlyContinue
Get-Item "$dist\SportWire.exe" | Select-Object FullName, Length, LastWriteTime | Format-List
