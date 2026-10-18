# Optional: d1-3B decision server on :8020 (DECISION_BACKEND=http) — Windows. GPU only if DECISION_MIN_FREE_MB is free.
Set-Location $PSScriptRoot
$py = if ($env:PYTHON) { $env:PYTHON } else { Join-Path $PSScriptRoot "..\.venv\Scripts\python.exe" }
& $py decision_server.py --host 0.0.0.0 --port 8020 @args
