# Garage Augmenté app — progress and hand-off

This file is the single source of truth for the build. Whoever resumes (this PC, the friend's PC,
a person or a coding agent): read sections 1–4, then continue from the first unchecked item in section 5.

## 1. Goal

A React Native (Expo) mobile app for AI pre-diagnosis of car faults, backed by a Python
LangChain / LangGraph multi-agent service:

```
Client input (photo, 10 s engine sound, symptom text, vehicle, optional DTC)
  -> 1 Intake / Router -> [2a Vision || 2b Audio] -> 3 Diagnostic (RAG) -> 4 Critic / Safety -> 5 Writer
  -> client message (urgency stop / soon / monitor, lights, causes) + mechanic work order (JSON + PDF)
```
Languages: **French and English only** (owner's decision, 2026-10-14: no derja, no Arabic).

Source specs: `docs_prompt.txt` (agent order, model training code), `docs_AGENT_CONTEXT.md`
(retrieval layer on the friend's PC), `../garage_augmente_architecture.html` (original design;
Telegram and n8n are replaced by the mobile app and LangGraph). Setup guide: `README.md`.

## 2. Components and where they run

| Component | Tech | Where | Status |
|---|---|---|---|
| Qdrant | `manuals_structure` (101,288 pts) + `manuals_recursive` | friend's PC `http://100.80.43.34:6333` (Tailscale) | done, reachable |
| Retrieval API (RAG) | `handoff/scripts/embed_api.py` (bge-m3 + BM25 + optional reranker) | next to Qdrant or next to the backend (`QDRANT_URL`), port 8010 | done, tested against the real Qdrant |
| Agent backend | FastAPI + LangGraph (`backend/`) | friend's PC (or any LAN PC), port 8000 | done, tested |
| Chat LLM | OpenAI-compatible: **local MiniCPM5-2B** (Ollama / vLLM / llama.cpp) or **OpenRouter `inclusionai/ling-3.1-flash`** | local server or cloud | both paths wired |
| Decision model (Critic) | LiquidAI d1: **local `decision_server.py` (LiquidAI/d1-3B)** or **OpenRouter `liquid/d1`** (System One API) | GPU PC or cloud | both paths wired |
| Vision model | YOLO11s `backend/models/vision/best_R4.pt` (10 classes) | backend process | done |
| Audio model | AST `backend/models/audio/car-audio-v3-best/` (9 classes, received 2026-10-14) | backend process | done |
| Mobile app | Expo SDK 57 / React Native 0.86 (`mobile/`) | phone (Expo Go or APK) | done, tested on web |

## 3. Key decisions (keep unless there is a reason)

- **d1 is a decision model, not a chat model**: typed questions (yes/no, choice, score) answered with calibrated
  probabilities (`system_one`). Backends in `decision.py`: `http` (our `decision_server.py` around the local
  LiquidAI/d1-3B; can also answer questions about the photo), `openrouter` (hosted `liquid/d1`, POST
  `{base}/systemone`, text/JSON state only, no images), `local` (in-process), `llm` (chat LLM imitates the answers),
  `off`. The Critic uses it to check each hypothesis against its evidence, rate urgency (may only raise it) and
  confirm detected lights on the photo (image-capable backends only); the Writer uses it to check the client text.
- **Hard safety rules are code, not prompts** (Critic + Writer): red light ⇒ stop, flashing engine light ⇒ stop,
  every lit stop/soon light gets a hypothesis, hypotheses need valid evidence ids, no fault codes the user did not
  give, no copied schema placeholders, LLM-proposed lights must be named in the message, numbers (year, km) from the
  LLM must appear in the message, no "drive / restart" advice under stop, uncertain sound or relaxed vehicle filter
  ⇒ lower confidence.
- **Every LLM step has a deterministic fallback** (`llm_used` in results says which steps used a model).
- **LLM config is per server, not per vendor**: `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY` (+ per-role overrides
  `INTAKE_` `REWRITE_` `DIAGNOSE_` `WRITER_` `CRITIC_`). Thinking models: `LLM_REASONING=off` is translated for the
  server (OpenRouter `reasoning.enabled`, Ollama `think`, vLLM/SGLang `chat_template_kwargs.enable_thinking`);
  `LLM_EXTRA_BODY` overrides it with raw JSON.
- **Secrets**: the OpenRouter key lives only in `backend/.env.local` on the collection PC (git-ignored, never
  packaged). Other PCs use `backend/.env` from `.env.example`.
- Mechanic work order assembled deterministically; the LLM writes only the client wording.
- Async jobs: the app posts a diagnosis and polls (`/api/diagnoses/{id}`).
- Manual text stays on the LAN (copyright): no public hosting of the backend or reports.

## 4. How to run (details in `README.md`)

1. Friend's PC: Qdrant + `embed_api.py` on port 8010 (already set up).
2. Chat LLM: local `ollama pull hf.co/openbmb/MiniCPM5-2B-GGUF:Q4_K_M` (or `vllm serve openbmb/MiniCPM5-2B`), or OpenRouter.
3. Decision model: `python decision_server.py` (local d1-3B, port 8020) or `DECISION_BACKEND=openrouter`.
4. Backend: `cd backend`, venv, `pip install -r requirements.txt`, `.env` from `.env.example`,
   `uvicorn garage_agent.api:app --host 0.0.0.0 --port 8000`.
5. Mobile: `cd mobile && npm install && npx expo start`, Expo Go, set the backend URL in Réglages.

## 5. Build checklist

Legend: [x] done and verified · [~] written, not yet verified · [ ] to do

### Backend
- [x] B1 config, schemas, state, LLM provider (OpenAI-compatible, JSON repair, fallbacks, reasoning switch)
- [x] B2 knowledge: vehicle catalog (+ text extraction "208" ⇒ Peugeot), light rules FR/EN, OBDex, class maps
- [x] B3 RAG client — verified against the local smoke index
- [x] B4 Intake / Router
- [x] B5 Vision: YOLO + pixel colour + annotated photo [~ VLM backend written, not run]
- [x] B6 Audio: real AST model verified (loads, classifies phone .m4a, 9 labels match `audio_classes.json`)
- [x] B7 Diagnostic: rewrite → retrieval → hypotheses (verified with a real LLM: Qwen2.5-3B CPU, then OpenRouter)
- [x] B8 Critic: rules + d1 (fake server, LLM emulation, OpenRouter `liquid/d1`) [~ local d1-3B weights downloaded, not run: 16 GB RAM laptop]
- [x] B9 Writer: client message (+ d1 faithfulness/safety check) + work order JSON + PDF
- [x] B10 LangGraph graph
- [x] B11 FastAPI service (jobs, files, catalog, health, warm-up)
- [x] B12 decision_server.py (`--fake` verified over HTTP; `--dtype bfloat16` for CPU)
- [x] B13 tests: 25 pytest tests (fake LLMs, safety guards, API, audio preview, real AST if installed) — all pass
- [x] B14 end-to-end with OpenRouter (ling-3.1-flash + liquid/d1) through the API and the app (30–45 s per diagnosis)
- [~] B15 local MiniCPM5-2B (Ollama GGUF Q4_K_M): JSON + thinking switch verified on the intake step; full CPU run
      stopped at the owner's request (OpenRouter only for the rest of the session). Re-test on a GPU PC.
- [x] B16 real Qdrant: retrieval API on this PC with `QDRANT_URL=http://100.80.43.34:6333` (friend's PC over
      Tailscale), `manuals_structure` 101,288 points; full app flow verified (Peugeot 208, Renault Clio, Kia Picanto)

### Mobile
- [x] M1 Expo SDK 57 TypeScript project (Expo Router, `expo-doctor` 21/21)
- [x] M2 New diagnosis screen (vehicle with catalog suggestions, symptoms, DTC, flashing switch, photo, 10 s recording)
- [x] M3 Progress + needs-info screen
- [x] M4 Result screen (client tab, mechanic tab, annotated photo, sources, PDF share)
- [x] M5 History + settings (backend URL, API key, language fr/en, connection test)
- [x] M6 type-check + web test against the local backend (full flow incl. photo upload)
- [ ] M7 test on a real phone with Expo Go (friend's PC / LAN)

### Design overhaul (requested 2026-10-14: "go ballistic with the animations", mobile-first)
Direction: "night cockpit" — near-black blue base, radial light glows, glass cards, accent colours that mirror
warning lights (red stop, amber caution, green ok, cyan brand), Space Grotesk (display) + Inter (text).
Stack: Reanimated 4.5 (CSS keyframes/transitions + shared values on the UI thread), Gesture Handler 2.32,
react-native-svg, expo-linear-gradient, expo-blur, expo-haptics, expo-image, @expo/vector-icons (MaterialCommunityIcons
has car icons for all 10 YOLO classes). Rules kept from the Expo animation skill: transform/opacity only, springs for
gestures, ease-out curves, reduced-motion respected, haptics only on commits.
- [x] X1 backend: job `partial` results (api `_partial`), `GET /api/diagnoses/{id}/spectrogram.png`, `/photo?raw=1`,
      audio `envelope` (96 pts) + `has_spectrogram` (`audio_ast.preview`, numpy only). Tests pass (25/25).
- [x] X2 theme (`src/theme.ts`, dark tokens), fonts + intro (`src/components/Intro.tsx`, `src/app/_layout.tsx`)
- [x] X3 primitives in `src/components/fx/` (Aurora, Screen, PressableScale, GlassCard, GlassInput, NeonButton, Chip,
      PulseDot, StatusPill, TypingDots, Odometer, Ring, Gauge, Bars, Waveform, ScanOverlay, DetectionOverlay, Shimmer,
      Toast, SegmentedTabs, Accordion, Reveal, LightIcon, Stepper, Toggle, SlideToStart, ZoomViewer, IconButton)
- [x] X4 Home (`src/app/index.tsx` + `src/components/home/`): idling gauge, rolling odometers, agent carousel,
      swipe-to-delete history, live server pill
- [x] X5 wizard (`src/app/new.tsx` + `src/components/wizard/`): brand tiles, year wheel, symptom chips, DTC shake,
      photo drop zone (marching border, scan preview, pinch zoom), recorder (countdown ring, live waveform, playback),
      review + slide to launch
- [x] X6 live run (`src/app/progress/[id].tsx` + `src/components/progress/`): animated agent graph (`PipelineGraph`:
      marching edges, travelling data packets, spinning rings, pop + shockwave + badge on completion, per-node hints),
      live panels that morph from "working" to real output as `job.partial` fills (`LivePanels`: vision scan → boxes
      + light strip; audio sweep + rippling class grid → ranking + bars + meaning; manuals search → sources, DTC and
      light chips; critic → urgency + confidence ring), writer card, elapsed odometer, `ReadyBurst` then result;
      needs-info form (`NeedsInfoForm`) and error card with retry
- [x] X7 result (`src/app/result/[id].tsx` + `src/components/result/`): urgency hero (beacon, hazard stripes, word
      reveal, stats), segmented tabs; client: lights with icons, causes, tickable to-do list, confidence gauge;
      mechanic: vision photo with tappable boxes + detail + full-screen zoom + confidence bars, audio spectrogram with
      synced playhead (tap to seek) + envelope waveform + class grid + bars, hypotheses accordion (medals, support bars,
      evidence chips), DTC cards, numbered checklist, parts/labour odometers, sources carousel, quality card (d1, LLM vs
      rules per step, time per agent), work-order paper preview (stamp, sheen) that shares the PDF
- [x] X8 settings (`src/app/settings.tsx`): glass inputs, auto connection test, one pulsing row per service,
      language segmented control, history reset, about card
- [x] X9 verified 2026-10-14: `npx tsc --noEmit` clean, `npx expo lint` clean (0 problems), `npx expo-doctor` 21/21,
      backend `pytest` 25/25; full flow on web (phone viewport) against the real Qdrant + OpenRouter, no console
      errors. Screenshots in `screenshots/`. Old components (`ui`, `PhotoPicker`, `SoundRecorder`, `VehicleFields`)
      deleted.
- 2026-10-15 fix in `handoff/scripts/embed_api.py`: model loading is now locked (concurrent first requests each
  loaded bge-m3 and the retrieval API crashed out of memory) and starts in a background thread at start-up
  (`GA_WARMUP=1` default); ready about 50 s after launch on this laptop.
- Web-preview notes for whoever tests next: in the phone viewport, RN-web presses need JS `.click()` (or the 768 px
  tablet preset); never set `scrollTop` on every overflow element (it also scrolls the odometer digit columns);
  when the preview pane is hidden, `requestAnimationFrame` stops, so Reanimated timings pause (the intro has a
  timer fallback for that).

### Round 2 fixes (owner's review, 2026-10-15)
- [x] R1 top bar: no more scroll-linked shrink/shift (`Screen` keeps the bar fixed, only a dark backdrop fades in);
      shared `TopBar` with fixed side slots and a truncating centre; home header actions never shrink
- [x] R2 welcome / profile screen (`src/app/welcome.tsx`, shown until `settings.role` is set): driver vs mechanic /
      auto electrician; forms follow the profile (codes + battery measurements only for the workshop; driver gets
      plain-language chips); result opens on the mechanic tab for the workshop; profile switch in Settings
- [x] R3 brands: "Popular brands" wording (EN), all 26 catalog brands with real logos (`assets/brands`, car-logos-dataset,
      Omoda background keyed out), live-filtering grid (`BrandPicker`), logo on history rows and the review step
- [x] R4 dashboard step: the 10 lights can be ticked directly (`LightPicker`, animated); new request field
      `lights_selected` (backend schema + intake + diagnostic evidence; test `test_lights_ticked_in_the_app_are_enough_input`)
- [x] R5 "How it works" carousel: correct end padding (last cards can be reached), animated page dots, arrows on web
- [x] R6 desktop: the app is a centred 560 px column; web page is dark, non-scrolling, no overscroll (no white patches);
      background glows clipped to the screen
- [x] checks: `tsc`, `expo lint` clean; backend pytest 26/26; real run from ticked lights only (Renault Clio, OpenRouter): done
      in 24 s, urgency stop
- Phone access on this PC: backend on `0.0.0.0:8000`, Metro advertises the Wi-Fi IP (`.claude/launch.json`); the app
  defaults its server to the host it was loaded from.

### Docs
- [x] D1 README.md
- [x] D2 packaging: `python package_app.py` → `D:\Data_GA\garage_app_handoff.zip` (models included;
      excludes `.env*`, `.venv`, `node_modules`, `runs`, `.git`; refuses to build if an API key is found)

### Next steps (in order)
1. On the friend's PC: unzip, follow README sections 1–5, `python -m pytest -q`, then `/api/health` all green.
2. M7: Expo Go on a real phone on the same network; diagnose with a real dashboard photo and a real 10 s recording.
   Check the animations on device (haptics, blur, gestures). If Expo Go refuses a native module version, make a
   development build (`npx expo run:android` or `npx eas-cli@latest build --profile development`).
3. Decide the production models: OpenRouter (ling-3.1-flash + liquid/d1) or local (MiniCPM5-2B + d1-3B on the GPU).
4. Have a mechanic review `warning_light_rules.json` and the audio label meanings (`audio_classes.json`).
5. Optional: Android APK with EAS (`npx eas-cli@latest build -p android --profile preview`).

## 6. Open items / known gaps

- Not yet measured on real dashboard photos and real phone recordings (only synthetic test assets here).
- The local d1-3B through `decision_server.py` has not been run with real weights on this PC (RAM); its HTTP
  contract is tested with `--fake`, the model's own `system_one` API was read from its source.
- The retrieval API (`handoff/`) still expands queries with its derja glossary; harmless for FR/EN questions.
- Light rules and keywords are hand-written: have a mechanic review `garage_agent/data/warning_light_rules.json`.

## 7. Session log

- 2026-10-14: project created; d1-3B API checked; backend graph built and verified offline
  (`scripts/smoke_run.py`, synthetic `tests/assets/dashboard.jpg`, `engine_idle.m4a`).
  Local RAG for tests: `handoff/scripts/embed_api.py` with `QDRANT_PATH=D:\Data_GA\tools\smoke_qdrant3
  GA_COLLECTION=smoke GA_RERANKER=none` (300 units) → backend `RAG_COLLECTION=smoke`.
- 2026-10-14: mobile app built and tested on Expo web (tablet viewport: the pane's phone-size touch emulation does
  not deliver clicks to React Native Web; use 768 px).
- 2026-10-14: real LLM test (Qwen2.5-3B, Ollama on CPU — Ollama's CUDA build crashes on the GTX 1050, run it with
  `CUDA_VISIBLE_DEVICES=-1`) exposed small-model failures → guards added (see section 3).
- 2026-10-14: AST audio model received and installed. Owner's decisions: French/English only (derja/Arabic support
  removed); local model MiniCPM5-2B instead of Qwen; OpenRouter (ling-3.1-flash + liquid/d1) for tests on this PC.
- 2026-10-14: owner: no more local LLM runs this session (OpenRouter only); friend's Qdrant at
  `http://100.80.43.34:6333` integrated through the retrieval API run locally (`D:\Data_GA\.claude\launch.json`
  config "retrieval"; reranker off on CPU). New guard: under "stop" the client text may not call a light a false alarm.
- Pitfalls: PowerShell 5.1 `Get-Content`/`Set-Content` re-encodes UTF-8 files (mojibake) — edit with an editor or
  Python only; inline `python -c` with quotes breaks in PowerShell — use script files.
