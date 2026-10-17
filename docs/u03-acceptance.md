# U-03 — acceptance record (2026-10-18)

Issue: `issues/U-03-agent-http-retrieval.md`. Slices A (HTTP seam + citations), B (OBDex in
report/PDF), C (app-local RAG deleted) — TDD per slice, RED→GREEN, all under
`backend/tests/` (20 tests; package previously had none).

## Acceptance criteria

| # | Criterion | Evidence |
|---|-----------|----------|
| 1 | No in-process embedder/reranker or vector-DB client in the diagnostic package | `backend/car_diag/rag/` deleted; `config.py` drops `QDRANT_*`/`EMBED_MODEL`/`RERANK_*`/`RETRIEVE_K`/`RERANK_K`; lock test `tests/test_no_inprocess_retrieval.py` imports `car_diag.graph` in a fresh interpreter and asserts `qdrant_client` / `sentence_transformers` / `car_diag.rag*` never enter `sys.modules` |
| 2 | Page-level citations (manual, page, section) end-to-end into the report | `Evidence` gains `header` / `doc_type` / `citation`; `search()` builds `"<make> <model> (years) · <section> (p.N)"` sources; report `mechanic.evidence[]` carries the structured payload, hypothesis `sources[]` and the PDF carry the page line (`(p.17)` asserted via `pdftotext` in `test_writer.py`); live run: `docs/u03-e2e-report.json` → `mechanic.evidence[*].source` e.g. `"Peugeot 208 (2019-2020) · Instruments de bord > Témoins lumineux (p.15)"` |
| 3 | Report + PDF embed full OBDex records for mentioned DTC codes | `diagnostic_node` fetches `GET /dtc/{code}` per code and merges the record over the kept structural `dtc_family` decode (`state["dtc_records"]`); writer embeds `mechanic.dtc[]` in the JSON and renders title / common causes (+likelihood) / symptoms / repair estimate per code in the PDF (`dtc_pdf_lines`); live run: `docs/u03-e2e-report.json` → `mechanic.dtc[0]` = P0301 full OBDex record; `pdftotext` of the run's PDF shows the complete block |
| 4 | App-local RAG code, collection default, corpus layout gone | `rag/ingest.py` + `rag/retriever.py` + `__init__.py` deleted; `car_manuals` default gone from `config.py` and `.env.example`; the `data/docs/<make|all>/<system>/` layout was untracked (never in git, no `data/` dir) — nothing left to delete; repo-wide grep: `qdrant_client`/`sentence_transformers`/`car_diag.rag` no longer referenced by `backend/` |
| 5 | Existing suite passes; a graph run returns cited evidence + OBDex records | backend suite 20/20, retrieval suite 16/16 (both run 2026-10-18); live run through the compiled graph (intake → diagnostic → critic → writer) against the **live** :8010 service (`manuals_structure`, 101,417 pts): 6 cited passages + P0301 OBDex record, report JSON `docs/u03-e2e-report.json`, PDF `/tmp/u03_e2e/outputs/diag_20261018_003042.pdf` (not committed, binary) |

## Run conditions / limitations (KNOWN)

- LLM seams were mocked in the live run: the model API key lives in `backend/.env`, which
  agent tooling may not read, and invoking the single-stream local 27B from a test would
  violate the local-model discipline. Retrieval (`/search`, `/dtc`), critic hard rules,
  writer and PDF render were all real. Critic used its lexical fallback (d1-3B not cached,
  `HF_HUB_OFFLINE=1`) — it correctly flagged the cited passages as not supporting the
  coil-failure claims and capped confidences at 0.35.
- `backend/.env` (user-owned) may still contain stale `QDRANT_*` / `EMBED_MODEL` /
  `RERANK_MODEL` vars — inert: `config.py` no longer reads them. New knobs:
  `RETRIEVAL_URL` (default `http://localhost:8010`), `RETRIEVAL_LIMIT` (default 6).
- `retrieval.light()` is exposed by the seam but has no consumer yet: the ticket names
  `/light` as part of the contract and the service documents it "for the Critic / Safety
  Agent"; converting the critic's hardcoded `ALWAYS_STOP_LIGHTS` rules to the service's
  `/light` is a follow-up slice, not U-03.
- `doc_types=["warning_light"]` is passed whenever a warning light is perceived (the one
  clean systems→doc_type mapping the corpus supports). Reviewer-noted edge: a lit light
  plus a non-light query constrains search to `warning_light` docs; the corpus is
  light-majority and the mapping is the ticket's own example, so this was kept.

## Review

Two-axis review (code-review skill, sequential per single-stream constraint,
`qwen-reviewer` per repo AGENTS.md):
- **Standards**: no hard violations; ADR-0001 honored (grep-verified + lock test).
  Applied: `pdftotext` test now no-ops without poppler-utils. Judgement calls kept:
  `light()` seam (ticket-named contract), `citation`/`dtc_records` as bare dicts (opaque
  service passthrough — modelling them is speculative until the UI slice).
- **Spec**: AC1–AC4 pass; AC5 closed by the live run above. Findings: `light()` follow-up
  (LOW, recorded), `doc_types` trigger (MEDIUM, kept by design — see KNOWN above).
