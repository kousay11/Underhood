# U-04 — Model manager, residency policy, retrieval warm-up

**Label:** ready-for-agent
**Parent:** `PRD-garage-augmente-consolidation.md`

## What to build

GPU residency becomes a policy owned in one place (PRD section D): a single model-manager
module in the diagnostic package owns the lifecycle of the heavy in-process models, and the
retrieval service stops double-loading under concurrency.

- **Model manager:** device/dtype selection, lazy load on first use, explicit unload, and the
  residency policy — **the VLM and the critic are never resident at the same time**; loading
  one evicts the other (model released + CUDA cache cleared), in the manager, in one place.
  The interface is the set of handles the agents already need (critic, vlm, audio, yolo) —
  each call returns a ready handle; agents never manage torch state themselves.
- **Adapters behind the handles (v1):** the vlm handle is the `external` adapter only
  (HTTP to the configured OpenAI-compatible provider — the local VLM is a separately served
  process); the critic handle is the in-process adapter (the decision model's API is not
  OpenAI-compatible) plus the existing lexical fallback; audio/yolo go through the same
  seam (small, no eviction). The in-process VLM adapter is a documented future slot, not
  built now.
- **Policy is implemented and tested with fake handles** (record load/evict calls):
  laziness (nothing heavy loads before first use), mutual exclusion (loading the VLM evicts
  the critic and vice versa), and the health endpoint reporting the resident set. In v1 with
  an external VLM the policy is trivially satisfied — the rule exists so a future
  in-process VLM lands with it already in place.
- **Retrieval service:** the lazy state gets a module-level lock with double-checked init
  and a **startup warm-up** (models load during service start, not at first request) — the
  fix for the double-load spike (~2.5 GB per extra copy) on concurrent first-requests.
- The process boundary is the residency boundary: the retrieval service keeps its embedder +
  reranker in its own process; importing the retrieval models into the diagnostic process is
  rejected.

## Acceptance criteria

- [ ] Fake-handle tests green: nothing heavy loads before first use; loading the VLM evicts the critic and vice versa; the health endpoint reports the resident set — no real weights in tests
- [ ] The retrieval service warms up at startup under the lock; concurrent first-requests cannot double-load (verified by test or measured timing)
- [ ] Agents obtain all models through the manager's handles (no direct model construction left in agent code)
- [ ] The health endpoint(s) report which heavy models are currently resident

## Blocked by

- [ ] U-01 (paths)

## User stories

15 (VLM ⊕ critic never co-resident), 16 (lazy loading), 17 (health reports resident models), 18 (startup warm-up under a lock).
