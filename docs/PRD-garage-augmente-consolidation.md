# PRD — UnderHood (ex Garage Augmenté): one RAG, one brain, sane GPU

Status: ready-for-agent · Date: 2026-10-17 · Repo: `DS5_DL` (not a git repo, no issue tracker — this file is the ticket)

## Problem Statement

From the point of view of the person running and using UnderHood (formerly Garage Augmenté):

1. **Two retrieval systems exist, and one of them does nothing.** The product ships a handoff
   RAG (the modular pipeline over the 2,019-manual corpus, live in Qdrant) and a second, smaller
   RAG inside the diagnostic app (its own `car_manuals` collection, fed from a `data/docs/`
   folder). The second one has **no corpus (0 files) and no collection in the live database** —
   its only consumer, the interactive CLI, silently degrades to "no evidence retrieved". The
   maintainer cannot tell from the code which retrieval is the real one.
2. **The multi-agent brain is not wired to the product.** The web UI re-implements the whole
   diagnostic pipeline in the browser (perceive → rewrite → search → diagnose), calling the
   retrieval API and the LLM directly. The LangGraph agent graph — the richer system, with
   structured hypotheses, the d1-3B critic, hard safety rules and the writer's dual-registry
   report — is reachable only through a CLI the user no longer wants. The UI never benefits from
   the critic or the writer.
3. **Model serving is rigid and partly dead.** The chat model is hard-coded in the UI; the
   backend's default LLM endpoint points at a port where nothing listens and its default model
   name is not one the local server serves. There is no way to say "use this hosted VLM/LLM at
   this base URL with this key and model" or "run a small local VLM (e.g. `openbmb/MiniCPM-V-4.7-1B`)"
   without editing code. A UI comment even claims the local 9B model has no vision capability,
   which is contradicted by its own start script (it loads a vision projection, `--mmproj`).
4. **The GPU is shared badly.** Models load lazily and are never unloaded: the critic (d1-3B)
   and a VLM can both sit resident at the same time; the retrieval API has no lock, so two
   concurrent first-requests load its embedder **and** reranker twice (~2.5 GB per copy — ~5 GB resident when it happens); and
   the standalone perception service loads its copy of the audio/vision models in yet another
   process.
5. **Small retrieval-quality defects are documented and (partly) real.** The handoff's BM25
   tokeniser folds forms inconsistently, hashes token IDs into 31 bits (birthday collisions),
   the ingestion final count can lag the true value, and the longest pages can be silently
   truncated because the token budget counts the page body but not the header that is embedded
   in front of it.

## Solution

From the user's perspective, after this work:

- **One retrieval system.** Everything — the UI and the diagnostic agent — retrieves from the
  single live collection through the single modular RAG. The dead second RAG and its corpus
  layout are gone. Retrieval behaviour is unchanged for the good parts (hybrid dense+sparse,
  glossary expansion, DTC and light lookups, vehicle filter relaxation, cross-encoder rerank).
- **One brain, backend-only.** The agent graph is the only diagnostic engine. It is served as a
  backend service; the web UI becomes a thin client that uploads inputs, streams the pipeline's
  progress (perception → retrieval → hypotheses → critic → report), answers the intake's
  missing-information question when it is asked, and renders the final pre-diagnosis (client
  summary + mechanic work order + PDF). The CLI is removed.
- **Model choice is a setting, not code.** The operator picks per role (text LLM, VLM) either a
  **hosted** provider (base URL + API key + model name, any OpenAI-compatible server) or a
  **local** one (llama-swap / llama.cpp — including a small local VLM such as
  `openbmb/MiniCPM-V-4.7-1B`, or the already-registered 9B model which *does* have vision).
  The UI offers a model picker backed by the backend's allow-list; the backend validates
  overrides.
- **GPU residency is a policy, not an accident.** A single model manager owns load/unload of
  the heavy in-process models with one rule: the VLM and the critic are never resident at the
  same time — loading one evicts the other. Small perception models stay resident. The
  retrieval API warms up at startup under a lock, so no first-request spike and no double load.
- **The retrieval defects are fixed or explicitly re-characterised**, each measured before and
  after, with at most one bundled re-ingestion of the corpus.

## User Stories

1. As a garage operator, I want one retrieval code path in the repository so that I know exactly which RAG the product uses and I stop maintaining dead code.
2. As a garage operator, I want the diagnostic app's old private corpus layout (`data/docs/<make>/<system>`) removed so I don't believe a second knowledge base exists.
3. As a car owner using the web app, I want my diagnosis to go through the critic and safety rules, so that red-light and unsupported-claim cases are always escalated correctly, not only when someone runs the CLI.
4. As a car owner, I want a written pre-diagnosis (client summary + mechanic work order) with a PDF I can take to the workshop, produced by the same pipeline the mechanic sees.
5. As a car owner, I want the app to ask me for the missing vehicle or symptom information in the chat when intake finds it missing, instead of the run failing or guessing.
6. As a car owner, I want to see the pipeline progress step by step (perception, retrieval, hypotheses, safety check, report) while I wait, so I know it is working and where it is.
7. As a car owner, I want the evidence cards to carry page-level citations (manual, page, section) from the actual manual corpus, so I can verify what the app is basing the diagnosis on.
8. As a car owner, I want DTC codes I mention to be resolved with the full OBDex record (causes, symptoms, repair estimate), not just a decoded family label.
9. As a garage operator, I want to choose the text LLM by providing a base URL, an API key and a model name (hosted or local), so I can switch providers without code changes.
10. As a garage operator, I want to choose the VLM the same way, so the vision branch can run against whatever model is best/cheapest at the moment.
11. As a garage operator, I want to register a small local VLM such as `openbmb/MiniCPM-V-4.7-1B` (GGUF + mmproj) in my local model server and have the system use it, so vision works with minimal GPU/latency cost.
12. As a garage operator, I want the UI to show a model picker populated from the backend's configured allow-list, so users can override per conversation without editing environment files.
13. As a garage operator, I want the backend to reject unknown model overrides with a clear error, so a typo in the picker cannot silently break a diagnosis.
14. As a garage operator, I want the local 9B model to be documented and treated as vision-capable (it loads a vision projection), so I can use it as a local VLM without editing code comments that claim the opposite.
15. As a garage operator, I want the VLM and the d1 critic to never be loaded on the GPU at the same time, so the stack fits in the available VRAM and one does not OOM the other.
16. As a garage operator, I want model loading to be lazy (nothing heavy is loaded until first use) so that starting the backend is fast and cheap.
17. As a garage operator, I want the backend's `/health` to report which heavy models are currently resident, so I can debug VRAM pressure.
18. As a garage operator, I want the retrieval API to warm its models at startup under a lock, so the first real request does not pay the load cost and concurrent first requests cannot double-load (~2.5 GB per extra copy).
19. As a garage operator, I want the perception endpoints (audio, image) served by the diagnostic backend itself, so I run one fewer service and one fewer copy of the perception models.
20. As a car owner, I want my dashboard photo and engine clip uploaded to one endpoint as part of the diagnosis request, instead of separate perception calls the UI has to orchestrate.
21. As a car owner, I want the vision branch to remain the fast YOLO detector by default (structured boxes, measured red/amber colour) with the VLM as an optional cross-check, so speed and determinism are preserved by default.
22. As a developer, I want the agent graph to have no CLI entry point and to be invoked only through the backend service, so there is exactly one way to run a diagnosis.
23. As a developer, I want the browser to stop containing the rewrite and diagnosis prompts and pipeline logic, so prompt changes happen in one place (the graph's agents) and reach the product automatically.
24. As a developer, I want a small pytest suite around the pure retrieval functions (tokenisation, token-ID hashing) so the token-space fixes get regression coverage.
25. As a developer, I want the golden-query evaluation harness (hit@k / MRR per pipeline configuration) extended with the regression cases for the tokenisation fixes and run before/after the re-ingestion, so retrieval quality is measured, not assumed.
26. As a developer, I want the token-ID hash to use the full 32-bit space that Qdrant's sparse indices support, so birthday collisions drop to near zero.
27. As a developer, I want the ingestion script to wait for the final upserts to land before reporting the collection point count, so "done: N points" is true.
28. As a developer, I want the ingestion token budget to account for the header that is embedded in front of each chunk, so no page is silently truncated past the embedding model's window.
29. As a developer, I want to know, before re-ingesting, how many existing points are actually affected by the truncation, so the re-ingestion is justified by evidence.
30. As a developer, I want the REVIEW.md claims about the tokeniser corrected where the code already behaves correctly, so the bug ledger is trustworthy.
31. As a garage operator, I want the ~2.6 GB of duplicate model weights (non-best audio checkpoint, zip copy, duplicate copy) removed with the copy the code actually reads kept, so the machine is not carrying dead weight.
32. As a garage operator, I want the A/B-loser collection to be droppable once the comparison numbers are archived, so Qdrant RAM and disk stop paying for an experiment.
33. As a car owner, I want my conversation's model override (if any) to apply to every LLM call of that diagnosis (rewrite, hypotheses, writer), so I am not mixing model generations mid-run.
34. As a garage operator, I want the intake's missing-information interrupt to be resumable from the UI without restarting the whole run, so a missing model year does not throw away the perception work already done.
35. As a developer, I want the backend service contract (request shape, stream event types, interrupt/resume protocol) documented as part of this PRD, so the UI and the backend can be built and tested against the same seam.
36. As a car owner, I want the urgency banner (STOP / SOON / MONITOR) to come from the critic's calibrated decision plus the hard rules, not from client-side heuristics, so the safety behaviour is identical everywhere.
37. As a developer, I want the writer's report to embed the OBDex DTC records fetched from the retrieval service, so the work order cites the same DTC knowledge the search results cite.
38. As a garage operator, I want the service topology (ports, processes, who holds which models) documented as before/after, so I can operate the stack and reason about VRAM.
39. As a maintainer, I want the repository to separate the product (backend package + web app + weights), the knowledge base (corpus + retrieval), and the training material (datasets, notebooks, checkpoints) into distinct areas, so that no dead or training-time artifact sits inside the product tree.
40. As a car owner, I want the model picker to offer both a per-conversation override and a persisted default (the default applies to new conversations until changed), so I am not re-selecting the model every time.
41. As a car owner, I want to download the generated PDF report from the UI, so I can keep or print the pre-diagnosis.
42. As a garage operator, I want the A/B-experiment collection dropped from Qdrant (decision + point count recorded), so the live database stops paying RAM and disk for a finished experiment.
43. As a car owner, I want the app branded UnderHood with the provided icons and following the design screens in `assets/`, so the product matches its identity and the approved design.
44. As a mechanic, I want to enter OBD measurements (battery voltage, engine off / running) and have them considered in the diagnosis, so the work order reflects what my multimeter says.

## Implementation Decisions

### A. One retrieval system (deletion test applied)

- The **handoff retrieval system is the one that stays**: the ingestion script, the retrieval
  module (glossary expansion → DTC/light structured lookups → hybrid dense+sparse search with
  vehicle filter relaxation → cross-encoder rerank) and its HTTP retrieval service. It is the
  **deep** module here: its interface (one `search` call, one collection) is far simpler than
  what it hides (five swappable modules, two vector legs, a relaxation ladder). Deleting it would
  scatter that complexity across every caller; deleting the alternative concentrates it.
- The **app-local RAG is deleted** (its ingestion script and its in-process retriever), together
  with the `car_manuals` collection default and the `data/docs/<make|all>/<system>/` corpus
  layout. It has no corpus, no collection, and no consumer after the CLI is removed. Its two
  advantages over the handoff system (a `system` payload filter; a character-based splitter) are
  not load-bearing: the manual corpus has no `system` metadata axis to filter on, and the
  structure chunking is the production collection — operator decision 2026-10-17: use
  `manuals_structure` only (the recursive A/B comparison was never recorded, so no measured
  winner is claimed).
- The **diagnostic agent retrieves over HTTP** from the handoff retrieval service using the
  existing `/search` contract (plus `/dtc` and `/light`). No new corpus, no new collection, no
  new embedding or reranker models in the diagnostic process. The agent's reformulation output
  keeps its `systems` list (it still shapes the query text and the report), but `systems` no
  longer drives a Qdrant filter — the corpus simply has no such axis. Where a system maps
  cleanly to a corpus `doc_type` (e.g. light-related queries → `warning_light`), the agent may
  pass it; otherwise the query text carries the system and hybrid search + rerank do the rest.
- **Evidence carries the citation payload.** The agent's evidence objects gain the handoff
  service's citation fields (manual source, page, section path, doc types) so the UI can render
  page-level citations and the writer can cite them in the work order.
- The **OBDex record becomes the single DTC knowledge source.** The agent keeps the small pure
  structural decoder (letter/generic/subsystem — it is a pure function and stays), but the
  report embeds the full OBDex record (title, causes, symptoms, repair estimate) fetched from
  the retrieval service, replacing the bare family labels.

### B. The graph as the only backend; the UI becomes a thin client

- A **new backend service** (FastAPI) wraps the agent graph. It **reuses the port 8011 freed by
  deleting the standalone perception service**; the web proxy prefix for it is `/diag` (replacing
  the old `/media`, `/api` and `/llm` proxy entries — the thin client talks only to the
  backend). Its public interface is one diagnosis endpoint plus supporting
  endpoints:
  - `POST /diag/run` — multipart: free text, optional dashboard image, optional audio clip,
    vehicle free-text, DTC codes, optional audio context (idle/start-up/braking), optional
    measurements (engine-off / running battery voltage), language, optional per-request
    model overrides. Returns an
    **SSE stream** of node state updates (intake → vision/audio → diagnostic → critic → writer)
    followed by a final `report` event (client summary, mechanic work order, urgency, safety
    flags, uncertainty, report id).
  - `GET /diag/reports/{id}.pdf` — **PDF download endpoint**: the writer stores the PDF on disk
    and the report event carries only its id; the UI fetches the bytes on demand. (The rejected
    alternative, base64-inline in the stream event, embeds the whole PDF in every payload and
    holds it in memory — no benefit over a download.)
  - `GET /diag/models` — the configured allow-list (role → model name) plus the current default,
    for the UI picker.
  - `POST /diag/models/default` — set the **persisted default** model (backend-owned settings
    file); new conversations use it, and a per-conversation override from the picker still wins
    for that conversation only.
  - `GET /diag/health` — liveness plus **which heavy models are currently resident**.
  - Interrupt handling: when intake's `interrupt()` fires, the stream emits an `interrupt`
    event with the question and the missing list; the client posts the answer back
    (`POST /diag/resume` with the run id) and the same stream continues. The graph keeps its
    checkpointer so perception work is not re-run after a resume.
- **The CLI entry point is deleted.** The graph stays exactly as the engine; the service is the
  only caller. One way to run a diagnosis = the deletion-test outcome for the whole agent layer.
- **The standalone perception service is deleted.** Its two endpoints (audio, image) fold into
  the backend's intake: the perception nodes already live in the graph and the backend process
  owns the perception models. One fewer service, one fewer resident copy of the audio/vision
  models. The UI's perception upload calls are replaced by the single multipart `/diag/run`.
- **The browser loses the pipeline.** The client-side rewrite and diagnose prompts and the
  client orchestration (perceive → rewrite → search → diagnose phases) are removed from the web
  app; the UI renders what the stream emits: progress steps, evidence cards (with citations),
  DTC cards (from OBDex records), the urgency banner (from the critic), and the final report
  (client + mechanic + PDF download). The client-side mojibake display fix stays in the client
  (it is a rendering concern for the corpus's double-encoding; moving it server-side is a
  follow-up, not this PRD).
- The **VLM branch remains opt-in** (`VISION_BACKEND=yolo|vlm`, default `yolo`): YOLO stays the
  primary structured detector (boxes, measured colour, system tags); the VLM is the optional
  cross-check. This preserves today's fast, deterministic vision path and makes the VLM a
  capability the operator switches on.
- **UnderHood branding, minimal UI diff (2026-10-17).** The product is now named **UnderHood**
  (formerly "Garage Augmenté"). Branding and 16 design screens live in `assets/` at the repo
  root: **`underhood_emblem.png` is the logo** (the lockup/wordmark PNGs are its light/dark
  text variants), plus `bg_*.png` backgrounds and the screens in `screens/`/`phones/`. They are
  the source of truth for the target look: dark theme, cyan/purple glow, mobile-first; flow:
  welcome (driver / mechanic persona) → home → 5-step wizard (vehicle → symptoms/DTCs →
  lights/photo → sound → review) → result (urgency hero, For you / Mechanic tabs, work order).
  The UI change is minimal by rule: reuse the existing component structure (cards, badges,
  urgency banner, DTC/result cards) and the Tailwind setup; change only what the design and the
  backend-only contract require — the wizard flow, stream rendering, the inline interrupt
  question, evidence citations, OBDex DTC cards, critic-driven urgency banner, model picker,
  PDF download, rebrand. No new features beyond the design screens: the wizard's
  "measurements" become one optional structured field on `POST /diag/run` (engine off /
  running battery voltage, fed into the observations) — no other new backend fields or
  endpoints. KNOWN gap: the 26-brand grid has no brand-logo assets in `assets/` — the UI
  slice decides (text badges vs sourced logos).

### C. Model providers: hosted or local, selectable

- One **provider** concept, two roles: `llm` (rewrite / hypotheses / writer) and `vlm`
  (vision cross-check). A provider is `(base_url, api_key, model, capabilities)`, where
  `capabilities` includes `vision`. Any OpenAI-compatible server qualifies (vLLM, Ollama,
  llama.cpp, llama-swap, a hosted API).
- **Configuration surface:** environment variables on the backend (the existing
  `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL` and `VLM_BASE_URL/VLM_MODEL` are kept and given defaults
  that are actually served), plus a per-request override from the UI, validated against the
  backend's allow-list (unknown model → 4xx with the allowed list, not a silent fallback).
- **Hosted:** the operator points the role at any hosted OpenAI-compatible endpoint
  (base URL + key + model name). Nothing else changes — the client is already
  OpenAI-compatible.
- **Local:** the operator registers the model in the local model server (llama-swap) — a
  `models:` entry + a start script. Concretely:
  - `openbmb/MiniCPM-V-4.7-1B` (small local VLM): GGUF + its mmproj served by a start script in
    the existing `~/scripts/` pattern, registered in llama-swap, then selected as the `vlm`
    role's model.
  - The already-registered `qwen3.5-9b-thinking` **is vision-capable** (its start script loads
    `--mmproj`); it can serve as the local VLM today. The stale UI comment claiming the
    opposite is corrected as part of this work.
- The **text LLM default** is changed from the dead default (a port with no listener, a model
  name the local server does not serve) to the actually-served local model, and remains fully
  overridable.
- Model overrides apply to **all LLM calls of one run** (intake extraction, reformulation,
  hypotheses, writer), never mixed mid-run.

### D. Model manager: lazy load, VLM ⊕ critic

- A single **model manager module** in the diagnostic package owns the lifecycle of heavy
  in-process models: device/dtype selection, lazy load on first use, explicit unload, and the
  residency policy. Its interface is the set of handles the agents already need (critic judge,
  VLM, audio, yolo) — each call returns a ready handle; the implementation hides load/evict.
- **Residency policy (the user's rule):** the VLM and the critic (d1) are **never resident at
  the same time**. Loading one evicts the other (model released + CUDA cache cleared), in the
  manager, in one place. Agents never manage torch state themselves.
- **Adapters behind the handles:**
  - VLM handle — **v1 is the `external` adapter only**: HTTP to the configured provider
    (llama-swap or llama.cpp, hosted or local). The local VLM is a *separately served process*
    (its own VRAM, managed by the model server's own swap/stop tooling), so it never competes
    with anything inside the backend process. A second, `in-process` adapter (loading a VLM's
    weights inside the backend via transformers) is a **documented future slot, not built now**:
    it would be needed only if serving the VLM externally proves inconvenient, and *that* is the
    case where the eviction policy below must actually evict.
  - Critic handle: `in-process` adapter (d1's decision API is not OpenAI-compatible, so it
    stays in-process) and the existing lexical fallback adapter (machine without d1). **d1 is
    the only heavy model resident in the backend process in v1.**
  - Audio/YOLO handles: same interface, no eviction needed (small), but loaded through the same
    seam so the policy is central and testable.
- **Why the eviction policy is still specced:** the manager's residency rule (VLM and critic
  never resident at once) is implemented as *policy in the manager*, exercised by tests with
  fake handles, so that the day an in-process VLM adapter is added the rule is already in place
  and cannot be forgotten. In v1 with an external VLM the policy is trivially satisfied.
- **Why not serve the critic externally:** d1 exposes a packed decision API (calibrated yes/no
  with probabilities) that no OpenAI-compatible server speaks; wrapping it would be a new
  service for no residency gain over the manager's eviction.
- **Process boundary = residency boundary.** The retrieval service keeps its embedder +
  reranker in its own process (no change); the diagnostic process owns perception + (VLM ⊕
  critic). Importing the retrieval models into the diagnostic process is explicitly rejected:
  it would put four model families on one GPU with no policy.
- The retrieval service's lazy state gets a **lock + double-checked init** and a **startup
  warm-up** (load at startup, not at first request) — this is the fix for the double-load
  spike (~2.5 GB per extra copy; see E4).

### E. Retrieval defect fixes (each verified against the code, 2026-10-17)

Verification results first — the documented bug list is partly wrong, and the PRD corrects the
record:

- **E1 (documented: "niveaux → nivea") — REFUTED for the headline case.** The tokeniser's
  `aux` rule strips the trailing `x`, so `niveaux → niveau`, `bateaux → bateau` (measured).
  The residual effect is rare and minor (`vitraux → vitrau`). **Decision: no change to the rule;
  correct the REVIEW.md entry.** No re-ingestion needed.
- **E2 (documented: "gros → gro") — REFUTED as written** (`gros` is 4 characters; the rule
  only fires above 4). The real, low-impact class: French words whose base form ends in `s`
  get depluralised (`chassis → chassi`, `tapis → tapi`). Because index and query apply the same
  transform, identical-surface matching survives; the damage is occasional cross-form merging.
  **Decision: a small exception list of -s-ending technical terms, applied at both index and
  query time. Requires re-ingestion → batched with E3/E5 (one corpus pass).** If the
  measurement in E5 shows no re-ingestion is happening anyway, E2 ships as code + tests without
  re-applying (self-consistent until then).
- **E3 (31-bit token IDs) — CONFIRMED.** `tid()` masks to 31 bits; a 150k-token synthetic space
  measured 7 collisions. Qdrant's sparse indices are 32-bit unsigned. **Fix: use the full
  32-bit space** (strictly more room, nothing else changes). Stored sparse vectors make this a
  re-ingestion item → batched into the single corpus pass. Impact while unfixed is small (the
  dense leg and the reranker filter most spurious matches), so batching is safe.
- **E4 (retrieval-service state not thread-safe) — CONFIRMED.** The lazy `state()` has no lock;
  two concurrent first-requests both build client + embedder + reranker. **Fix: module-level
  lock with double-checked init, plus a startup warm-up** (models load during service start, so
  the first request is fast and the spike cannot happen). No re-ingestion.
- **E5a (final count lag) — CONFIRMED.** The last upsert batch uses `wait=False`, then the
  script immediately reads the collection count. **Fix: the final flush waits (or polls the
  count until stable, bounded)** before reporting. No re-ingestion.
- **E5b (silent tail truncation) — CONFIRMED.** Chunking budgets the page body (≤ 1000 tokens)
  but embeds `header + "\n" + chunk`; with long headers the combined string exceeds the
  embedder's 1024-token window and the tail is truncated silently. **Fix: budget the embedded
  string** — reserve the header's token count (headers are ≤ 300 chars) and split when
  `header + chunk > window − margin`. Before re-ingesting, **measure how many existing points
  are affected** (corpus scan: pages whose body tokens + header tokens exceed the budget); the
  measurement decides whether the re-ingestion batch is worth it at all.
- **Re-ingestion strategy:** at most **one** full re-ingestion of the primary collection,
  bundling E2 + E3 + E5b. Point IDs are deterministic (uuid5 of unit id + chunking + index), so
  a re-ingestion is idempotent and the service can keep serving during it (new points replace
  old by ID). The A/B collection is only re-ingested if it survives the archival decision (see
  F). All token-space changes (E2, E3) are released together so index and query can never
  disagree.

### F. Redundant assets: keep / delete (inventory)

Delete (verified dead or duplicate):

| Item | Size | Why it goes |
|---|---|---|
| App-local RAG (ingest + retriever) + `car_manuals` default + `data/docs/` layout | 0 files | no corpus, no collection, no consumer after CLI removal (A) |
| CLI entry point (`run.py` and its docstring usage) | — | the backend service is the only caller (B) |
| Standalone perception service (`media_api.py`) | — | perception moves into the backend service (B) |
| Client-side pipeline: rewrite/diagnose prompts + UI orchestration phases | — | the graph is the pipeline (B) |
| Non-best audio checkpoint (old training run) | ~2.0 GB | the app uses the best model |
| Zip copy of the unzipped best audio model | ~308 MB | duplicate of the directory the code reads |
| Duplicate best audio model (outside the path the code reads) | ~329 MB | keep the one the code reads |
| Dev screenshots inside the repo (~5 PNGs) | ~0.7 MB | dev-time clutter |
| QA residue + tool caches (`.playwright-mcp/`, `__pycache__/`, `.ruff_cache/`, `.pi/` session dirs, stale `.pyc` of a module that no longer exists) | ~0.9 MB | regenerable / session residue |
| Empty `rag/data/` directory tree | 8 KB | the corpus layout it held is deleted (A) |
| Stale todo list (asks for a prompt library) | — | obsolete — its request is logged as the post-refactor second addition (Out of Scope); the prompts themselves already exist in the graph's agents |
| Retrieval-only venv (`ingestion_code/handoff/.venv`) | ~4.7 GB | its dependency set is a verified subset of the product venv — three venvs become two (H) |

Keep:

| Item | Why |
|---|---|
| Retrieval evaluation harness + example query set | the retrieval test seam (Testing Decisions) |
| Query demo script + ablation tooling | small, used for retrieval experiments |
| `documents.jsonl`, `stats.json`, checksums, OBDex license | provenance/audit, tiny |
| Full-corpus units file (superset) | documented recall fallback — move off-machine if disk is tight |
| Vehicle catalog, glossary, light rules, OBDex | the live structured knowledge (all in use) |
| Best audio model at the path the code reads + YOLO weights | the live perception weights (single copy each) |
| Design-origin prompt document (the intake→…→writer spec the graph was built from) | history/provenance — moved to `docs/origin/`, not deleted (H) |
| Product venv (becomes the root `.venv/`) | the single product venv: backend + web + retrieval (verified superset of the retrieval deps) |
| Training venv (8.3 GB, incl. 1.9 GB of TensorFlow nothing here uses) | moves to `training/.venv/`; slimmable by ~2 GB if TensorFlow is confirmed unused |
| Raw audio dataset (training input; model is already trained) | training material — moves with the training tree to `training/audio/` (H); 181 MB, archive off-machine later if disk is tight |

Resolved by the operator (2026-10-17):

| Item | Decision |
|---|---|
| A/B-loser collection (recursive chunking) | **use `manuals_structure` only (operator); record the decision + point count, then drop the collection** via the Qdrant API — no comparison numbers were ever recorded (the HANDOFF.md checklist row is blank). The storage it lives in is a bind-mounted repo dir, not an external volume (see H) |
| Kia light icons folder (no code loads it) | wire 2-3 of them into the VLM few-shot prompt as real image examples; archive the rest |
| In-process VLM support | **not built now.** The local VLM is served externally (llama-swap/llama.cpp process); the in-process adapter remains a documented future slot in the model manager |
| Backend port | reuse the freed **8011**; proxy prefix `/diag` replaces `/media` |
| Model picker | **both** a persisted default and a per-conversation override |
| PDF delivery | **download endpoint** (`GET /diag/reports/{id}.pdf`) |

### G. Service topology (before → after)

| | Before | After |
|---|---|---|
| Retrieval service :8010 | embedder + reranker resident, unlocked lazy init | unchanged models; lock + startup warm-up (E4) |
| Perception service :8011 | YOLO + AST resident (separate process) | **removed**; perception runs in the backend |
| Backend service (new, reuses freed :8011) | — | graph engine + perception + model manager: YOLO + AST resident (small); critic d1 lazy in-process (the only heavy resident); VLM external (separate server process) |
| Model server :8080 | llama-swap (LLM/VLM serving) | unchanged; gains optional MiniCPM-V registration (C) — the local VLM, when used, lives here, not in the backend |
| Qdrant :6333 | 2 collections | 1 collection (A/B dropped per the operator decision, F); storage + compose move to `qdrant/` (H) |
| Python venvs | 3 (root 8.3 GB training + product 676 MB + retrieval 4.7 GB) | **2** (root `.venv/` product + `training/.venv/`); the retrieval-only venv is deleted (H) |
| Web UI :5173 | orchestrates the pipeline in the browser | thin client, UnderHood design (assets/): wizard, stream, render, model picker |
| CLI | `run.py` | **removed** |

VRAM budget (after, worst case with the critic resident): model server ~10-12 GB (9B-class)
+ retrieval ~2.5 GB (embedder + reranker, fp16) + backend ~7 GB (d1-3B bf16 + AST + YOLO).
An in-process VLM is never part of the budget in v1 (the VLM lives in the model server's
process). On a smaller GPU the critic can be pinned to CPU (its device is already configurable)
— the policy, not the arithmetic, is the point.

### H. Target directory structure

The current tree has two naming diseases: `ingestion_code/handoff/` is named for an **event**
("a handoff happened") and an **action** ("ingestion"), not for what the tree *is* to the
system — and `rag/` is named for one component (retrieval) while holding the whole product
(backend, UI, weights). The target layout is decided by four principles:

1. **Name = job, not history.** The tree that used to be "handed off" is now the system's
   retrieval engine over a knowledge base. It is called that.
2. **Name = the system's own vocabulary.** A top-level `ls` should read like the architecture:
   the backend (intake/perception/diagnostic/critic/writer), the retrieval leg, the knowledge
   (corpus + structured knowledge), the web UI, the model weights, the training material, the
   documents.
3. **Depth = breadth of content.** `ingestion_code/handoff/scripts/` was three levels deep for
   seven files. The new layout is at most two.
4. **A wrapper directory earns its place only when it scopes something.** A wrapper holding
   100% of the product (whether `rag/` or `garage/`) adds a level without narrowing anything —
   the repository root already scopes the project. The product areas therefore sit **flat at
   the root**. (Variant, if a single product wrapper is preferred: same names one level down
   under `garage/` — not recommended, but a one-line change to this section.)

```
DS5_DL/
├── backend/                  # THE BRAIN: diagnostic engine + HTTP service the UI calls
│   ├── car_diag/             #   the LangGraph package (import name unchanged — internal
│   │   └── …                 #   imports are relative): graph, agents, perception, llm,
│   │                         #   config, state, knowledge constants + new models.py manager
│   └── server.py             #   new FastAPI app: streams the graph (SSE, interrupt/resume),
│                             #   /diag/models (+default), /diag/reports/{id}.pdf, /diag/health
├── web/                      # THE FACE: React UI (was rag/app)
├── retrieval/                # THE RETRIEVAL SYSTEM (was handoff/scripts): embed_api,
│   └── …                     #   retrieval, rag_common, ingest_qdrant, evaluate, query_demo,
│                             #   state/, requirements.txt
├── knowledge/                # THE KNOWLEDGE (was handoff/data + prompts + icons + KB docs):
│   ├── prompts/  icons/      #   units_core, Kia lights, OBDex, light rules, glossary,
│   └── *.md                  #   vehicle catalog, provenance + the knowledge base's own docs
├── qdrant/                   # THE LIVE DATABASE (was handoff/qdrant_*): docker-compose.yml,
│   └── …                     #   storage/ + snapshots/ (bind-mounted into the repo)
├── models/                   # THE WEIGHTS the code loads (single copies): best.pt,
│   └── car-audio-v3-best/
├── training/                 # HOW THE MODELS WERE MADE (out of the product tree)
│   ├── audio/                #   fine-tune notebook + script + raw dataset
│   ├── vision/               #   round-4 executed notebook + .py
│   └── .venv/                #   the training venv (was the 8.3 GB root .venv)
├── assets/                   # UNDERHOOD BRANDING: logos, backgrounds, design screens
│   └── …                     #   (source of truth for the UI look — assets/screens/)
├── docs/                     # WHAT IT MEANS: project_report.html, PRD, origin/ (prompt.txt)
├── .venv/                    # THE single product venv: backend + web + retrieval
└── README.md                 # how to run the whole stack (new)
```

Moves (renames only; behaviour unchanged):

| From | To | Why |
|---|---|---|
| `ingestion_code/handoff/scripts/` | `retrieval/` | the system's retrieval engine; `ingestion_code` and `handoff` name an action and an event, not the thing |
| `ingestion_code/handoff/data/` | `knowledge/` | the corpus + structured knowledge; matches the vocabulary the system and the report already use |
| `ingestion_code/handoff/{prompts,icons,*.md}` | `knowledge/{prompts,icons}/*.md` | the knowledge base's own docs live with the knowledge base |
| `ingestion_code/handoff/{docker-compose.yml, qdrant_storage/, qdrant_snapshots/}` | `qdrant/` | the live DB is a bind-mounted repo dir (~1.8 GB), not an external volume — it moves with the tree; the compose volume path becomes `./storage` (down → move → up) |
| `ingestion_code/` | *(gone)* | empty after the moves; the extra nesting is the disease |
| `rag/car_diag/` | `backend/car_diag/` | it is the backend package; package and import name `car_diag` unchanged (all internal imports are relative) |
| `rag/app/` | `web/` | it is the web UI |
| `rag/models/` | `models/` | the weights are a product-level asset, visible at the root (services start from the repo root, so the CWD-relative defaults keep working) |
| `rag/.venv/` | `.venv/` (root) | the single product venv |
| root `.venv/` (8.3 GB, training) | `training/.venv/` | the training venv belongs with the training material |
| `audio/` | `training/audio/` | the model is trained and served from `models/`; dataset + notebook + checkpoint history are training material |
| `dashboard_lights_round4_executed.{ipynb,py}` | `training/vision/` | same: the trained YOLO lives in `models/best.pt`; the notebook is the training record |
| `prompt.txt` | `docs/origin/` | the intake→writer design spec the graph was built from; nothing references it as code |
| `project_report.html`, `PRD-…md` | `docs/` | documents |
| `rag/README.md` | *(folded into the new root README)* | one runbook at the root |
| `rag/.env`, `rag/.env.example` | `backend/` | the backend's config follows the backend |
| `rag/.pi/`, `.pi/`, `ingestion_code/handoff/.pi/` | *(deleted)* | session residue |
| (deletions per F) | — | `run.py`, `media_api.py`, `car_diag/rag/`, `todo.md`, screenshots, caches, the two weight duplicates + zip, `rag/data/` |

Venv consolidation (part of the structure fix): there are **three** Python 3.12 venvs today —
root (8.3 GB, training), `rag/.venv` (676 MB, product: sentence-transformers + torch +
ultralytics + qdrant + reportlab) and `handoff/.venv` (4.7 GB, retrieval: a strict subset of
the product set, verified). After the move there are **two**: the product venv at the root
(already a verified superset of the retrieval dependencies) and `training/.venv`. The
`handoff/.venv` is deleted, saving ~4.7 GB. Venvs are **recreated with `uv`** from their
dependency sets, not moved (a moved venv keeps baked absolute shebangs); the root swap is
sequenced — the 8.3 GB training venv leaves for `training/.venv/` before the product venv
lands at the root. Acceptance: the retrieval service's `/health` is
green when started from the consolidated venv.

Code churn (everything is trivial, nothing is a rewrite):

- `retrieval/rag_common.py`: the `DATA` default becomes `HERE.parent / "knowledge"` (one line);
  the resumable `state/` directory follows `HERE` automatically.
- `car_diag` config: model paths are CWD-relative (`models/best.pt`,
  `models/car-audio-v3-best`); the "services start from the repo root" convention is stated in
  the new root README (one line). No import changes: the package uses relative imports,
  so moving its directory breaks nothing. The new `backend/server.py` pins its own directory
  on `sys.path` so `import car_diag` resolves with CWD = repo root (one line).
- The web app is path-independent (the vite proxy talks by port, not by file path).
- Docs: new root README (run order: Qdrant → retrieval :8010 → backend :8011 → web :5173 →
  model server :8080), path references in the knowledge base's docs, and path references in
  the report and this PRD.

Explicitly **not** moved: `web/node_modules/` is a normal dev-regenerable artifact and stays
where the package manager expects it. Qdrant storage **is** moved (to `qdrant/`, see moves):
it is a **bind mount into the repository** (`./qdrant_storage:/qdrant/storage`), not an
external docker volume — the compose file re-points after the move (down → move → up).
Dropping the A/B collection itself remains a Qdrant API call.

## Testing Decisions

- **Good tests test the seams, not the innards:** the retrieval service's HTTP contract, the
  backend's stream contract, the model manager's load/evict behaviour, and the pure
  tokenisation functions. Internal wiring (LangGraph node order) is tested through its observable
  output (stream events), not by mocking the graph.
- **Retrieval seam = the retrieval service's `/search` HTTP contract** (the highest existing
  seam). Prior art: the evaluation harness (hit@k / MRR per configuration) and its example
  query file. Extend the example set with regression queries for E1/E2 (`niveau`/`niveaux`,
  `chassis`), run the harness **before and after** the re-ingestion and record both runs.
- **New: a minimal pytest suite** (the repo has none today) around the pure retrieval
  functions — `tokens()` and `tid()` — including: the aux cases, the exception-list words,
  the 32-bit range property (`0 ≤ id < 2^32`), and collision behaviour on a large synthetic
  vocabulary. Unit-testable without GPU or Qdrant.
- **Model manager seam:** inject fake handles (record load/evict calls); assert laziness
  (nothing loads before first use), mutual exclusion (loading the VLM evicts the critic and
  vice versa), and that `/health` reports the resident set. No real model weights in tests.
- **Backend stream seam:** a scripted graph (nodes replaced by fakes that emit fixed state
  updates) → assert the SSE event order, the `interrupt`/resume round-trip, and the final
  `report` event shape. This is the contract the UI is built against.
- **UI:** no test infrastructure exists today; verification is the established manual
  walkthrough pattern (browser walkthrough of the full flow: upload → stream → interrupt →
  resume → report, plus the model picker). Recorded as a known limitation, not faked as
  automated coverage.
- **Acceptance evidence mapping** (per the repo's completion-gate rule): each user story above
  maps to one of the seams above; stories about deletion (1-3, 22, 19, 23, 31) are evidenced by
  the inventory being gone plus the suite passing, and the VRAM/residency story (15-18) by the
  manager tests plus a `/health` check after a real VLM-then-critic run.

## Out of Scope

- Retraining or re-collecting anything: no new corpus, no retraining of YOLO/AST, no new
  embedding model.
- Changing the embedder's window (1024) — that would invalidate every dense vector in the
  collection; the fix is to fit chunks inside the window (E5b), not to grow it.
- Multi-user concurrency, authentication, and horizontal scaling (single operator today; the
  in-memory checkpointer is adequate and the upgrade path is a swap, not a rewrite).
- Moving the mojibake display fix from client to server (display concern, separate follow-up).
- The corpus's documented limitations (copyrighted manuals, 32% English, OCR/column artefacts,
  missing models) — carried forward unchanged.
- Serving the d1 critic through an OpenAI-compatible server (its decision API does not map;
  rejected in D).
- **The second addition after this refactor: a prompt-library observability tool** — logs the
  prompt used and the output produced at every pipeline node (intake extraction,
  reformulation, hypotheses, critic, writer), and allows the prompts to be changed from the
  tool. Logged 2026-10-17 as the post-refactor follow-up, not part of this PRD.

## Further Notes

### File-level fate

The skill guidance says to keep file paths out of a PRD because they go stale — so this PRD
deliberately holds exactly **two** authoritative tables instead of a per-file map: section F
(delete vs keep, with sizes) and section H (the moves, with the target tree). Together they
cover every path: anything in H's moves table moves, anything in F's delete table is deleted,
everything else stays where it is. (The per-file inventory this section used to carry was a
duplicate of those two tables and is removed.)

### Seams proposed (for confirmation)

1. **Retrieval service HTTP contract** (`/search`, `/dtc`, `/light`) — the only retrieval seam;
   the diagnostic agent is its only new client. Existing seam, preferred over new.
2. **Backend stream contract** (SSE events: node updates, `interrupt`, `resume`, `report`) —
   the only UI↔brain seam. New, but at the highest possible point (the graph boundary).
3. **Model manager handle interface** (critic / vlm / audio / yolo) — the GPU-residency seam.
   New, inside the diagnostic package; fakes make it testable without weights.
4. **Provider configuration** (env + allow-list + per-request override) — the model-choice
   seam. Existing env surface, widened.

That is one new UI seam, one new internal seam, one widened config seam, and one reused
retrieval seam. No other new seams are proposed.

### Resolved questions (operator decisions, 2026-10-17)

1. **Backend port** — reuse the freed 8011 (operator: does not matter); proxy prefix `/diag` replaces `/media`.
2. **A/B-loser collection** — use `manuals_structure` only (operator); record the decision +
   point count, then drop `manuals_recursive` (no comparison numbers were ever recorded).
3. **In-process VLM adapter** — not built now; the local VLM is a separately served process (llama-swap/llama.cpp). The manager keeps the residency *policy* (tested with fakes) so a future in-process adapter lands with the rule already in place.
4. **Model picker scope** — both: a persisted default (`POST /diag/models/default`) and a per-conversation override.
5. **PDF delivery** — download endpoint (`GET /diag/reports/{id}.pdf`); base64-inline rejected (payload bloat, whole PDF in memory).

6. **Product name** — the app is now **UnderHood** (formerly "Garage Augmenté"); branding and
   design screens in `assets/` are the source of truth for the UI (B).
7. **UI scope** — minimal diff: reuse the existing component structure; change only what the
   design and the backend-only contract require (B).
8. **Qdrant storage** — top-level `qdrant/` (compose + storage + snapshots); it is a bind mount
   into the repo, so it moves with the tree (H).
9. **Wizard measurements** — one optional structured measurements field on `POST /diag/run`
   (engine off / running battery voltage); no other new contract fields.

### ADR note

The repo has no ADR directory. Two decisions here are worth recording so future architecture
reviews do not re-litigate them: (1) *one retrieval system; the process boundary is the GPU
residency boundary* (rejects in-process retrieval in the diagnostic backend), and (2) *the
agent graph is the only diagnostic engine; the UI is a thin streaming client* (rejects
client-side orchestration). Offered for record as ADR-0001/0002 at sign-off.
