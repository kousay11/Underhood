# ADR-0001 — One retrieval system; the process boundary is the GPU residency boundary

Status: accepted (2026-10-17, operator decision)

## Context

Two retrieval systems coexisted: the handoff retrieval service (embedder + reranker
resident, HTTP `/search`/`/dtc`/`/light` over one Qdrant collection) and an app-local
in-process RAG inside the diagnostic package (its own ingest script, in-process
embedder + cross-encoder, no corpus, no live collection). Running a second embedder and
reranker inside the diagnostic backend would double GPU residency (~2.5 GB extra VRAM)
and fork the corpus ownership between two code paths.

## Decision

The handoff retrieval service is the one retrieval system. The diagnostic agent
retrieves over its HTTP contract only. The process boundary of the system **is** the GPU
residency boundary: a model lives in the process that owns the GPU memory for its whole
lifetime, and processes do not load each other's heavy models.

## Consequences

- The app-local RAG (ingest + in-process retriever, `car_manuals` default, `data/docs/`
  corpus layout) is deleted (slice U-03, after its last consumer — the diagnostic node —
  is converted to the HTTP contract).
- The retrieval service keeps its lock + startup warm-up (U-02/E4); the backend never
  loads an embedder or reranker.
- In-process retrieval in the diagnostic backend is rejected as a design, not just as
  dead code: any future retrieval capability lands in the retrieval service.
