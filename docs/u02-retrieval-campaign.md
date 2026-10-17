# U-02 — Retrieval defect campaign: measurements & record (2026-10-17)

Single re-ingestion of `manuals_structure` bundling E2 + E3 + E5b, the truncation-impact
scan, and the before/after harness runs. Companion to
`issues/U-02-retrieval-defect-campaign.md` and PRD section E.

## Changes

| Item | Change | Where |
|---|---|---|
| E2 | `NO_DEPLURAL = {"chassis", "tapis"}` — base forms ending in `s` are no longer de-pluralised. `tokens()` is shared by index (`bm25_doc`) and query (`bm25_query`), so both sides are identical by construction | `retrieval/retrieval.py` |
| E3 | `tid()` uses the full 32-bit MD5 space (dropped the `& 0x7FFFFFFF` mask) | `retrieval/retrieval.py` |
| E5b | `chunk_budget(window, margin, header_tokens)`; `chunks_of` reserves the header's token count and splits when `header + chunk > window − 32`. No page is embedded past the window | `retrieval/ingest_qdrant.py` |
| E5a | `stable_count()` — after the final flush (`wait=False`), poll the collection count until stable (2 reads, 2 s interval, 120 s bound) before reporting | `retrieval/ingest_qdrant.py` |
| E1 | REVIEW.md ledger corrected: 3.1 refuted (aux rule is right), 3.2 refuted as written + real low-impact class documented, 3.3 / 3.5 / 4.1 marked fixed | `knowledge/REVIEW.md` (gitignored corpus dir) |
| tests | new pytest suite, 11 tests, CPU-only, no GPU / Qdrant: aux cases, exception-list words, 32-bit range, collision behaviour on a 100k synthetic vocab, chunk budget + no-truncation property, stable count | `retrieval/tests/` |
| harness | `evaluate.py --device` (GPU was occupied); +4 regression queries: niveau/niveaux family (E1 refutation guard), `chassis`, `tapis` (E2 exception words) | `retrieval/evaluate.py`, `retrieval/test_queries.example.jsonl` |

Run the suite: `cd retrieval && ../.venv/bin/python -m pytest tests/ -q`

## Truncation impact scan (before re-ingestion, tokenizer only)

Corpus `units_core` = 98,377 units, BGE-M3 tokenizer, window 1024, margin 32:

- old single-chunk pages (body ≤ 1000 tokens): 97,206
- long pages (already split at 800/80): 1,171
- **actually truncated in the old index** (single chunk, header + body > 1024): **31 pages (0.03 %)**
- **re-chunked under the new budget** (single chunk, header + body > 992): **129 pages (0.13 %)**

Long pages are unaffected: new split size = `min(800, budget)` with
`budget = 992 − header_tokens ≥ ~880` (headers ≤ 300 chars), so the 800/80 split is
byte-identical. No orphan points are possible: the new chunk-ID set ⊇ the old one
(single→multi only adds indices; multi→multi is identical).

## The single re-ingestion (GPU, one corpus pass)

```
PYTHONPATH-free: cd retrieval && HF_HUB_OFFLINE=1 ../.venv/bin/python ingest_qdrant.py \
  --input ../knowledge/units_core.jsonl.gz ../knowledge/warning_lights_kia.units.jsonl.gz \
  --collection manuals_structure --chunking structure --device cuda --batch 32
```

No `--recreate` (collection kept serving; deterministic uuid5 point IDs → new points replace
old by ID). Stale state file deleted beforehand for a clean start.

- before: 101,288 points → after: **101,417 points**; delta **+129 = exactly the 129 re-chunked pages**
- final reported count polled until stable (E5a): **reported 101,417 = live `points_count` 101,417** (no lag)
- token space: live sparse indices now reach **4,294,339,149 ≥ 2³¹** (old collection max
  was 2,147,241,297 < 2³¹) → E3 in effect
- dense vectors: full re-encoding on the same GPU (5090, fp16) → dense space unchanged in kind

## Harness (15 queries, k=5, full pipeline; rerank on CPU because the GPU was occupied)

| run | index | query code | hit@5 | MRR | ms/query |
|---|---|---|---|---|---|
| before (2026-10-17, pre-re-ingestion) | old (31-bit IDs, old chunking) | old | 0.867 | 0.833 | 16,371 |
| after (post re-ingestion) | new (32-bit IDs, E5b chunking) | new | 0.867 | 0.833 | 17,296 |

Raw reports: `u02-harness-before.json`, `u02-harness-after.json` (same directory).

Interpretation: scores are unchanged on this 15-query set — expected, because the dense +
rerank legs dominate ranking and the fixes are correctness fixes (token space, no truncation,
exact counts). The 4 regression queries (niveau/niveaux family, chassis, tapis) all still hit
after the re-ingestion, which is the guard the campaign is about: the token-space change may
never degrade what matched before, and identical-surface matching for the exception words
survives the index/query fold change.

## Notes / KNOWN

- The broader self-consistent -s-ending class measured by the corpus scan (après ≈ 31k,
  secours ≈ 13k, jamais ≈ 8.7k, toujours ≈ 7.8k, temps ≈ 7.7k, poids ≈ 4.9k, …) is left
  unchanged by PRD decision: index and query fold identically, so identical-surface matching
  is unaffected and there is no cross-form damage; widening the exception list needs a PRD
  change.
- `qdrant-client 1.19.1` vs server `1.17.0` version warning: pre-existing, harmless.
- The `:8010` embed service now runs with **CPU fallback** (2026-10-17): `pick_device()`
  chooses CUDA only when the GPU has ≥ `GA_MIN_FREE_MB` (3000) free MiB, else CPU; force with
  `GA_DEVICE=cpu|cuda`. Verified live with the GPU occupied by the local LLM server:
  `/health` → `device: cpu`, full `/search` pipeline (derja query + rewrites, filter,
  hybrid, rerank) works, ~15 s/query on CPU. Restart: `cd retrieval && HF_HUB_OFFLINE=1
  ../.venv/bin/python -m uvicorn embed_api:app --host 0.0.0.0 --port 8010`. `/search` contract
  unchanged.
