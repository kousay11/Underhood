# UnderHood (ex Garage Augmenté)

One RAG, one brain, sane GPU: a multi-agent diagnostic engine (LangGraph) over the
owner's-manual knowledge base, with a thin streaming web UI.

```
intake ──┬── vision (YOLO11 best.pt | VLM few-shot) ──┐
         └── audio  (AST car-audio-v3-best)          ───┴── diagnostic (RAG, Qdrant) ── critic (d1-3B + hard rules) ── writer (JSON → PDF)
```

| Agent | File | What it does |
|---|---|---|
| 1 Intake / Router | `backend/car_diag/agents/intake.py` | validates inputs, pulls DTCs out of text, LLM extracts make/model/year/mileage, **pauses with `interrupt()`** for blocking missing info, fans out |
| 2a Vision | `backend/car_diag/perception/vision.py` | YOLO weights at `models/best.pt`; colour measured in HSV per box (red vs amber), class default as fallback. `VISION_BACKEND=vlm` switches to a few-shot VLM prompt |
| 2b Audio | `backend/car_diag/perception/audio.py` | fine-tuned AST at `models/car-audio-v3-best`; clips >10 s scored in 10 s windows and averaged; label + confidence + top-3 |
| 3 Diagnostic | `backend/car_diag/agents/diagnostic.py` | query reformulation → retrieval-service search filtered by vehicle (filters relaxed if too few hits) → cross-encoder rerank → ranked hypotheses citing `S1..Sn`; invented citations dropped |
| 4 Critic / Safety | `backend/car_diag/agents/critic.py` | **LiquidAI d1-3B** decision model (calibrated P(yes) per cited claim) + urgency triage, then hard Python rules that can only make things stricter: red light ⇒ STOP, unsourced claim ⇒ flagged + confidence capped, low confidence ⇒ "UNCERTAIN" |
| 5 Writer | `backend/car_diag/agents/writer.py` | client-facing summary (LLM rephrases only verified facts) + mechanic work order → `outputs/*.json` + `*.pdf` (uncertainty + "pre-diagnosis, not a repair decision" always included) |

## Layout

```
backend/    THE BRAIN — car_diag package (graph, agents, perception, llm, config) + .env
web/        THE FACE — React UI (vite dev server, :5173)
retrieval/  THE RETRIEVAL SYSTEM — embed_api service, retrieval pipeline, ingest, evaluate
knowledge/  THE KNOWLEDGE — corpus (units_*.jsonl.gz), vehicle catalog, glossary, OBDex,
            light rules, Kia light icons, KB docs + provenance
qdrant/     THE LIVE DATABASE — docker-compose.yml + storage/ + snapshots/ (bind-mounted)
models/     THE WEIGHTS the code loads — best.pt (YOLO), car-audio-v3-best (AST)
training/   HOW THE MODELS WERE MADE — audio/ + vision/ training records, training/.venv
assets/     UNDERHOOD BRANDING — logos, backgrounds, design screens (source of truth for the UI)
docs/       WHAT IT MEANS — PRD, project report, ADRs, origin/ (design spec)
.venv/      THE single product venv: backend + web + retrieval (uv)
```

## Services and run order

Start from the **repo root** (model paths are CWD-relative: `models/best.pt`,
`models/car-audio-v3-best`). The web app is path-independent (the vite proxy talks by
port, not by file path).

| # | Service | Port | Start |
|---|---|---|---|
| 1 | Qdrant | 6333 (REST) / 6334 (gRPC) | `docker compose -f qdrant/docker-compose.yml up -d` |
| 2 | Retrieval (embed_api) | 8010 | `PYTHONPATH=retrieval .venv/bin/python -m uvicorn embed_api:app --host 0.0.0.0 --port 8010` |
| 3 | Backend (diagnostic graph) | 8011 | `PYTHONPATH=backend .venv/bin/python -m uvicorn server:app --host 0.0.0.0 --port 8011` (repo root) — `backend/server.py`: FastAPI SSE stream of the graph (`/diag/run`, `/diag/resume`, `/diag/reports/{id}.pdf`, `/diag/health`) + model providers (`/diag/models`, `/diag/models/default`) |
| 4 | Web UI | 5173 | `cd web && npm install && npm run dev` |
| 5 | Model server (llama-swap) | 8080 | the existing OpenAI-compatible LLM/VLM server (external; not managed by this repo) |

Retrieval service env: `QDRANT_URL` (default `http://localhost:6333`),
`GA_COLLECTION` (default `manuals_structure` — the one live collection),
`GA_EMBED_MODEL` (default `bge-m3` — **must stay `bge-m3`**, ingestion used it),
`GA_RERANKER` (`bge-m3` | `mini` | `none`), `GA_DATA_DIR` (default `knowledge/`).
Health: `curl http://localhost:8010/health`.

Backend env: `backend/.env` (copy `backend/.env.example`; LLM/VLM endpoints,
`YOLO_WEIGHTS=models/best.pt`, `AUDIO_MODEL_DIR=models/car-audio-v3-best`, critic
settings, `LOW_CONF`, `SUPPORT_MIN`, `AUDIO_MIN_CONF`, `YOLO_CONF`).

**Model providers (U-06):** the `llm` and `vlm` roles are OpenAI-compatible
`(base_url, api_key, model, capabilities)`. `GET /diag/models` serves the UI picker's
allow-list (the env-configured provider + the models the local model server currently
serves, via `LOCAL_MODELS_URL`; `VISION_MODELS` marks the ids that carry a vision
projection) and the current per-role default; `POST /diag/models/default {role, model}`
persists the default (backend-owned `model_defaults.json`). Per-run overrides
(`llm_model`/`vlm_model` + optional `*_base_url`/`*_api_key` form fields on `/diag/run`)
are validated against the allow-list — unknown model → 400 with the allowed list, never
a silent fallback — and apply to **every LLM call of that run** (no mixed generations
mid-run). The defaults point at actually-served local models (no dead port, no unserved
name). Local VLMs registered in llama-swap: `qwen3.5-9b-thinking` (vision-capable — its
start script loads `--mmproj`) and `minicpm-v-4.7-1b` (openbmb/MiniCPM-V-4.7-1B GGUF +
mmproj, `~/scripts/start_minicpmv47-1b.sh`, ~3 GB VRAM).

The backend's in-process models (critic d1, AST, YOLO) run **on CPU by default**
(`CRITIC_DEVICE` / `BACKEND_DEVICE`): the GPU is shared with the local LLM stack
(llama-swap/ninfer) and the backend must not squat its VRAM. `=auto` opts in with a
min-free-VRAM check; `cuda`/`mps` are explicit. For a zero-VRAM footprint (torch
leaves a ~0.5 GiB CUDA context when the GPU is visible), start it with
`CUDA_VISIBLE_DEVICES=""`.

The Qdrant storage is a **bind-mounted repo dir** (`qdrant/storage`), not an external
docker volume — it moves with the tree. Exactly one collection is live:
`manuals_structure` (the A/B competitor `manuals_recursive` was dropped 2026-10-17 —
see `docs/manuals-collection-ab-decision.md`).

## Python venvs (two, uv-managed)

| Venv | Contents | Recreate |
|---|---|---|
| `.venv/` (root, product) | backend + web + retrieval: langgraph, torch+ultralytics, sentence-transformers, qdrant-client, reportlab, fastapi | `uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt` |
| `training/.venv/` | training-only (notebook env; includes TensorFlow) | `uv venv training/.venv && uv pip install --python training/.venv/bin/python -r training/requirements.txt` |

Venvs are recreated from the frozen dependency sets, never moved (baked shebangs).

## Before → after topology

| | Before | After |
|---|---|---|
| Retrieval service :8010 | embedder + reranker resident, unlocked lazy init | unchanged models; lock + startup warm-up (U-02/E4) |
| Perception service :8011 | YOLO + AST resident (separate process) | **removed**; perception runs in the backend |
| Backend service :8011 | — | graph engine + perception + model manager: YOLO + AST resident (small); critic d1 lazy in-process (the only heavy resident); VLM external |
| Model server :8080 | llama-swap (LLM/VLM serving) | unchanged; gains optional MiniCPM-V registration (U-06) |
| Qdrant :6333 | 2 collections | 1 collection (A/B dropped, operator decision 2026-10-17); storage + compose in `qdrant/` |
| Python venvs | 3 (root 8.3 GB training + product 676 MB + retrieval 4.7 GB) | **2** (root `.venv/` product + `training/.venv/`) |
| Web UI :5173 | orchestrates the pipeline in the browser | thin client, UnderHood design (`assets/`): wizard, stream, render, model picker |
| CLI | `run.py` | **removed** |

VRAM budget (after, worst case with the critic resident): model server ~10–12 GB
(9B-class) + retrieval ~2.5 GB (embedder + reranker, fp16) + backend ~7 GB
(d1-3B bf16 + AST + YOLO). An in-process VLM is never part of the budget in v1.

## Where to tune

- `backend/car_diag/knowledge.py`: light → default colour/system, audio label → system, DTC families.
- `ALWAYS_STOP_LIGHTS` in `backend/car_diag/agents/critic.py`: lights that force STOP even if photographed amber.
- `backend/.env`: `LOW_CONF`, `SUPPORT_MIN`, `AUDIO_MIN_CONF`, `YOLO_CONF`, retrieval `RETRIEVAL_URL` / `RETRIEVAL_LIMIT`.

## Docs

- `docs/PRD-garage-augmente-consolidation.md` — the consolidation PRD (source of the layout above)
- `docs/ADR-0001-one-retrieval-system.md` — one retrieval system; the process boundary is the GPU residency boundary
- `docs/ADR-0002-graph-only-diagnostic-engine.md` — the agent graph is the only diagnostic engine; the UI is a thin streaming client
- `docs/manuals-collection-ab-decision.md` — A/B collection decision + point counts
- `docs/project_report.html` — the pre-restructure project report (dated snapshot; old paths inside are historical)
- `docs/origin/prompt.txt` — the original intake→writer design spec
- `knowledge/HANDOFF.md` — knowledge-base setup/operations doc (with a restructure note)
