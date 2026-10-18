# Report — returning the repo to the handoff base (`garage_app`) with PRD improvements folded in

Date: 2026-10-18 · Status: ready-for-agent · Supersedes the U-05→U-07 direction (web UI as product face)

## TL;DR

- The **mobile Expo app (`mobile/`) is the product UI**, and it talks to **`garage/`**
  (`garage_agent.api`, FastAPI + LangGraph, port **8000**) — the handoff backend, copied
  verbatim from `~/Downloads/garage_app_handoff/garage_app/backend` into `garage/` on
  2026-10-18 (commit `fc04db1`).
- The **`backend/` folder is a second, parallel brain** built during U-01→U-06 for the
  UnderHood **web** UI (U-07, parked on branch `u07-underhood-ui`, WIP 5/6). The mobile app
  never uses it. Nothing runs it today.
- The repo is already ~80% at the target state. The work is: **remove the parallel
  `backend/` + `web/`, rename `garage/` → `backend/` (the handoff's original name), port
  three small GPU/quality improvements from the PRD work into the handoff backend, and fix
  the stale README.**
- The PRD work's durable value lives in the **shared stack** (`retrieval/`, Qdrant,
  `models/`, `knowledge/`) which the handoff backend already uses — nothing to port there.

---

## 1. Situation in detail

### 1.1 What each top-level directory is

| Dir | What it is | Used by | Status |
|---|---|---|---|
| `mobile/` | The Expo/React Native app (web + phone). The product UI. | — (it is the UI) | **KEEP — product** |
| `garage/` | Handoff agent backend, verbatim: `garage_agent` package (LangGraph: intake → vision/audio → diagnostic → critic → writer), `decision_server.py` (d1-3B HTTP wrapper), `tests/`, `run-agent.sh`. Port 8000. | The mobile app | **KEEP — product brain (rename to `backend/`)** |
| `backend/` | The PRD-built brain: `car_diag` package + `server.py` (SSE `/diag/run`, `/diag/resume`, `/diag/models`, U-04 model manager, U-06 providers). Port 8011 (not running). | The U-07 web UI only (on branch) | **REMOVE from main (history + branch keep it)** |
| `web/` | Vite web UI. On main: pre-U-07 state; on the `u07-underhood-ui` branch: the new UnderHood UI (WIP 5/6). | Browser | **REMOVE from main (branch keeps it)** |
| `retrieval/` | The shared RAG: `embed_api.py` HTTP service (port **8010**), ingest, evaluate, golden harness. The PRD's defect campaign (U-02) and startup warm-up (U-04) already live here. | Both backends; Qdrant :6333 | **KEEP — shared stack** |
| `qdrant/` | compose + live storage (bind-mounted repo dirs) + snapshots. One collection: `manuals_structure` (101,288 pts). | `retrieval/` | **KEEP — live data, do not move** |
| `models/` | Weights: `best.pt` (YOLO), `car-audio-v3-best` (AST). | `garage/` (and the deleted `backend/`) | **KEEP** |
| `knowledge/` | Corpus (units_*.jsonl.gz), vehicle catalog, OBDex, light rules, docs, provenance. | `retrieval/` ingest | **KEEP — bind-mounted, gitignored** |
| `training/` | Audio/vision training records + its own `.venv`. | Humans | **KEEP** |
| `assets/` | UnderHood branding + 16 design screens (PRD #43). | Both UIs | **KEEP** |
| `docs/`, `issues/` | PRD + U-01…U-07 tickets, ADRs, campaign records. | Humans/agents | **KEEP (history)** |
| `outputs/` | Finished run artifacts (JSON+PDF), gitignored. | — | KEEP (gitignored) |

### 1.2 Which backend does the mobile app use?

`mobile/` → **`garage/` only.**

- `mobile/src/lib/api.ts` is "Client for the agent backend (`backend/garage_agent/api.py`)".
  Its own comment already uses the handoff's `backend/` name.
- `mobile/src/lib/storage.ts`: `defaultApiUrl()` = `http://<host>:8000` — a phone on the
  same Wi-Fi works with zero setup; web build uses `location.hostname`. Optional
  `X-API-Key` (handoff `APP_API_KEY`).
- Endpoints used: `POST /api/diagnoses` (multipart), `GET /api/diagnoses/{id}` (polling —
  the app animates `steps` + `partial` results while the graph runs), `GET
  /api/diagnoses/{id}/report.pdf | photo | spectrogram.png | audio`,
  `GET /api/catalog/makes | models`, `GET /api/health`.

### 1.3 Why do `garage/` and `backend/` both exist?

1. The PRD (`docs/PRD-garage-augmente-consolidation.md`) + issues U-01…U-07 were written
   against the repo's original code. U-01…U-06 rebuilt that code into the "one brain"
   service: `backend/car_diag` + `server.py` (:8011), consumed by the U-07 web UI.
2. The correct product base — the handoff `~/Downloads/garage_app_handoff/garage_app/`
   (whose own layout is **`backend/` + `mobile/`**) — was brought back 2026-10-18 and
   committed as `fc04db1`. It was placed in `garage/` to avoid colliding with the existing
   PRD-built `backend/`.
3. The U-07 web UI was kept on branch `u07-underhood-ui` (`a7d27a4`), so main carries
   both brains at once. The root `README.md` still describes the PRD build ("THE BRAIN —
   car_diag", "THE FACE — React UI") and is stale.

Git state: `main` = `fc04db1`; `u07-underhood-ui` = `a7d27a4` (main minus the last commit —
it contains the complete PRD build, so it is the **safety net** for everything removed
below). No remote configured; all history is local.

### 1.4 What is running (verified 2026-10-18)

| Service | Port | State | Notes |
|---|---|---|---|
| llama-swap (local LLMs) | 8080 | **UP** | holds ~30.3/32.6 GB VRAM — the GPU is shared, not free |
| garage agent (product brain) | 8000 | **UP** (pid 1181727, `uvicorn garage_agent.api:app`) | launched via `garage/run-agent.sh` |
| Qdrant | 6333 | **UP** | live DB, bind-mounted |
| retrieval embed_api | 8010 | **DOWN** | **the garage backend needs it for RAG** — start before smoke-testing |
| decision_server (d1-3B) | 8020 | DOWN | only needed with `DECISION_BACKEND=http` |
| PRD backend service | 8011 | DOWN | to be removed |

Operational note from memory: `retrieval/embed_api.py` can OOM its model load when the GPU
is VRAM-occupied; start it when VRAM is free (U-04 added startup warm-up under a lock so
at least the double-load spike is gone).

### 1.5 Handoff critic configuration — one line conflicts with your decision

`garage/run-agent.sh` currently sets **`DECISION_BACKEND=llm`** — the LLM-emulated critic
you do **not** want. The handoff's `decision.py` supports `http | openrouter | local | llm |
off` with fallback chains; the config default is `http` (decision server on :8020). The
`fc04db1` smoke verification ran with the LLM critic (health showed `d1-llm`). After the
change below, `/api/health` will report the new backend — expected.

---

## 2. Target state

Same architecture and directory structure as the handoff base, plus the shared stack the
handoff depends on:

```
backend/    THE BRAIN — garage_agent package (LangGraph) + decision_server.py + tests + run-agent.sh
            (renamed from garage/; package name garage_agent unchanged)
mobile/     THE FACE — Expo app (web + phone)
retrieval/  THE RETRIEVAL SYSTEM — embed_api :8010 (shared, already PRD-improved)
knowledge/  corpus + catalog + OBDex + light rules (gitignored, bind-mounted)
qdrant/     live DB (bind-mounted)
models/     weights (best.pt, car-audio-v3-best)
training/   training records
assets/     branding + design screens
docs/ issues/   PRD + ticket history
```

Service topology after consolidation (PRD story #38 — to be documented in the README):

```
llama-swap :8080        chat LLMs (qwen3.5-9b-thinking, MiniCPM-V 4.7 1B, …)
Qdrant     :6333        manuals_structure (101,288 pts)
retrieval  :8010        embedder + reranker resident IN ITS OWN PROCESS (PRD: process boundary = residency boundary)
decision   :8020        d1-3B IN ITS OWN PROCESS (device-picked: GPU if VRAM free, else CPU)
garage     :8000        product brain — small perception models (YOLO, AST) in-process, lazy
mobile      (Expo)      the UI
```

---

## 3. Useful code improvements from the PRD version (port list)

Grounded in the PRD user stories. "Source" files are inside the PRD build being removed —
**copy what you need before `git rm`** (or read them from branch `u07-underhood-ui`, which
keeps them forever).

### P1 — VRAM-aware device pick (PRD story #38 / problem "the GPU is shared badly")

The handoff picks devices naively:

- `garage/garage_agent/decision.py::_local_model` — `"cuda" if torch.cuda.is_available() else "cpu"`
- `garage/decision_server.py::load` — same
- `garage/garage_agent/perception/audio_ast.py:34` — same
- `garage/garage_agent/perception/yolo.py:39` — ultralytics auto (grabs the GPU on its own)

On this box llama-swap holds ~30.3/32.6 GB of the 32.6 GB GPU, so a naive cuda pick either
OOMs or squats the last sliver. The PRD build already solved this:

- **Source:** `backend/car_diag/models.py::pick_backend_device(requested, min_free_mb)`
  (~20 lines, pure + torch-guarded) — explicit request wins; auto picks cuda only when the
  GPU is available **and** `min_free_mb` is free; else mps/cpu.

**Port:** one small `pick_device()` helper in `garage_agent` (or `decision_server.py`
imported from a shared spot) + a `MIN_FREE_MB` env (default ≈ 8192 — sized for d1-3B bf16
≈ 7 GB). Wire it into: `decision.py::_local_model`, `decision_server.py::load`,
`audio_ast.py`, and pin YOLO with `m.to(dev)` the way the PRD build does. **This is what
makes `DECISION_BACKEND=http` safe on any VRAM state** — the decision server degrades to
CPU (fp32 ≈ 13 GB RAM / bf16 ≈ 7 GB, slower) instead of OOMing, and the `llm` mode stops
being needed.

### P1 — Critic placement: run-agent.sh `DECISION_BACKEND=llm` → `http`

With P1 in place:

- `garage/run-agent.sh`: change `DECISION_BACKEND=llm` to `http` (or delete the line; the
  config default is already `http`).
- Add a launch path for `decision_server.py --port 8020` (its own script next to
  `run-agent.sh` is fine) and document it in the README.
- One-time cost: `LiquidAI/d1-3B` download (6.2 GB, happens on first load).
- If you later prefer no decision model at all, `DECISION_BACKEND=off` (hard safety rules
  only) is the honest alternative. **Decision needed from you: `http` (recommended) or
  `off`.**

### P2 — `/api/health` reports what is resident (PRD story #17)

Handoff `/api/health` reports availability, not residency. Add which heavy models are
currently loaded in the garage process (d1 when `DECISION_BACKEND=local`, YOLO, AST) and
the device/dtype each sits on. The `decision` section already proxies the decision
server's `/health` (which already reports device/dtype/fake) — extend, don't rebuild.
Source of the pattern: `backend/car_diag/models.py::health()` + `resident()`.

### P2 — Rewrite the stale root README (PRD story #38)

The README still describes the PRD build (`car_diag`, "thin streaming web UI", `:8011`,
web proxy `/diag`). Rewrite to the topology in §2: what each service is, ports, who holds
which model (VRAM budget table), startup order
(llama-swap → Qdrant → retrieval :8010 → decision :8020 → garage :8000 → mobile), and the
"retrieval :8010 must be up or RAG is blind" operational note.

### P3 — Optional small items

- **Unload d1 after the critic step when `DECISION_BACKEND=local`** (story #15, "VLM ⊕
  critic never resident" in the handoff's architecture — note the handoff's VLM is already
  an external HTTP client, `perception/vlm.py`, so the only in-process heavy model is d1;
  a post-run unload is a few lines in `decision.py`). Skip if you go with `http`.
- **Copy the missing handoff artifacts** from `~/Downloads/garage_app_handoff/garage_app/`
  that `fc04db1` did not bring in: `package_app.py` (Expo packaging), `screenshots/`,
  `docs_AGENT_CONTEXT.md`, `docs_prompt.txt`, `PROGRESS.md` → `docs/handoff/`.
- **Housekeeping:** untracked `qa_*.png` + `.playwright-mcp/` at the repo root →
  `outputs/` or `.gitignore`.

### Explicitly NOT porting (and why)

| PRD-build feature | Why not |
|---|---|
| LLM-emulated critic (`decision.py::_llm_emulate`) | You rejected it; `http`/`off` replace its role |
| U-06 model providers + allow-list + per-run overrides | Built for the web UI picker; the mobile app's settings screen (API URL/key/language) already covers operator-level model choice; per-run override has no mobile consumer |
| U-05 SSE service (`/diag/run` stream, `/diag/resume`) | Mobile polls `GET /api/diagnoses/{id}` with live `steps`/`partial` — the handoff contract already works for the app |
| U-04 in-process model manager (eviction machinery) | The handoff achieves the same GPU hygiene more simply: d1 in its own process (decision server), VLM external, retrieval in its own process. Process boundary = residency boundary |
| U-07 web UI | Parked on `u07-underhood-ui`; not deleted anywhere, available when/if wanted |
| Per-role LLM env overrides, `extra_body`/reasoning control, robust JSON, upload validation (413/415), X-API-Key auth, `WARMUP` startup warm-up, runs-on-disk persistence + restart recovery, needs_info/resume, vehicle catalog + `/api/catalog/*` | **Already in the handoff base** — nothing to port |
| U-02 retrieval defect campaign, U-04 retrieval warm-up, U-01 single-collection decision | Already in the shared `retrieval/` + Qdrant state — the handoff backend benefits automatically via :8010 |

---

## 4. Migration plan (for the implementing agent)

Work on a branch `handoff-base` from `main`. One commit per step. Rollback = revert the
commits; `u07-underhood-ui` retains the entire PRD build regardless.

**Hard rules**

- Agent tooling may **not** touch `.env` files (CC safety net blocks them) — steps 2–3 are
  **operator steps**; the agent writes them into a one-page runbook the user executes.
- Do not kill or restart llama-swap (:8080) or Qdrant (:6333); do not move/delete
  `qdrant/storage`, `knowledge/`, `models/` (bind-mounted live data).
- The root `.venv` is shared by everything (garage runs from it via `run-agent.sh`) —
  don't touch it.
- Start `retrieval/` (`PYTHONPATH=retrieval .venv/bin/python -m uvicorn embed_api:app
  --host 0.0.0.0 --port 8010` from the repo root) before any smoke test; the garage backend
  needs :8010 for RAG.

**Steps**

1. **Snapshot state:** `ss -ltnp` (ports 8000/8010/6333/8080/8020), confirm garage pid,
   `git status`. Housekeeping: move `qa_*.png`, `.playwright-mcp/` out of the root
   (→ `outputs/` or `.gitignore`). Commit.
2. **OPERATOR:** move `backend/.env` (untracked, gitignored) to `backend/.env.bak-prd` —
   and check whether it holds any key the garage backend should have (the handoff reads
   `garage/.env` / `garage/.env.local`; `run-agent.sh` resolves the llama-swap key from
   the live service's environment). **Trap:** after step 4's rename, the garage backend's
   `_load_dotenv` reads `backend/.env` — the old PRD env defines the *same* variable names
   (`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, …) and would silently reconfigure the
   product brain. Also archive `backend/model_defaults.json` (U-06 web-only file).
3. **Remove the PRD face:** `git rm -r web`. Commit.
4. **Rename to the handoff layout:** `git mv garage backend`. Fix `.gitignore`
   (`garage/runs/`, `garage/.env` → `backend/runs/`, `backend/.env` — the latter pattern
   already exists). No other code changes: `run-agent.sh` does `cd "$(dirname "$0")"` and
   runs the `garage_agent` **package** (name unchanged), and `mobile/src/lib/api.ts`
   already documents `backend/garage_agent/api.py`. Commit.
5. **Remove the PRD brain:** `git rm -r backend/car_diag backend/server.py backend/tests
   backend/pyrightconfig.json backend/requirements.txt …` — i.e. everything the PRD build
   added inside `backend/`, leaving the just-moved handoff tree. (If step 4's `git mv`
   already made this clean, verify with `git status` that only handoff files remain.)
   Commit. The removed code stays reachable via `main` history and the `u07` branch.
6. **Port P1 device pick** into `backend/garage_agent` (+ `decision_server.py`), with a
   small unit test of the pure pick function (torch mocked) in `backend/tests`. TDD:
   red → green, per repo rules.
7. **Port P1 critic placement:** `run-agent.sh` `DECISION_BACKEND` per your decision
   (`http` or `off`); add the decision-server launch script.
8. **Port P2 health residency** + **P2 README rewrite** (§2 topology, startup order,
   VRAM budget table, "retrieval must be up" note).
9. **P3 items** if wanted: d1 post-run unload (only if `local` is chosen), copy missing
   handoff artifacts to `docs/handoff/`.
10. **Verify (definition of done):**
    - `pytest` green in `backend/` (handoff tests + the new device-pick test).
    - Restart the garage service via the updated `run-agent.sh`; `/api/health` ok with the
      expected `decision` backend line.
    - Smoke diagnosis (`POST /api/diagnose` with a photo or text): job done, urgency set,
      hypotheses with citations, 2-page PDF — same bar as the `fc04db1` verification
      (job done, urgency=soon, 3 hypotheses, 2-page PDF).
    - Mobile app (web build): `Connecté · v0.1.0`, all services green (LLM qwen3.5-9b-
      thinking, RAG, decision, YOLO, AST).
    - `git status` clean; tree matches §2.
11. Merge `handoff-base` into `main`. Keep `u07-underhood-ui` parked.

**Risks**

- The `.env` trap (step 2) is the only real breakage risk; everything else is git-reversible.
- `retrieval` :8010 model-load OOM when VRAM is occupied (known, daily log 2026-10-18) —
  start it when VRAM is free; it is already lock-protected against double-load.
- d1-3B on CPU is slow (first decision batch after a cold load: minutes-scale is possible)
  — acceptable if it only runs once per diagnosis; if not, `off` is the fallback.
- `fc04db1` verified the stack with `DECISION_BACKEND=llm`; the health output and the
  critic's behaviour change when you switch — re-verify, don't assume.

---

## 5. Open decisions (user)

1. **Critic mode:** `DECISION_BACKEND=http` + decision server on :8020 (recommended —
   real d1-3B, process-isolated, CPU-safe with the P1 pick) or `off` (hard rules only)?
2. **Naming fidelity:** keep the handoff's `backend/` name (recommended — matches the
   handoff and the mobile app's own comments) vs keep `garage/` (one less rename). Package
   name stays `garage_agent` either way.
3. **`u07-underhood-ui` branch:** keep parked indefinitely? (It is the only copy of the
   U-07 web UI and the safety net for the removed PRD build.)
