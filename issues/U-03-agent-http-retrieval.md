# U-03 — Agent retrieves over HTTP; app-local RAG deleted; OBDex records in the report

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md`

## What to build

One retrieval system (PRD section A): the diagnostic agent retrieves exclusively over HTTP
from the handoff retrieval service, and the dead second RAG disappears.

- The diagnostic agent's retrieval call becomes the retrieval service's `/search` contract
  (plus `/dtc` and `/light` for the structured lookups). No new corpus, no new collection, no
  new embedding or reranker models in the diagnostic process.
- The agent's reformulation output keeps its `systems` list (it still shapes the query text
  and the report), but `systems` no longer drives a vector-database filter — the corpus has
  no such metadata axis. Where a system maps cleanly to a corpus `doc_type` (e.g.
  light-related queries → `warning_light`), the agent may pass it; otherwise the query text
  carries the system and hybrid search + rerank do the rest.
- **Evidence carries the citation payload:** the agent's evidence objects gain the
  retrieval service's citation fields (manual source, page, section path, doc types) so the
  UI can render page-level citations and the writer can cite them in the work order.
- **The OBDex record becomes the single DTC knowledge source:** the agent keeps the small
  pure structural decoder (letter/generic/subsystem), but the report embeds the full OBDex
  record (title, causes, symptoms, repair estimate) fetched from the retrieval service,
  replacing the bare family labels — in both the JSON report and the PDF.
- **The app-local RAG is deleted:** its ingestion script, its in-process retriever, its
  collection default, and its empty corpus layout. No consumer remains after this slice.

## Acceptance criteria

- [ ] No in-process embedder/reranker or vector-database client left in the diagnostic package — the retrieval service's HTTP contract is the only retrieval seam
- [ ] Evidence objects carry page-level citations (manual, page, section) end-to-end into the report
- [ ] The report and the PDF embed full OBDex records (causes, symptoms, repair estimate) for mentioned DTC codes instead of bare family labels
- [ ] App-local RAG code, its collection default, and its corpus layout are gone from the repository
- [ ] Existing suite still passes; a diagnosis run through the graph returns cited evidence and OBDex records (observable in the report)

## Blocked by

- [ ] U-01 (paths)

## User stories

1 (one retrieval code path), 2 (old private corpus layout removed), 7 (page-level citations), 8 (full OBDex record), 37 (writer embeds OBDex records).
