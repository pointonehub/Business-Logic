# Point One License Generator — one-time setup
# Installs Rust (via rustup) and checks for the MSVC build tools.

$ErrorActionPreference = 'Stop'

function Test-Cargo {
    $cargo = Get-Command cargo -ErrorAction SilentlyContinue
    if ($cargo) { return $true }
    if (Test-Path "$env:USERPROFILE\.cargo\bin\cargo.exe") { return $true }
    return $false
}

Write-Host "==> Checking for Rust..." -ForegroundColor Cyan
if (-not (Test-Cargo)) {
    Write-Host "Rust is not installed. Installing Rustup via winget..." -ForegroundColor Yellow
    winget install --id Rustlang.Rustup -e --silent --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Could not install Rust automatically." -ForegroundColor Red
        Write-Host "Install it manually from https://rustup.rs and re-run this script." -ForegroundColor Red
        exit 1
    }
    Write-Host "Rust installed. Open a new terminal or refresh the environment." -ForegroundColor Green
}

# Refresh PATH so cargo is available in this session.
$cargoHome = "$env:USERPROFILE\.cargo\bin"
if (Test-Path "$cargoHome\cargo.exe") { $env:Path = "$cargoHome;$env:Path" }

$cargo = (Get-Command cargo).Source
Write-Host "==> cargo: $cargo" -ForegroundColor Cyan

Write-Host "==> Checking for the MSVC C++ build tools (linker)..." -ForegroundColor Cyan
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$hasMsvc = $false
if (Test-Path $vswhere) {
    $vc = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($vc) { $hasMsvc = $true }
}
if (-not $hasMsvc) {
    # Fall back to checking for cl.exe on PATH.
    if (Get-Command cl.exe -ErrorAction SilentlyContinue) { $hasMsvc = $true }
}

if (-not $hasMsvc) {
    Write-Host "" -ForegroundColor Red
    Write-Host "The MSVC C++ Build Tools are required to link the binary but were not found." -ForegroundColor Red
    Write-Host "Install them (admin required, several GB, may take 10+ minutes):" -ForegroundColor Red
    Write-Host "  winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override `"--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended`"" -ForegroundColor Yellow
    Write-Host "Then re-open a terminal and run:  cd src-tauri; cargo build --release" -ForegroundColor Yellow
    exit 1
}

Write-Host "==> MSVC build tools found." -ForegroundColor Green
Write-Host ""
Write-Host "Setup complete. Build with:" -ForegroundColor Green
Write-Host "  cd src-tauri" -ForegroundColor White
Write-Host "  cargo build --release" -ForegroundColor White
Write-Host ""
Write-Host "The binary is written to src-tauri\target\release\point-one-license-generator.exe" -ForegroundColor Cyan
