# Run once while internet is available, from the repository folder.
# Afterwards the application and downloaded browser libraries run locally.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$vendor = Join-Path $root "vendor"
New-Item -ItemType Directory -Force -Path $vendor | Out-Null
$assets = @(
  @{ Url = "https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js"; Out = (Join-Path $vendor "mammoth.browser.min.js") },
  @{ Url = "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.min.js"; Out = (Join-Path $vendor "docx.umd.min.js") },
  @{ Url = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js"; Out = (Join-Path $vendor "ort.min.js") },
  @{ Url = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort-wasm-simd-threaded.wasm"; Out = (Join-Path $vendor "ort-wasm-simd-threaded.wasm") }
)
foreach ($asset in $assets) {
  Write-Host "Downloading $($asset.Url)"
  Invoke-WebRequest -Uri $asset.Url -OutFile $asset.Out
  if ((Get-Item $asset.Out).Length -lt 1000) { throw "Downloaded asset looks incomplete: $($asset.Out)" }
}
Write-Host "Offline libraries downloaded to vendor/."
Write-Host "Keep this folder with beautiful format.html. No internet is needed for normal use."
