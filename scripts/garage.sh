#!/usr/bin/env bash
set -euo pipefail
TASK_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -x "$TASK_ROOT/.venv/bin/python" ]]; then
  exec "$TASK_ROOT/.venv/bin/python" "$TASK_ROOT/scripts/garage.py" "$@"
fi
if command -v python3.12 >/dev/null 2>&1; then
  exec python3.12 "$TASK_ROOT/scripts/garage.py" "$@"
fi
exec python3 "$TASK_ROOT/scripts/garage.py" "$@"
