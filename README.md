# UnderHood — AI car pre-diagnosis ("See the story behind the symptoms.")

_Formerly Garage Augmenté (the Python package keeps the name `garage_agent`)._

A mobile app (React Native / Expo, phone + web) pre-diagnoses car faults from a **dashboard photo**, a
**10-second engine recording**, the driver's **description** (French or English), the **vehicle** and optional
**OBD-II codes**. A LangGraph multi-agent backend answers with a plain message for the driver (urgency
**stop / soon / monitor**) and a grounded work order (JSON + PDF) for the mechanic, citing the pages of the car's own
owner's manual.

```
mobile app (Expo :8081) ──HTTP──▶ backend (FastAPI + LangGraph :8000)
                                    1 Intake / Router ─▶ 2a Vision (YOLO11s) ┐ parallel
                                                     └─▶ 2b Audio  (AST)     ┘
                                    3 Diagnostic (RAG) ──HTTP──▶ retrieval service (:8010) ──▶ Qdrant (:6333)
                                    4 Critic / Safety  ──▶ LiquidAI d1 (hosted liquid/d1 | decision server :8020 | off)
                                    5 Writer ─▶ driver message + work order JSON + PDF
                                  chat LLM for 1, 3, 5: any OpenAI-compatible endpoint (hosted, or a local server)
```

## Layout

```
backend/    THE BRAIN — garage_agent package (LangGraph graph, agents, perception, critic, PDF), FastAPI on :8000,
            decision_server.py (d1-3B, optional :8020), tests/, run scripts. The ONLY backend of the app.
mobile/     THE FACE — Expo app (web + Android/iOS), the ONLY user interface.
retrieval/  THE RETRIEVAL SYSTEM — embed_api service (:8010): hybrid dense + BM25 search over Qdrant, vehicle filter,
            re-ranking, /dtc (OBDex) and /light lookups; ingestion + evaluation scripts; tests/.
knowledge/  THE KNOWLEDGE (gitignored) — corpus units_*.jsonl.gz, vehicle catalogue, glossary, OBDex, light rules,
            provenance. Copy it from the handoff; the service reads it at query time (catalogue, OBDex, rules).
qdrant/     THE DATABASE — docker-compose.yml (+ storage/ and snapshots/ on the machine that hosts it, gitignored).
models/     THE WEIGHTS (gitignored) — best.pt (YOLO11s round 4, 10 warning lights), car-audio-v3-best/ (AST).
training/   HOW THE MODELS WERE MADE — audio/ and vision/ training notebooks (+ .py exports), own venv.
assets/     UNDERHOOD BRANDING — logos, backgrounds, design screens.
scripts/    package_app.py — zips the repo for another PC (refuses if a file looks like an API key).
docs/ issues/   PRD, ADRs, retrieval campaign record, ticket history; docs/handoff/ = the app's handoff notes.
```

## The three servers (+ the database)

| # | Service | Port | Start (from its folder) | Holds in memory |
|---|---|---|---|---|
| 0 | Qdrant | 6333 | `docker compose -f qdrant/docker-compose.yml up -d` — or use a remote one (e.g. over Tailscale) | `manuals_structure` (101,417 points) |
| 1 | Retrieval | 8010 | `retrieval/run-retrieval.sh` (Windows: `run-retrieval.ps1`) | bge-m3 embedder (~2.3 GB fp16 / CPU RAM) + bge-reranker-v2-m3 (~1.1 GB) |
| 2 | Backend | 8000 | `backend/run-agent.sh` (Windows: `run-agent.ps1`) | YOLO11s (< 0.1 GB) + AST (~0.35 GB), loaded on first use |
| 3 | Mobile app | 8081 | `cd mobile && npx expo start --web --port 8081` | — |
| (opt.) | Decision server | 8020 | `backend/run-decision.sh` — only for `DECISION_BACKEND=http` | d1-3B (~7 GB bf16 GPU, or ~13 GB RAM fp32 on CPU) |
| ext. | Chat LLM | — | hosted (OpenRouter…) or a local OpenAI-compatible server (llama-swap, Ollama, vLLM) | its own process |

**Start order:** Qdrant → retrieval → (decision server) → backend → mobile app.
**The retrieval service must be up** before diagnosing: without it the diagnostic agent gets no manual pages (the
backend still runs — warning-light rules and fault-code records have local fallbacks — but the answer loses its
manual evidence).
`curl http://localhost:8010/health` and `curl http://localhost:8000/api/health` (the latter also reports the LLM,
the decision model, YOLO, AST and which models are resident).

**Each process owns its own models** (the process boundary is the GPU residency boundary — ADR-0001): the backend
never loads an embedder or a re-ranker, and the decision model runs in its own server.

### GPU sharing (device policy)

A GPU can be "available" yet full (a local LLM server, the retrieval service…). Every model therefore takes the GPU
only when enough VRAM is free, else falls back to CPU instead of running out of memory; an explicit device wins.

| Process | Setting | Default |
|---|---|---|
| retrieval | `GA_DEVICE` (`cuda`/`cpu`, empty = auto), `GA_MIN_FREE_MB` | auto, 3000 MB |
| backend (YOLO, AST) | `BACKEND_DEVICE` (`auto`/`cpu`/`cuda`/`cuda:1`/`mps`), `PERCEPTION_MIN_FREE_MB`, `YOLO_DEVICE` | auto, 1024 MB |
| backend, `DECISION_BACKEND=local` | `DECISION_DEVICE`, `DECISION_MIN_FREE_MB` | auto, 8192 MB |
| decision server | `--device`, `DECISION_MIN_FREE_MB` | auto, 8192 MB |

## Configuration

- **Backend:** `backend/.env.example` documents every setting. Put machine-specific values (API keys, endpoints) in
  `backend/.env.local` (gitignored, read first) or `backend/.env`. Typical hosted setup:
  `LLM_BASE_URL=https://openrouter.ai/api/v1`, `LLM_MODEL=inclusionai/ling-3.1-flash`, `LLM_API_KEY=…`,
  `DECISION_BACKEND=openrouter`, `DECISION_MODEL=liquid/d1`. Fully local: a local LLM server +
  `DECISION_BACKEND=http` with the decision server, or `off` (hard safety rules only).
- **Retrieval:** `retrieval/.env.example` → `retrieval/.env` (gitignored): `QDRANT_URL`, `GA_COLLECTION`,
  `GA_RERANKER` (`none` on a CPU-only machine), `GA_DEVICE`.
- **Mobile app:** the backend address is `http://<host of the app>:8000` by default (a phone on the same Wi-Fi works
  with no setup); it can be changed in the app's Settings, with the optional `X-API-Key` (`APP_API_KEY`). If the PC
  has several network adapters: `REACT_NATIVE_PACKAGER_HOSTNAME=<LAN IP>` before `npx expo start`.

## Python environment

One product venv at the repo root serves the backend and the retrieval service:

```
uv venv .venv && uv pip install -r requirements.txt     # requirements.txt = backend/ + retrieval/ requirements
```

(Install the CUDA build of torch first on an NVIDIA machine.) The scripts use `$PYTHON` if set, else `../.venv`.
Training has its own venv: `training/requirements.txt`.

## Tests

```
cd backend   && python -m pytest -q      # 33 tests, offline: no LLM, no retrieval, no decision model
cd retrieval && python -m pytest tests -q   # 20 tests, no GPU / Qdrant: tokenizer, 32-bit ids, chunk budget, device
```

## Retrieval index — keep code and collection in step

The BM25 token ids are 32-bit (`retrieval.py::tid`) since the U-02 re-ingestion (see
`docs/u02-retrieval-campaign.md`). The live `manuals_structure` collection was rebuilt with that code; re-ingest with
`retrieval/ingest_qdrant.py` whenever the tokenizer changes, or index and queries silently disagree.

## History

The repo briefly carried a second backend (`car_diag` + an SSE service) and a web UI built for it. Both were removed:
the mobile app and `garage_agent` are the product; their useful parts were ported (VRAM-aware device policy in the
backend and the decision server, model residency in `/api/health`, the retrieval fixes and tests). The removed code
remains in the git history (`main` before the `handoff-base` branch).
