#!/bin/sh
# Agent backend (garage_agent.api, FastAPI + LangGraph) on :8000 — the only backend of the mobile app.
# Settings: backend/.env.local then backend/.env (real environment variables win). RAG needs the retrieval
# service (RAG_BASE_URL, default http://localhost:8010) — start it first, or diagnoses run without manuals.
# Python: $PYTHON, else the repo's .venv.
cd "$(dirname "$0")" || exit 1
PY="${PYTHON:-../.venv/bin/python}"
# Optional, local llama-swap: take its API key from the running service's own environment so it never sits in
# a file or the process list (LLAMASWAP_KEY_FROM_PROCESS=1).
if [ "${LLAMASWAP_KEY_FROM_PROCESS:-0}" = "1" ] && [ -z "$LLM_API_KEY" ]; then
  _pid=$(pgrep -f "llama-swap --config" | head -1)
  if [ -n "$_pid" ] && [ -r "/proc/$_pid/environ" ]; then
    LLM_API_KEY=$(tr '\0' '\n' < "/proc/$_pid/environ" | sed -n 's/^LLAMASWAP_API_KEY=//p' | tr -d '\n')
    export LLM_API_KEY
  fi
fi
exec "$PY" -m uvicorn garage_agent.api:app --host "${HOST:-0.0.0.0}" --port "${PORT:-8000}"
