# U-06 — Model providers: selectable hosted or local, validated, persisted default

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md`

## What to build

Model choice becomes a setting, not code (PRD section C): per role — `llm` (intake
extraction, reformulation, hypotheses, writer) and `vlm` (vision cross-check) — the operator
picks either a **hosted** provider (base URL + API key + model name, any
OpenAI-compatible server) or a **local** one (registered in the local model server).

- **Configuration surface:** the existing environment-variable surface is kept and its
  defaults changed from the dead defaults (a port with no listener, a model name the local
  server does not serve) to models that are actually served. A provider is
  `(base_url, api_key, model, capabilities)` where capabilities include `vision`.
- **Allow-list + validation:** the backend exposes `GET /diag/models` (role → configured
  allow-list + current default) for the UI picker, and `POST /diag/models/default` to set
  the **persisted default** (backend-owned settings file; new runs use it, a
  per-conversation override from the picker still wins for that conversation only).
  Per-request overrides are validated against the allow-list — unknown model → 4xx with the
  allowed list, never a silent fallback, so a typo cannot silently break a diagnosis.
- **No mixed generations:** a run's model override applies to **all LLM calls of that run**
  (intake extraction, reformulation, hypotheses, writer), never mixed mid-run.
- **Local VLM story wired:** `openbmb/MiniCPM-V-4.7-1B` (GGUF + its mmproj) is registered in
  the local model server (a start script in the existing `~/scripts/` pattern + a registry
  entry) and can be selected as the `vlm` role's model — vision works with minimal
  GPU/latency cost. (Verify the exact GGUF/mmproj tags at wiring time.)
- **The local 9B is documented as vision-capable** (its start script loads a vision
  projection) and can serve as the local VLM; the stale UI comment claiming the opposite is
  corrected as part of this work.

## Acceptance criteria

- [ ] Unknown model override → 4xx with the allowed list; a valid override is used for every LLM call of the run (no mixing mid-run)
- [ ] `GET /diag/models` reflects the configured allow-list + current default; `POST /diag/models/default` persists and new runs pick it up
- [ ] Environment defaults point at actually-served models (no dead port, no unserved model name)
- [ ] MiniCPM-V is registered in the local model server and selectable as the `vlm` role; the 9B model is documented as vision-capable; the stale comment is corrected
- [ ] Hosted-provider selection (base URL + key + model) works end-to-end for both roles

## Blocked by

- [ ] U-05 (the endpoints and the per-request override surface live in the backend service)

## User stories

9 (text LLM by base URL/key/model), 10 (same for the VLM), 11 (small local VLM registered and usable), 12 (picker populated from the allow-list), 13 (unknown override rejected clearly), 14 (9B documented as vision-capable), 33 (override applies to all LLM calls of a run), 40 (persisted default + per-conversation override).
