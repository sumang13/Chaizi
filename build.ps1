param(
    [switch]$SkipData,
    [switch]$NoIx
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

# 1) WebView2 SDK (download if missing)
$sdk = Join-Path $root "build\cache\wv2"
$coreDll = Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.Core.dll"
if (-not (Test-Path $coreDll)) {
    $cache = Join-Path $root "build\cache"
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $nupkg = Join-Path $cache "webview2.nupkg"
    if (-not (Test-Path $nupkg)) {
        Write-Host "downloading WebView2 SDK ..."
        node (Join-Path $root "build\fetch-sdk.mjs")
    }
    $zip = Join-Path $cache "webview2.zip"
    Copy-Item $nupkg $zip -Force
    if (Test-Path $sdk) { Remove-Item $sdk -Recurse -Force }
    Expand-Archive -Path $zip -DestinationPath $sdk -Force
    Remove-Item $zip -Force
}

# 2) data
if (-not $SkipData) { node (Join-Path $root "build\make-data.mjs") }
if (-not $NoIx) {
    node (Join-Path $root "build\make-ix.mjs")
} else {
    $ix = Join-Path $root "web\data\ix.js"
    if (Test-Path $ix) { Remove-Item $ix -Force }
}

# 3) compile
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$manifest = Join-Path $root "src\app.manifest"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$coreRef = Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.Core.dll"
$formRef = Join-Path $sdk "lib\net462\Microsoft.Web.WebView2.WinForms.dll"
$exeOut = Join-Path $dist "Chaizi.exe"
$srcFile = Join-Path $root "src\Program.cs"
$cscArgs = @(
    "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/langversion:5",
    "/win32manifest:$manifest",
    "/reference:System.dll", "/reference:System.Core.dll",
    "/reference:System.Drawing.dll", "/reference:System.Windows.Forms.dll",
    "/reference:$coreRef",
    "/reference:$formRef",
    "/out:$exeOut",
    "$srcFile"
)
& $csc $cscArgs
if ($LASTEXITCODE -ne 0) { throw "compile failed" }

# 4) assemble
Copy-Item $coreRef $dist -Force
Copy-Item $formRef $dist -Force
Copy-Item (Join-Path $sdk "runtimes\win-x64\native\WebView2Loader.dll") $dist -Force
$distWeb = Join-Path $dist "web"
if (Test-Path $distWeb) { Remove-Item $distWeb -Recurse -Force }
Copy-Item (Join-Path $root "web") $distWeb -Recurse

# 5) strip runtime junk
foreach ($junk in @((Join-Path $dist "userdata"), (Join-Path $dist "log.txt"), (Join-Path $dist "window.txt"))) {
    if (Test-Path $junk) { Remove-Item $junk -Recurse -Force -ErrorAction SilentlyContinue }
}
Write-Host ("built: " + (Join-Path $dist "Chaizi.exe"))
