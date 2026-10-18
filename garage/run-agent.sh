#!/bin/sh
# Launch the handoff agent backend (garage_agent.api) on :8000 against the shared local stack:
# llama-swap :8080 (chat LLM), retrieval :8010, Qdrant :6333.
# The llama-swap key is read at runtime from the standard local file (the same source the
# web dev proxy uses) — it never appears in logs or the process list.
set -a
LLM_BASE_URL=http://localhost:8080/v1
LLM_MODEL=qwen3.5-9b-thinking
# The llama-swap key is resolved at runtime from the running llama-swap process's own
# environment (LLAMASWAP_API_KEY) — the same source of truth the service authenticates
# with. It never appears in logs, files, or the process list of this backend.
_llama_pid=$(pgrep -f "llama-swap --config" | head -1)
if [ -n "$_llama_pid" ] && [ -r "/proc/$_llama_pid/environ" ]; then
  LLM_API_KEY=$(tr '\0' '\n' < "/proc/$_llama_pid/environ" | sed -n 's/^LLAMASWAP_API_KEY=//p' | tr -d '\n')
else
  LLM_API_KEY=$(tr -d '\n' < "$HOME/.config/llama-swap/api_key.env")
fi
DECISION_BACKEND=llm
RAG_BASE_URL=http://localhost:8010
set +a
cd "$(dirname "$0")"
exec /home/mohamed/projects/DL/DS5_DL/.venv/bin/python -m uvicorn garage_agent.api:app --host 0.0.0.0 --port 8000
