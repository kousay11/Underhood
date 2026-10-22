$ErrorActionPreference = 'Stop'
$TaskRoot = Split-Path -Parent $PSScriptRoot
$TaskPython = Join-Path $TaskRoot '.venv\Scripts\python.exe'
if (Test-Path $TaskPython) {
    & $TaskPython (Join-Path $PSScriptRoot 'garage.py') @args
} elseif (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3.12 (Join-Path $PSScriptRoot 'garage.py') @args
} else {
    & python (Join-Path $PSScriptRoot 'garage.py') @args
}
exit $LASTEXITCODE
