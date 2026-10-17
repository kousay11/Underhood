# U-01 — Repo restructure, venv consolidation, dead-weight deletion, A/B collection drop

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md` (root; moves to `docs/` as part of this slice)

## What to build

The repository tree becomes the target layout from PRD section H: the product areas sit flat at
the root — the backend (diagnostic package + service entry), the web UI, the retrieval engine,
the knowledge (corpus + structured knowledge), the live database, the model weights, the
training material, the branding assets, the documents.

- Everything in the H moves table moves (renames only; behaviour unchanged). The code churn is
  the one-line data-dir default, the CWD-relative weight paths, and the one-line `sys.path`
  pin in the new backend server entry.
- Everything in the F delete table is deleted: the duplicate/zip/non-best weight copies,
  dev screenshots, tool caches and session residue (incl. the stale `.pyc` of a module that no
  longer exists), the stale todo list, the empty corpus skeleton. The raw audio dataset is NOT
  deleted — it moves with the training tree.
- Python venvs: 3 → 2. The training venv becomes `training/.venv/`; the product venv is
  **recreated with `uv`** at the root (it is a verified superset of the retrieval dependency
  set); the retrieval-only venv is deleted (~4.7 GB saved). The root swap is sequenced: the
  8.3 GB training venv leaves before the product venv lands at the root. Venvs are recreated,
  never moved (baked shebangs).
- Qdrant: its storage is a **bind-mounted directory inside the repo** (~1.8 GB), not an
  external docker volume. Service down → compose + storage + snapshots move to `qdrant/`,
  the compose volume path re-points to the new storage dir → service up → verified.
- A/B collection: record the operator decision + the point count in `docs/`, then drop the
  recursive A/B collection via the Qdrant API. Exactly one collection remains live
  (decision: the structure collection only — no comparison numbers were ever recorded, so
  there is nothing else to archive).
- New root README: run order, before/after service topology table, the "services start from
  the repo root" convention. ADR-0001 (one retrieval system; the process boundary is the GPU
  residency boundary) and ADR-0002 (the agent graph is the only diagnostic engine; the UI is
  a thin streaming client) recorded under `docs/`.

## Acceptance criteria

- [ ] Tree matches the H target layout (backend/, web/, retrieval/, knowledge/, qdrant/, models/, training/, assets/, docs/, root `.venv/`, root README.md)
- [ ] Retrieval service `/health` green when started from the consolidated root venv; exactly two venvs remain
- [ ] Qdrant serves from `qdrant/` (compose + storage); exactly one collection remains; decision + point count recorded in `docs/`
- [ ] All F-delete items are gone (weight duplicates + zip + non-best checkpoint ≈ 2.6 GB, screenshots, caches, stale `.pyc`, todo); exactly one copy of each weight the code loads remains, at the path the code reads
- [ ] Root README documents run order + before/after topology; ADR-0001/0002 present

## Blocked by

None — can start immediately.

## User stories

31 (duplicate weights), 32 + 42 (A/B collection), 38 (topology documented), 39 (tree separation).
