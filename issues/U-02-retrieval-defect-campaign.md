# U-02 — Retrieval defect campaign: token-space + chunking fixes, measured, single re-ingestion

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md`

## What to build

Fix the documented retrieval defects in one bundle (PRD section E) so index and query can
never disagree, measure before/after, and re-ingest the primary collection exactly once.

- **E2 — -s-ending technical terms:** a small exception list of technical terms whose base
  form ends in `s`, applied identically at index and query time in the tokeniser (cross-form
  merging like the measured `chassis → chassi` stops).
- **E3 — 32-bit token IDs:** the token-ID hash uses the full 32-bit space that Qdrant's
  sparse indices support (drop the 31-bit mask). Strictly more room; nothing else changes.
- **E5b — silent tail truncation:** chunking budgets the string that is actually embedded
  (header + chunk), not just the page body — reserve the header's token count (headers are
  ≤ 300 chars) and split when `header + chunk` would exceed the embedder's window minus a
  margin. No page is silently truncated past the window.
- **E5a — final count lag:** the ingestion final flush waits (or polls the count until
  stable, bounded) before reporting the collection point count, so "done: N points" is true.
- **E1 — REVIEW.md corrections:** the two refuted tokenizer bug entries are corrected where
  the code already behaves correctly (the `aux` rule is right; the real low-impact class is
  documented as E2). The bug ledger becomes trustworthy.
- **New pytest suite** (the repo has none today) around the pure tokenisation functions:
  the aux cases, the exception-list words, the 32-bit range property (`0 ≤ id < 2^32`), and
  collision behaviour on a large synthetic vocabulary. Unit-testable without GPU or Qdrant.
- **Evaluation harness:** extend the example query set with regression queries for the
  tokenisation fixes (the `niveau`/`niveaux` family, the exception-list words), run the
  harness **before and after** the re-ingestion and record both runs.
- **The single re-ingestion** of the primary collection, bundling E2 + E3 + E5b. Before
  re-ingesting, measure how many existing points are actually affected by the truncation
  (corpus scan: body tokens + header tokens over the budget) — the measurement justifies the
  re-ingestion. Point IDs are deterministic, so the re-ingestion is idempotent and the
  service keeps serving during it (new points replace old by ID).

## Acceptance criteria

- [ ] Minimal pytest suite green (no GPU/Qdrant needed): aux cases, exception-list words, 32-bit range, collision behaviour
- [ ] Truncation impact measured before re-ingestion (count of affected points) and recorded
- [ ] Harness run recorded before AND after the re-ingestion (hit@k / MRR per configuration), regression queries included
- [ ] One and only one full re-ingestion of the primary collection; the final reported point count equals the live count (no lag); `/search` contract unchanged
- [ ] REVIEW.md entries corrected (E1 refutation recorded; E2 class documented)

## Blocked by

- [ ] U-01 (the retrieval code lands in `retrieval/` first)

## User stories

24 (pytest suite), 25 (harness before/after), 26 (32-bit space), 27 (count waits), 28 (header budget), 29 (measure affected points), 30 (REVIEW.md corrections).
