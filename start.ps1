param([switch]$Rebuild)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit $LASTEXITCODE)." }
}
if (-not (Test-Path '.venv/Scripts/python.exe')) {
    if (Get-Command py -ErrorAction SilentlyContinue) {
        Invoke-Checked 'py' @('-3', '-m', 'venv', '.venv')
    } elseif (Get-Command python -ErrorAction SilentlyContinue) {
        Invoke-Checked 'python' @('-m', 'venv', '.venv')
    } else { throw 'Install Python 3.11+ first.' }
}
$python = (Resolve-Path '.venv/Scripts/python.exe').Path
$requirements = 'backend/requirements.txt'
$stamp = '.venv/requirements.sha256'
$hash = (Get-FileHash $requirements -Algorithm SHA256).Hash
if (!(Test-Path $stamp) -or ((Get-Content $stamp -Raw).Trim() -ne $hash)) {
    Invoke-Checked $python @('-m', 'pip', 'install', '-r', $requirements)
    Set-Content -Path $stamp -Value $hash
}
if ($Rebuild -or !(Test-Path 'frontend/dist/index.html')) {
    if (!(Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        throw 'Install Node.js 22+ to build the frontend.'
    }
    Push-Location frontend
    try {
        if (Test-Path package-lock.json) { Invoke-Checked 'npm.cmd' @('ci') }
        else { Invoke-Checked 'npm.cmd' @('install') }
        Invoke-Checked 'npm.cmd' @('run', 'build')
    } finally { Pop-Location }
}
Write-Host 'Open http://127.0.0.1:8000/ in your browser. Ctrl+C stops the server.'
Invoke-Checked $python @('-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', '8000', '--no-proxy-headers')
