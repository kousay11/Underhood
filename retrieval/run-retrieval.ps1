# Retrieval service (embed_api) on :8010 — Windows. Settings from retrieval/.env if present (see .env.example).
Set-Location $PSScriptRoot
if (Test-Path .env) {
  foreach ($line in Get-Content .env) {
    $l = ($line -split '#')[0].Trim()
    if ($l -match '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$' -and -not [Environment]::GetEnvironmentVariable($Matches[1])) {
      [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim(), 'Process')
    }
  }
}
$py = if ($env:PYTHON) { $env:PYTHON } else { Join-Path $PSScriptRoot "..\.venv\Scripts\python.exe" }
# localhost by default: the copyrighted manuals stay private (set HOST=0.0.0.0 to serve a LAN / VPN)
$bind = if ($env:HOST) { $env:HOST } else { "127.0.0.1" }
& $py -m uvicorn embed_api:app --host $bind --port 8010
