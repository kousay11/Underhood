# UnderHood — AI car pre-diagnosis app (“See the story behind the symptoms.”)

_Project formerly named Garage Augmenté (internal package names keep that name)._

A mobile app (React Native / Expo) that pre-diagnoses car faults from a **dashboard photo**, a
**10-second engine recording**, the driver's **description** (French or English), the **vehicle**
and optional **OBD fault codes**. A LangGraph multi-agent backend answers with a plain message for
the driver and a work order (JSON + PDF) for the mechanic.

```
 phone app ──HTTP──▶ backend (FastAPI + LangGraph, port 8000)
                       1 Intake / Router ──▶ 2a Vision (YOLO11s)  ┐ parallel
                                        └──▶ 2b Audio  (AST)      ┘
                       3 Diagnostic (RAG) ──HTTP──▶ retrieval API (Qdrant, port 8010) — 2,019 owner's manuals
                       4 Critic / Safety  ──HTTP──▶ LiquidAI d1: local decision_server.py (d1-3B) or OpenRouter liquid/d1
                       5 Writer ──▶ client message + work order JSON + PDF (photo embedded, recording attached)
                     chat LLM for 1, 3, 5: any OpenAI-compatible endpoint — local MiniCPM5-2B (Ollama / vLLM /
                     llama.cpp) or hosted (OpenRouter, e.g. inclusionai/ling-3.1-flash)
```

| Output for the driver | Output for the mechanic |
|---|---|
| what the lights mean · urgency **stop / soon / monitor** · likely causes in plain words · what to do · how sure it is · "pre-diagnosis, not a repair decision" | ranked hypotheses + confidence + evidence ids · fault-code families (SAE J2012) · checks to do first · likely parts and labour (OBDex estimates) · manual sources with pages · annotated photo · recording attached · quality-check flags |

**Status and the remaining steps are in [PROGRESS.md](PROGRESS.md).** How the d1 decision model checks the LLM: [D1_DECISION_MODEL.md](D1_DECISION_MODEL.md). Screenshots of every screen: [`screenshots/`](screenshots/).

## The app (design)

"Night cockpit" look: near-black blue background with drifting soft glows, frosted glass cards, accents that mirror
warning lights (red stop, amber caution, green ok, cyan brand), Space Grotesk + Inter. Everything moves, on the UI
thread (Reanimated 4 CSS animations / transitions and shared values), and respects the phone's *Reduce motion*:

| Screen | What it does |
|---|---|
| Welcome (first launch) | emblem with orbiting agent icons, then the profile choice: **driver** (plain-language form, photo or tap the lit lights, no fault codes) or **mechanic / auto electrician** (OBD-II codes, battery-voltage measurements with a live meter, mechanic tab opened first); changeable in Settings |
| Home | idling gauge, rolling odometers, swipe-card carousel of the six agents, swipe-to-delete history, live server pill |
| New diagnosis (5 steps) | every catalog brand with its logo in a live-filtering grid (collapses to the chosen brand), snapping year wheel, symptom chips, fault codes that pop in (invalid ones shake, workshop profile only), photo drop zone with a marching border and a vision-scan preview (pinch zoom), the 10 warning lights to tick directly (no photo needed), recorder with countdown ring + live waveform + playback, slide to launch |
| Live run | the agent graph lights up as it runs (flowing edges, data packets, spinning rings, completion pops); preview panels turn into each agent's real output as it arrives: detection boxes on the photo, the sound ranking, manual excerpts, the urgency verdict |
| Result | urgency beacon, word-by-word headline, client / mechanic tabs; tappable detection boxes with full-screen zoom, spectrogram with a playhead synced to the recording (tap to seek), hypotheses accordion with d1 support bars and evidence chips, tickable checklists, sources carousel, quality card (model vs rules, time per agent), work-order paper preview that shares the PDF |
| Settings | glass fields, automatic connection test with one pulsing row per service, language switch |

## Repository layout

```
garage_app/
├── PROGRESS.md                 status, decisions, resume / hand-off checklist
├── backend/
│   ├── garage_agent/           the Python package
│   │   ├── graph.py            LangGraph workflow (parallel vision/audio, needs-info exit)
│   │   ├── agents/             intake, vision, audio, diagnostic, critic, writer
│   │   ├── perception/         YOLO detector + light colour, AST classifier, VLM alternative
│   │   ├── decision.py         d1-3B client (http / local / llm emulation / off)
│   │   ├── rag_client.py       client of handoff/scripts/embed_api.py
│   │   ├── knowledge.py        vehicle catalog, light rules, OBDex, class maps, language detection
│   │   ├── llm.py              OpenAI-compatible chat client with JSON repair and fallbacks
│   │   ├── report_pdf.py       work-order PDF
│   │   ├── api.py              HTTP API for the app
│   │   └── data/               light rules, vehicle catalog, OBDex (CC0), class maps, prompts
│   ├── decision_server.py      HTTP wrapper for LiquidAI/d1-3B
│   ├── models/vision/best_R4.pt            YOLO11s, 10 warning-light classes
│   ├── models/audio/car-audio-v3-best/     AST engine-sound classifier, 9 classes
│   ├── scripts/                smoke_run, classify_audio, make_test_dashboard, make_dummy_audio_model
│   ├── tests/                  pytest (no server needed)
│   ├── requirements.txt, .env.example
├── mobile/                     Expo SDK 57 app (Expo Router, TypeScript)
│   ├── src/app/                index (home + history), new (wizard), progress/[id] (live run), result/[id], settings
│   ├── src/components/fx/      animated design-system primitives (glass, gauges, waveforms, detection overlay, ...)
│   ├── src/components/{home,wizard,progress,result,perception}/   screen parts
│   └── src/theme.ts            colours, type, motion tokens
└── screenshots/                one image per screen (web preview, phone size)
```

## Run it on the RAG PC (the friend's PC)

Everything below runs on the PC that already hosts Qdrant and the retrieval API. Use its LAN IP
(e.g. `192.168.1.20`) from the phone. Keep all services on the local network: reports quote
copyrighted manual text.

### 1. Retrieval API (already set up)

```bash
cd handoff/scripts && source ../.venv/bin/activate
GA_COLLECTION=manuals_structure GA_RERANKER=bge-m3 uvicorn embed_api:app --host 127.0.0.1 --port 8010
```

**Qdrant on another machine** (e.g. the friend's PC reached over the LAN or Tailscale): run the same retrieval API
next to the backend and point it at that Qdrant. It embeds the questions locally with bge-m3 (the model used for
ingestion, ~2.3 GB download once) and queries the remote collection:

```bash
QDRANT_URL=http://<qdrant-host>:6333 GA_COLLECTION=manuals_structure GA_RERANKER=none \
    uvicorn embed_api:app --host 127.0.0.1 --port 8010      # GA_RERANKER=bge-m3 only with a GPU
```
Tested 2026-10-14 against the friend's Qdrant (`manuals_structure`, 101,288 points): 1–2 s per hybrid search on a
laptop CPU, exact make + model + year matches. Set `RAG_RERANK=false` in the backend `.env` when the reranker is off.

### 2. Chat LLM (OpenAI-compatible) — local or hosted

**Local (default): MiniCPM5-2B.** With Ollama: `ollama pull hf.co/openbmb/MiniCPM5-2B-GGUF:Q4_K_M`
(1.6 GB; endpoint `http://localhost:11434/v1`). With vLLM: `vllm serve openbmb/MiniCPM5-2B --port 8001`.
It is a thinking model: keep `LLM_REASONING=off` (the backend sends the right switch for Ollama / vLLM /
SGLang) so the JSON steps answer directly. On a GPU a diagnosis takes well under a minute; on a laptop CPU
the diagnosis step alone takes several minutes.

**Hosted: OpenRouter.** `LLM_BASE_URL=https://openrouter.ai/api/v1`, `LLM_MODEL=inclusionai/ling-3.1-flash`,
`LLM_API_KEY=sk-or-...` (keep the key in `backend/.env`, never in the app or in shared files). Tested:
a full diagnosis in ~40 s. Note that manual excerpts are then sent to the provider.

### 3. Decision model (LiquidAI d1, for the Critic) — local or hosted

**Local:** `python decision_server.py --host 127.0.0.1 --port 8020` (downloads LiquidAI/d1-3B, 6.2 GB, once;
bf16 on a GPU needs ~7 GB VRAM; without room: `--device cpu --dtype bfloat16`, ~7 GB RAM, slower) and
`DECISION_BACKEND=http`. Only this mode can also check the detected lights on the photo.

**Hosted:** `DECISION_BACKEND=openrouter`, `DECISION_BASE_URL=https://openrouter.ai/api/v1`,
`DECISION_MODEL=liquid/d1` (OpenRouter's System One API; text only). Other modes: `llm` (the chat LLM imitates
the decisions) or `off` (hard rules only).

### 4. Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124   # or /whl/cpu
pip install -r requirements.txt
cp .env.example .env                                        # then edit LLM_MODEL etc.
python -m pytest -q                                         # offline tests, ~2 min
uvicorn garage_agent.api:app --host 0.0.0.0 --port 8000
curl http://localhost:8000/api/health                       # every component should say ok
```
Windows: allow inbound TCP 8000 on the private network in the firewall.

### 5. Mobile app

```bash
cd mobile
npm install
npx expo start            # scan the QR code with Expo Go (Android / iOS), phone on the same Wi-Fi
```
The app assumes the backend runs on the PC that serves it (`http://<that PC's IP>:8000`), so a phone on the same
Wi-Fi needs no setup; otherwise set **Réglages → Adresse du serveur** = `http://<PC LAN IP>:8000` → **Tester**.
On a PC with several network adapters (VMware, Tailscale...), start Metro with the Wi-Fi address:
`set REACT_NATIVE_PACKAGER_HOSTNAME=<Wi-Fi IP>` (Windows) before `npx expo start`. Phone browser: `http://<Wi-Fi IP>:8081`;
Expo Go: `exp://<Wi-Fi IP>:8081`.
The app uses Reanimated 4, Gesture Handler, react-native-svg, expo-blur, expo-haptics and expo-image, which Expo Go
for SDK 57 ships; if Expo Go reports a native-module mismatch, make a development build instead
(`npx expo run:android`, or `npx eas-cli@latest build --profile development`).
Standalone Android build: `npx eas-cli@latest build -p android --profile preview` (Expo account) or
`npx expo run:android` (Android Studio). Web preview for development: `npx expo start --web`.

### GPU memory budget (one GPU for everything)

| Component | Approx. VRAM |
|---|---|
| bge-m3 embedder + bge-reranker-v2-m3 (retrieval API, fp16) | 2–3 GB |
| MiniCPM5-2B Q4 (Ollama) / bf16 (vLLM) | ~2.5 GB / ~5 GB |
| d1-3B bf16 | ~7 GB |
| YOLO11s + AST | < 1 GB |

Everything local fits on a 12–16 GB card; with less, use OpenRouter for d1 (`DECISION_BACKEND=openrouter`).

## How the agents decide

- **Intake / Router**: validates the photo / recording / codes, fills the vehicle from the form, the LLM and a
  catalog match (`208` ⇒ Peugeot), asks for the make and model if missing (the app can continue anyway),
  and runs only the branches that have input.
- **Vision**: YOLO11s (`best_R4.pt`, round 4: validation precision 0.79, recall 0.84, mAP50 0.88 as stored in
  the checkpoint) finds lit lights; their colour is read from the pixels (red / amber / green / blue / white),
  falling back to the light's usual colour. `VISION_BACKEND=vlm|both` uses a vision LLM instead / as well.
- **Audio**: fine-tuned AST, 16 kHz mono, 10.24 s windows; below `AUDIO_MIN_CONF` (0.5) the result is
  "uncertain"; a label that does not match the recording situation (idle / start-up / braking) is flagged.
- **Diagnostic (RAG)**: rewrites the question with the hand-off prompt, searches the manuals filtered by
  make / model / year, looks up fault codes (OBDex) and light rules, and asks the LLM for ranked hypotheses that
  cite evidence ids (S manual, D code, L rule, V photo, A sound).
- **Critic / Safety** (hard rules in code, models cannot override them): red light ⇒ stop, flashing engine light ⇒
  stop; hypotheses without valid evidence, placeholders or invented fault codes are removed; uncertain sound or a
  relaxed vehicle filter lowers confidence; d1-3B checks that each hypothesis is supported by its evidence,
  rates urgency (it can only raise it) and confirms the detected lights on the photo; nothing above "low" ⇒ "uncertain".
- **Writer**: the LLM writes the driver's message in the driver's language (French or English); urgency, safety
  message, uncertainty and disclaimer are fixed texts; driving / restarting advice is removed under "stop"; d1
  checks that the message is faithful to the verified facts and safe, otherwise the verified wording replaces it.
  The work order is built from the Critic's output.

Every LLM step has a rule-based fallback, so a diagnosis is always returned; `llm_used` in the result says which
steps used a model.

## API

| Method | Path | |
|---|---|---|
| POST | `/api/diagnoses` | multipart: `payload` (JSON: text, vehicle{make,model,year,mileage,fuel}, dtc_codes[], audio_context, lights_flashing, lights_selected[] (light ids ticked in the app), ui_language, allow_incomplete), `photo`, `audio` → `{id}` |
| GET | `/api/diagnoses/{id}` | `{status: queued/running/needs_info/done/error, steps[], stage, partial, result}` — `partial` holds each finished agent's output while the graph runs (vision boxes, audio ranking + envelope, sources, urgency) |
| GET | `/api/diagnoses/{id}/report.pdf`, `/photo` (`?raw=1` for the un-annotated photo), `/audio`, `/spectrogram.png` | work order, photo, recording, spectrogram image |
| POST | `/api/diagnose` | same input, synchronous |
| GET | `/api/catalog/makes`, `/api/catalog/models?make=` | vehicle catalog for the app |
| GET | `/api/health` | LLM, retrieval, decision model, vision, audio |

Optional shared secret: `APP_API_KEY` in `.env`, same value in the app settings.

## Tests and tools

```bash
cd mobile && npx tsc --noEmit && npx expo lint && npx expo-doctor && cd ..   # app checks
cd backend
python -m pytest -q                                            # 26 tests, no server needed
python scripts/smoke_run.py --photo tests/assets/dashboard.jpg --audio tests/assets/engine_idle.m4a \
    --context idle --text "Le voyant rouge d'huile est allumé" --make Peugeot --model 208 --year 2019
python scripts/api_run.py --url http://localhost:8000 --photo tests/assets/dashboard.jpg --text "..."   # through the API
python scripts/classify_audio.py my_recording.m4a               # the audio model alone
python decision_server.py --fake                                # decision server without the model (tests)
```

## Limitations

- Tested end to end from a laptop against the real Qdrant on the RAG PC (101,288 points, over Tailscale) with
  OpenRouter (ling-3.1-flash + liquid/d1), and the app in a phone-sized web preview. Not yet tested on a real phone
  (Expo Go) nor measured on many real dashboard photos and phone recordings; do that on the RAG PC.
- French and English only.
- The YOLO model knows 10 lights; others (door, seat belt, fuel...) are ignored by design.
- The light rules and keywords (`garage_agent/data/warning_light_rules.json`) are hand-written:
  have a mechanic review them.
- Pre-diagnosis only: the app never replaces a mechanic's inspection.
- Brand logos (`mobile/assets/brands/`) come from the open car-logos-dataset (github.com/filippofilip95/car-logos-dataset),
  trimmed to 256 px; they are trademarks of their owners, shown only to identify the brand.
