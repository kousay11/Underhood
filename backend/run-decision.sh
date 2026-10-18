#!/bin/sh
# Optional: LiquidAI d1-3B decision server on :8020 (for DECISION_BACKEND=http). Downloads 6.2 GB once.
# Device: GPU only when DECISION_MIN_FREE_MB (default 8192) of VRAM is free, else CPU (float32, ~13 GB RAM, slower).
# Not needed with DECISION_BACKEND=openrouter (hosted liquid/d1) or off.
cd "$(dirname "$0")" || exit 1
exec "${PYTHON:-../.venv/bin/python}" decision_server.py --host "${HOST:-0.0.0.0}" --port "${PORT:-8020}" "$@"
