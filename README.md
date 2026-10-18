<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/underhood_lockup_light_text.png">
    <img src="assets/underhood_lockup_dark_text.png" alt="UnderHood — See the story behind the symptoms." width="560">
  </picture>
</p>

<p align="center">
  <b>AI car pre-diagnosis — a multi-agent, retrieval-augmented system.</b><br>
  Dashboard photo · engine sound · symptoms · fault codes → a safe verdict for the driver and a grounded work order for the mechanic.
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11%E2%80%933.14-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white">
  <img alt="LangGraph" src="https://img.shields.io/badge/LangGraph-5%20agents-1C3C3C">
  <img alt="Qdrant" src="https://img.shields.io/badge/Qdrant-hybrid%20RAG-DC244C">
  <img alt="Expo" src="https://img.shields.io/badge/Expo-React%20Native-000020?logo=expo&logoColor=white">
  <img alt="Platforms" src="https://img.shields.io/badge/runs%20on-Windows%20%7C%20Linux-4C6FFF">
</p>

<p align="center">
  <b>Coached by</b> Sonia Mesbeh &nbsp;·&nbsp; ESPRIT — École Supérieure Privée d'Ingénierie et de Technologies
</p>

---

## Team

| | |
|---|---|
| Mohamed Khayat | [Yasmine Askri](https://github.com/yasminaaskri) |
| [Taoufik Krid](https://github.com/taoufikrid) | Youssef Azzouz |
|  [Amani Ghribi](https://github.com/amanighribi) | [Kousay Najar](https://github.com/kousay11) |
| [Hazem Ilahi](https://github.com/Dyaus2) | |

**Coach:** Sonia Mesbeh

---

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Quick start](#quick-start)
  - [1. Prerequisites](#1-prerequisites)
  - [2. Get the data and the weights](#2-get-the-data-and-the-weights)
  - [3. Python environment (uv or pip)](#3-python-environment-uv-or-pip)
  - [4. Configure](#4-configure)
  - [5. Run the services](#5-run-the-services)
  - [6. Open the app](#6-open-the-app)
- [Running models locally (no API key)](#running-models-locally-no-api-key)
- [GPU sharing](#gpu-sharing)
- [Tests](#tests)
- [Ingestion, evaluation and training](#ingestion-evaluation-and-training)
- [Troubleshooting](#troubleshooting)
- [Data, privacy and safety](#data-privacy-and-safety)
- [Documentation](#documentation)

---

## What it does

A driver (or a mechanic) describes the problem the way they naturally would: a photo of the dashboard, ten seconds of
engine sound, a few words in French or English, the vehicle, and — in the workshop profile — OBD-II fault codes and
battery voltages. UnderHood answers with **two outputs**:

| For the driver | For the mechanic |
|---|---|
| An urgency — **STOP**, **SOON** or **MONITOR** — what the lights mean, likely causes in plain words, what to do now, how sure the system is | Ranked hypotheses with evidence ids and support scores, checks to do first, likely parts and labour (OBDex estimates), the manual pages they come from, an annotated photo, a PDF work order |

The answers are grounded in **2,019 manufacturer owner's manuals** (26 brands sold in Tunisia, 101,417 indexed
chunks), a database of **9,533 OBD-II codes** and warning-light rules. Safety-critical decisions are enforced in code
and checked by a separate decision model (LiquidAI d1): a red light always means stop, and the language model can raise
the urgency but never lower it.

<p align="center">
  <img src="assets/screens/01_welcome.png" width="150" alt="Welcome">
  <img src="assets/screens/03_home.png" width="150" alt="Home">
  <img src="assets/screens/09_light_picker.png" width="150" alt="Warning lights">
  <img src="assets/screens/20_result_hero.png" width="150" alt="Driver verdict">
  <img src="assets/screens/24_mech_hypotheses.png" width="150" alt="Mechanic hypotheses">
</p>
<p align="center"><sub>Welcome · Home · Warning-light picker · Driver verdict · Mechanic view (all screens in <code>assets/screens/</code>)</sub></p>

---

## Architecture

Three servers — plus the vector database and a chat LLM endpoint:

```mermaid
flowchart LR
  subgraph S1["Server 1 · mobile app (Expo :8081)"]
    APP["React Native app<br/>phone + web"]
  end
  subgraph S2["Server 2 · backend (FastAPI + LangGraph :8000)"]
    I["1 Intake / Router"] --> V["2a Vision<br/>YOLO11s"]
    I --> A["2b Audio<br/>AST"]
    V --> D["3 Diagnostic (RAG)"]
    A --> D
    D --> C["4 Critic / Safety<br/>rules + d1"]
    C --> W["5 Writer<br/>message + PDF"]
  end
  subgraph S3["Server 3 · retrieval (:8010)"]
    R["hybrid search<br/>bge-m3 + BM25 · re-rank<br/>/dtc · /light"]
  end
  APP -- "multipart + polling" --> I
  D -- "/search" --> R
  R --> Q[("Qdrant :6333<br/>manuals_structure")]
  I -.-> LLM["chat LLM<br/>hosted or local"]
  D -.-> LLM
  W -.-> LLM
  C -.-> DM["LiquidAI d1<br/>hosted · :8020 · off"]
```

| Agent | What it does |
|---|---|
| 1 · Intake / Router | Validates the inputs, resolves the vehicle against the catalogue, extracts the symptoms; asks a question if something essential is missing |
| 2a · Vision | YOLO11s (fine-tuned, 10 warning lights) finds lit lights and measures their colour from the pixels; an optional vision LLM can cross-check |
| 2b · Audio | Audio Spectrogram Transformer (fine-tuned, 9 engine sounds) on up to three 10 s windows |
| 3 · Diagnostic | Rewrites the question in manual vocabulary, retrieves pages of **this car's** manual (vehicle filter, hybrid dense + BM25, re-ranking), fault codes and light rules; ranks hypotheses with evidence ids |
| 4 · Critic / Safety | Hard rules in code (urgency floors, no driving advice under STOP, evidence required), then the d1 decision model checks support, faithfulness and safety |
| 5 · Writer | The driver message in the user's language and the mechanic work order (JSON + PDF) |

Each process owns its own models (the process boundary is the GPU-memory boundary): the retrieval service holds the
embedder and re-ranker, the backend only the small perception models, the decision model runs in its own server.

---

## Repository layout

```
backend/     Agent backend — garage_agent package (graph, agents, perception, critic, PDF), FastAPI on :8000,
             decision_server.py (d1-3B, optional :8020), tests/, run-agent.{sh,ps1}, run-decision.{sh,ps1}
mobile/      Expo app (Android / iOS / web) — the only user interface
retrieval/   Retrieval service (embed_api, :8010), retrieval pipeline, ingestion, evaluation, tests/, run-retrieval.{sh,ps1}
knowledge/   Corpus + catalogue + OBDex + light rules            (not in git — see step 2)
models/      best.pt (YOLO11s) + car-audio-v3-best/ (AST)        (not in git — see step 2)
qdrant/      docker-compose.yml for the vector database (storage/ and snapshots/ stay local)
training/    How the models were trained: audio/ and vision/ notebooks (+ .py exports), own requirements
assets/      UnderHood branding and design screens
scripts/     package_app.py — zips the repo for another PC (refuses if a file looks like an API key)
docs/        PRD, ADRs, retrieval campaign record, handoff notes; issues/ = ticket history
```

---

## Quick start

### 1. Prerequisites

| Tool | Version | Used by |
|---|---|---|
| Python | 3.11 – 3.14 (tested on 3.14) | backend, retrieval |
| [uv](https://docs.astral.sh/uv/) *(recommended)* or pip | latest | Python environment |
| Node.js | 20+ | mobile app |
| Docker | any recent | Qdrant — only if you host the database yourself |
| NVIDIA GPU + CUDA | optional | faster retrieval re-ranking, local LLMs, ingestion |

```bash
git clone https://github.com/mohamedkhayat/5DS-DL.git
cd 5DS-DL
```

### 2. Get the data and the weights

`knowledge/` and `models/` are not versioned (copyrighted manuals, large files). Copy them from the team's shared
drive into the repo root:

```
knowledge/  vehicle_catalog.csv  glossary.json  obdex_generic.min.json.gz  warning_light_rules.json
            units_core.jsonl.gz  warning_lights_kia.units.jsonl.gz        (corpus — only needed to re-ingest)
models/     best.pt              car-audio-v3-best/   (config.json + model.safetensors + preprocessor_config.json)
```

The vector database itself is either an existing Qdrant (e.g. the team's GPU PC over Tailscale) or one you build with
the ingestion script ([below](#ingestion-evaluation-and-training)).

### 3. Python environment (uv or pip)

One environment at the repo root serves the backend and the retrieval service
(`requirements.txt` = `backend/requirements.txt` + `retrieval/requirements.txt`).

**With uv** (same commands on Windows and Linux; uv finds `.venv` in the current folder):

```bash
uv venv .venv --python 3.12
# NVIDIA GPU only — install the CUDA build of torch first:
uv pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
uv pip install -r requirements.txt
```

**With pip** — Linux / macOS:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124   # GPU only (or /whl/cpu)
pip install -r requirements.txt
```

**With pip** — Windows (PowerShell):

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124   # GPU only (or /whl/cpu)
pip install -r requirements.txt
```

> If PowerShell refuses to run scripts: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (once), or start the
> run scripts with `powershell -ExecutionPolicy Bypass -File <script>.ps1`.

**Mobile app** (any OS):

```bash
cd mobile
npm ci
```

### 4. Configure

**Backend** — copy the template and put your values in `backend/.env.local` (git-ignored, read before `.env`):

```bash
cp backend/.env.example backend/.env.local          # Windows: copy backend\.env.example backend\.env.local
```

Hosted models (simplest, needs an [OpenRouter](https://openrouter.ai) key):

```ini
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=inclusionai/ling-3.1-flash
LLM_API_KEY=sk-or-...
DECISION_BACKEND=openrouter
DECISION_MODEL=liquid/d1
DECISION_API_KEY=sk-or-...
RAG_BASE_URL=http://localhost:8010
```

Fully local alternative: see [Running models locally](#running-models-locally-no-api-key). Every setting is
documented in `backend/.env.example`.

**Retrieval** — copy `retrieval/.env.example` to `retrieval/.env`:

```ini
QDRANT_URL=http://localhost:6333     # or the Qdrant PC, e.g. http://100.80.43.34:6333 over Tailscale
GA_COLLECTION=manuals_structure
GA_RERANKER=bge-m3                   # use "none" on a CPU-only machine (re-ranking on CPU is slow)
HF_HUB_OFFLINE=1                     # once the models are in the Hugging Face cache (first run downloads them)
```

**Qdrant** (only if you host it):

```bash
docker compose -f qdrant/docker-compose.yml up -d     # dashboard: http://localhost:6333/dashboard
```

### 5. Run the services

Start them in this order, each in its own terminal: **retrieval → (decision server) → backend → mobile app**.
The scripts use `$PYTHON` if set, otherwise the repo's `.venv`.

| | Linux / macOS | Windows (PowerShell) |
|---|---|---|
| Retrieval :8010 | `./retrieval/run-retrieval.sh` | `.\retrieval\run-retrieval.ps1` |
| Decision server :8020 *(only for `DECISION_BACKEND=http`)* | `./backend/run-decision.sh` | `.\backend\run-decision.ps1` |
| Backend :8000 | `./backend/run-agent.sh` | `.\backend\run-agent.ps1` |
| Mobile app :8081 | `cd mobile && npx expo start --web --port 8081` | same |

Check that everything is up:

```bash
curl http://localhost:8010/health        # embedder (+ re-ranker) resident, collection name
curl http://localhost:8000/api/health    # LLM, retrieval, decision model, YOLO, AST, resident models
```

The retrieval service binds to `127.0.0.1` by default (the manuals stay private); set `HOST=0.0.0.0` to share it on a
LAN or VPN. The backend listens on all interfaces so phones on the same Wi-Fi can reach it.

### 6. Open the app

- **Browser:** <http://localhost:8081>, or `http://<PC LAN IP>:8081` from a phone on the same Wi-Fi.
- **Phone (Expo Go):** scan the QR code printed by `npx expo start`. If the PC has several network adapters, set the
  address Expo advertises first: `REACT_NATIVE_PACKAGER_HOSTNAME=<LAN IP>` (PowerShell:
  `$env:REACT_NATIVE_PACKAGER_HOSTNAME="<LAN IP>"`).
- The app looks for the backend at `http://<host>:8000`; a different address (and an optional `APP_API_KEY`) can be set
  in the app's **Settings** screen.
- **Android / iOS build:** `cd mobile && npx eas-cli build:configure` (once, creates `eas.json`), then
  `npx eas-cli build -p android` (an Expo account is needed).

---

## Running models locally (no API key)

The backend talks to any OpenAI-compatible server, hosted or local, so no OpenRouter key is needed if you serve the
models yourself (e.g. with [Ollama](https://ollama.com), llama.cpp, vLLM). It does **not** switch automatically: point
the settings at the local server. Without any reachable LLM the pipeline still completes with its rule-based fallback
(urgency from the light rules, hypotheses from fault codes), but the answers are much less rich.

```bash
ollama pull hf.co/openbmb/MiniCPM5-2B-GGUF:Q4_K_M          # text agents (~2.5 GB)
```

```ini
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=hf.co/openbmb/MiniCPM5-2B-GGUF:Q4_K_M
LLM_API_KEY=not-needed
LLM_REASONING=off
# optional vision LLM next to YOLO, e.g. openbmb/MiniCPM-V-4.7-1B (GGUF / Ollama / vLLM)
VISION_BACKEND=both
VLM_BASE_URL=http://localhost:11434/v1
VLM_MODEL=<the vision model's tag>
# decision model: local d1-3B in its own server, or hard rules only
DECISION_BACKEND=http                 # with ./backend/run-decision.sh (downloads LiquidAI/d1-3B, 6.2 GB, once)
# DECISION_BACKEND=off
```

Small local models are slower and less reliable at the strict-JSON steps than the hosted ones; every LLM answer is
schema-validated, retried once, and replaced by the deterministic fallback if it is still invalid.

---

## GPU sharing

A GPU can be *available* yet full (a local LLM server, the retrieval models…). Every model therefore takes the GPU only
when enough VRAM is free and otherwise falls back to the CPU instead of crashing; an explicit device always wins.

| Process | Settings | Default | Typical memory |
|---|---|---|---|
| Retrieval | `GA_DEVICE`, `GA_MIN_FREE_MB` | auto, 3000 MB | bge-m3 ≈ 2.3 GB + re-ranker ≈ 1.1 GB |
| Backend (YOLO, AST) | `BACKEND_DEVICE`, `PERCEPTION_MIN_FREE_MB`, `YOLO_DEVICE` | auto, 1024 MB | < 0.5 GB |
| Backend, `DECISION_BACKEND=local` | `DECISION_DEVICE`, `DECISION_MIN_FREE_MB` | auto, 8192 MB | d1-3B ≈ 7 GB (bf16) |
| Decision server | `--device`, `DECISION_MIN_FREE_MB` | auto, 8192 MB | ≈ 7 GB GPU, or ≈ 13 GB RAM on CPU |

`/api/health` lists the models currently loaded in the backend and their device.

---

## Tests

```bash
cd backend   && python -m pytest -q          # 33 tests, offline: no LLM, no retrieval, no decision model needed
cd retrieval && python -m pytest tests -q    # 20 tests, no GPU / Qdrant: tokenizer, 32-bit ids, chunk budget, device
```

---

## Ingestion, evaluation and training

**Build or refresh the collection** (GPU recommended; deterministic point ids make it resumable and idempotent):

```bash
cd retrieval
python ingest_qdrant.py --input ../knowledge/units_core.jsonl.gz ../knowledge/warning_lights_kia.units.jsonl.gz \
       --collection manuals_structure --chunking structure --device cuda --batch 32
```

**Evaluate retrieval** (hit@k, MRR, optional module ablation):

```bash
python evaluate.py --queries test_queries.example.jsonl --collections manuals_structure --k 5 --ablation
```

> The BM25 token ids are 32-bit; the live collection was built with that code (see
> `docs/u02-retrieval-campaign.md`). Re-ingest whenever the tokenizer changes, or index and queries disagree.

**Training** — the notebooks that produced the two perception models, with their own environment:

```bash
python -m venv training/.venv && training/.venv/bin/pip install -r training/requirements.txt   # Windows: training\.venv\Scripts\pip
```

- `training/vision/dashboard_lights_round4_executed.ipynb` — YOLO11s, 10 warning-light classes, round 4
  (validation mAP@50 0.88).
- `training/audio/audio_finetune_v3_simple.ipynb` — AST, 9 engine-sound classes (test accuracy 0.906, macro-F1 0.889).

Copy the resulting weights to `models/best.pt` and `models/car-audio-v3-best/`.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Diagnoses have no manual sources | The retrieval service is down or cannot reach Qdrant: `curl http://localhost:8010/health`, check `QDRANT_URL` |
| Retrieval runs out of memory at start-up | The GPU is busy: it falls back to CPU automatically below `GA_MIN_FREE_MB`; force with `GA_DEVICE=cpu`, use `GA_RERANKER=none` |
| `/api/health` shows the LLM in red | Wrong `LLM_BASE_URL` / model name, or an expired key in `backend/.env.local` |
| The phone cannot reach the backend | Same Wi-Fi, firewall allows port 8000, correct address in the app's Settings |
| Port 8000 already in use | Another server (e.g. `transformers serve`) — change its port, the app expects the backend on 8000 |
| PowerShell blocks `.ps1` scripts | `powershell -ExecutionPolicy Bypass -File backend\run-agent.ps1` |
| First start is slow | The models are downloaded once into the Hugging Face cache; afterwards set `HF_HUB_OFFLINE=1` |

---

## Data, privacy and safety

- **Pre-diagnosis, not a repair decision** — every result says so; only a mechanic can confirm a fault.
- API keys live only in git-ignored files (`backend/.env.local`, `retrieval/.env`); `scripts/package_app.py` refuses to
  build an archive that contains something that looks like a key.
- The owner's manuals are copyrighted and used for private academic work: keep the retrieval service and Qdrant on
  localhost or a private network, never on the public internet.
- Photos and recordings are processed by the local models (YOLO, AST) and stored only in the backend's run folder;
  with hosted models only text is sent to the provider — unless you configure a hosted vision LLM (`VISION_BACKEND=vlm`
  or `both` with a remote `VLM_BASE_URL`), which receives the photo.

---

## Documentation

- [`docs/handoff/PROGRESS.md`](docs/handoff/PROGRESS.md) — status and history of the app
- [`docs/handoff/D1_DECISION_MODEL.md`](docs/handoff/D1_DECISION_MODEL.md) — how the d1 decision model checks the LLM
- [`docs/u02-retrieval-campaign.md`](docs/u02-retrieval-campaign.md) — retrieval fixes and measurements
- [`docs/ADR-0001-one-retrieval-system.md`](docs/ADR-0001-one-retrieval-system.md) — one retrieval system, process = GPU boundary
- [`docs/PRD-garage-augmente-consolidation.md`](docs/PRD-garage-augmente-consolidation.md) — consolidation PRD
- [`backend/.env.example`](backend/.env.example) · [`retrieval/.env.example`](retrieval/.env.example) — every setting

<sub>UnderHood was formerly named Garage Augmenté; the Python package keeps the name <code>garage_agent</code>.
Final project — ESPRIT, coached by Sonia Mesbeh.</sub>
