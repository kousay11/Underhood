# U-07 — UnderHood UI: the thin client (wizard, stream, both result views, picker, PDF)

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md`

## What to build

The web app becomes the thin **UnderHood** client (PRD section B + UI decisions): the
browser loses the pipeline and becomes an upload → stream → render client, rebranded per the
design in `assets/` (logos, backgrounds, 16 design screens — the source of truth for the
look: dark theme, cyan/purple glow, mobile-first).

- **Design system + branding:** theme tokens from the design screens; the UnderHood logo is
  `assets/underhood_emblem.png` (the lockup/wordmark PNGs are its light/dark text variants),
  backgrounds from `assets/bg_*.png`; FR/EN switch; the app is named UnderHood everywhere
  (title, copy, PDF header).
- **Flow per the design screens:** welcome (driver / mechanic persona) → home (corpus stats
  — manual count, brand count, light count — and the "New diagnosis" CTA) → the 5-step
  wizard:
  1. **Vehicle** — brand grid (26 brands from the vehicle catalog; KNOWN gap: no brand-logo
     assets exist — this slice decides text badges vs sourced logos), year, mileage.
  2. **Symptoms** — quick symptom picks, OBD-II fault code entry (several allowed),
     optional measurements (engine-off / running battery voltage) → the new optional
     structured field on the run request.
  3. **Lights** — dashboard photo (camera / gallery) + tap-the-lights grid (no photo
     needed).
  4. **Sound** — 10 s engine clip.
  5. **Review** → `POST /diag/run`.
- **Stream rendering:** step-by-step progress (perception → retrieval → hypotheses →
  safety check → report) from the SSE stream; the intake's missing-information question is
  asked **inline** in the flow and answered in place (`POST /diag/resume`) — the run
  continues without re-running perception.
- **Result page:** the urgency hero comes from the **critic's calibrated decision plus the
  hard rules** (STOP / SOON / MONITOR) — no client-side urgency heuristics. "For you" view:
  plain summary, warning-light explanations, likely causes, evidence cards with page-level
  citations (manual, page, section), OBDex DTC cards (full records: causes, symptoms,
  repair estimate), PDF download button. "Mechanic" tab: vision detections (boxes +
  measured colour), audio label, ranked hypotheses with support scores, quality/uncertainty,
  the work order.
- **Model picker:** persisted default + per-conversation override, populated from the
  backend's allow-list; the backend's 4xx on unknown models is surfaced.
- **Deletion (the browser loses the pipeline):** the client-side rewrite/diagnose prompts,
  the client orchestration (perceive → rewrite → search → diagnose), and all direct
  LLM / retrieval / media calls are removed; the proxy exposes only the backend prefix. The
  client-side mojibake display fix stays in the client (rendering concern; server-side move
  is a follow-up). **Minimal diff by rule:** reuse the existing component structure (cards,
  badges, urgency banner, DTC/result cards) and the Tailwind setup — change only what the
  design and the backend-only contract require.

## Acceptance criteria

- [ ] Full driver flow in the browser per the design screens: wizard → stream progress → inline interrupt (when asked) → resume → urgency hero + "For you" view with page-level citations + PDF download
- [ ] The "Mechanic" tab renders vision boxes / audio label / ranked hypotheses with support scores / quality / work order from the report event
- [ ] The model picker offers the persisted default + per-conversation override from the backend allow-list; unknown models cannot be selected and a backend rejection is displayed
- [ ] No client-side prompts, orchestration phases, or direct LLM/retrieval/media calls remain (grep-clean); the dev proxy exposes only the backend prefix
- [ ] The app is branded UnderHood per `assets/` (title, logo, backgrounds); manual browser walkthrough of the full flow (the established pattern) passes with a clean console

## Blocked by

- [ ] U-05 (the stream/interrupt/resume/PDF contract the UI is built against)
- [ ] U-06 (the model-picker endpoints)

## User stories

4 (pre-diagnosis + PDF in the UI), 5 (missing info asked in the flow), 6 (step-by-step progress), 7 (page-level citations), 8 (full OBDex DTC cards), 12 (picker from the allow-list), 23 (browser stops containing prompts/pipeline logic), 33 (per-conversation override applies to the whole run), 34 (resumable interrupt from the UI), 36 (urgency from the critic), 40 (persisted default + override), 41 (PDF download), 43 (UnderHood branding per `assets/`), 44 (measurements entered and used).
