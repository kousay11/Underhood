#!/bin/sh
# Retrieval service (embed_api: /search, /dtc, /light, /health) on :8010. Settings from retrieval/.env if present
# (QDRANT_URL — e.g. the Qdrant PC over Tailscale —, GA_COLLECTION, GA_RERANKER, GA_DEVICE, GA_MIN_FREE_MB).
# The embedder + reranker live in THIS process; they warm up at start-up (first request pays no load cost).
cd "$(dirname "$0")" || exit 1
[ -f .env ] && set -a && . ./.env && set +a
# set HF_HUB_OFFLINE=1 in .env once the models are cached (skips the hub check at start-up)
exec "${PYTHON:-../.venv/bin/python}" -m uvicorn embed_api:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8010}"   # localhost: the manuals stay private (HOST=0.0.0.0 to share on a LAN/VPN)
