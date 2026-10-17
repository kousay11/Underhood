# Manuals collection: A/B decision and drop of `manuals_recursive`

Recorded 2026-10-17 (U-01), per the operator decision of 2026-10-17.

## Decision

The live collection is **`manuals_structure`** (structure chunking) only. The A/B
competitor **`manuals_recursive`** (recursive chunking) is **dropped** via the Qdrant API.

Rationale: the A/B comparison was never measured — the HANDOFF.md checklist row for the
comparison is blank, so no hit@k / MRR numbers exist that would make `manuals_recursive`
the winner. Keeping the loser collection doubled storage and kept a dead ingestion path
alive. The structure collection is the one the retrieval service reads by default
(`GA_COLLECTION=manuals_structure`).

## Point counts at drop time (measured 2026-10-17, live service)

| Collection | Points | Indexed vectors (dense+sparse) | Vector size |
|---|---|---|---|
| `manuals_recursive` (dropped) | 132,739 | 265,478 | 1024, Cosine, +sparse (idf) |
| `manuals_structure` (kept) | 101,288 | 200,632 | 1024, Cosine, +sparse (idf) |

## Action performed

- `DELETE /collections/manuals_recursive` against the live service — result `true`, status `ok`.
- Verified afterwards: exactly one collection remains (`manuals_structure`).

No comparison metrics were archived (none were ever recorded). If an A/B re-run is ever
wanted, re-ingest `manuals_recursive` from `knowledge/units_*.jsonl.gz` with
`retrieval/ingest_qdrant.py` and run `retrieval/evaluate.py` before and after, as the
Testing Decisions prescribe.
