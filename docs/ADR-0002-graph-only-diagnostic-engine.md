# ADR-0002 — The agent graph is the only diagnostic engine; the UI is a thin streaming client

Status: accepted (2026-10-17, operator decision)

## Context

The pipeline was split across processes and clients: a standalone perception service
(:8011), a CLI entry point, and a web client that re-ran parts of the pipeline in the
browser (client-side rewrite/diagnose prompts, perceive → rewrite → search → diagnose
phase orchestration). Three callers of the same engine, with the browser holding prompt
logic and orchestration state that the backend already owns.

## Decision

The LangGraph agent graph (intake → perception → diagnostic → critic → writer) is the
**only** diagnostic engine. A single backend service wraps it and streams its state to
the UI (SSE: node updates, `interrupt`/`resume`, final `report`). The web client renders
what the stream emits — it owns presentation, not pipeline logic. The CLI and the
standalone perception service are deleted.

## Consequences

- One way to run a diagnosis (the backend's `POST /diag/run`), which is what keeps the
  engine testable at a single seam (the stream contract).
- Client-side prompts and orchestration phases are deleted; the UI's contract is the
  stream event shape plus `/diag/models`, `/diag/reports/{id}.pdf`.
- Interrupt/resume round-trips through the backend so the graph's checkpointer keeps
  perception results across a pause; the browser never replays graph state.
- A future client (mobile, API consumer) is another thin stream client, not another
  pipeline.
