# Agent backend (garage_agent.api) on :8000 — Windows. Settings: backend/.env.local then backend/.env.
# Start the retrieval service first (RAG). Python: $env:PYTHON, else the repo's .venv.
Set-Location $PSScriptRoot
$py = if ($env:PYTHON) { $env:PYTHON } else { Join-Path $PSScriptRoot "..\.venv\Scripts\python.exe" }
$port = if ($env:PORT) { $env:PORT } else { "8000" }
& $py -m uvicorn garage_agent.api:app --host 0.0.0.0 --port $port
