# U-05 — Backend service: one endpoint, a stream, an interrupt, a PDF; CLI and perception service deleted

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md`

## What to build

The agent graph becomes the only diagnostic engine, served as a backend service (PRD
section B). The web UI becomes a thin streaming client against this seam; the CLI and the
standalone perception service are deleted.

- **New FastAPI service** (reuses the port freed by deleting the standalone perception
  service; web proxy prefix for it is the single backend prefix, replacing the old
  retrieval/perception/LLM proxy entries). Its public interface:
  - `POST /diag/run` — multipart: free text, optional dashboard image, optional audio clip,
    vehicle free-text, DTC codes, optional audio context (idle/start-up/braking), optional
    measurements (engine-off / running battery voltage — fed into the observations),
    language, optional per-request model overrides. Returns an **SSE stream** of node state
    updates (intake → vision/audio → diagnostic → critic → writer) followed by a final
    `report` event (client summary, mechanic work order, urgency, safety flags,
    uncertainty, report id).
  - Interrupt handling: when intake's `interrupt()` fires, the stream emits an `interrupt`
    event with the question and the missing list; the client posts the answer back
    (`POST /diag/resume` with the run id) and the same run continues — the graph keeps its
    checkpointer so perception work is not re-run after a resume.
  - `GET /diag/reports/{id}.pdf` — the writer stores the PDF on disk; the report event
    carries only its id; the UI fetches the bytes on demand.
  - `GET /diag/health` — liveness plus which heavy models are currently resident.
- **Perception moves into the backend:** the dashboard photo and engine clip arrive in the
  one multipart diagnosis request; the perception nodes run in the backend process through
  the model manager's handles (YOLO + AST — the same weights, now one process instead of
  two). The standalone perception service and its process are deleted.
- **The CLI entry point is deleted.** The service is the only caller of the graph — one way
  to run a diagnosis.
- The stream contract is **tested with a scripted graph** (nodes replaced by fakes that emit
  fixed state updates): SSE event order, the interrupt/resume round-trip, and the final
  report event shape. This is the contract the UI is built against.
- The product-UI gap is accepted: the old chat UI stops working at this slice and is
  replaced by the UI slice (U-07).

## Acceptance criteria

- [ ] `curl POST /diag/run` with text + dashboard photo + engine clip returns the ordered SSE node events and a final report event; the PDF is downloadable by report id
- [ ] A missing vehicle/symptom input produces an `interrupt` event; `POST /diag/resume` continues the run and perception work is not re-run (checkpointer behaviour verified)
- [ ] Stream-contract tests (scripted graph) green: event order, interrupt/resume round-trip, report event shape
- [ ] The CLI entry point and the standalone perception service are gone; YOLO + AST load in the backend process (one copy each); the graph has exactly one caller (the service)
- [ ] `/diag/health` reports liveness + resident heavy models

## Blocked by

- [ ] U-03 (the agent retrieves over HTTP — no in-process retrieval models in this process)
- [ ] U-04 (model manager owns the in-process model lifecycle)

## User stories

3 (critic + safety rules on every diagnosis), 4 (written pre-diagnosis + PDF), 5 (missing-info asked in chat), 6 (step-by-step progress), 19 (one fewer service + one fewer model copy), 20 (one upload endpoint), 21 (YOLO default preserved), 22 (no CLI entry point), 34 (resumable interrupt), 35 (service contract documented as the seam), 36 (urgency from the critic, not client heuristics).
