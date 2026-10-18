# Context for building the LangGraph agent — Garage Augmenté RAG

You are building a **LangGraph / LLM-chain agent** on top of an already-built car owner's-manual
RAG knowledge base. The vector database is **already ingested and running** — you do not rebuild
it. Your job: implement the agent (query rewrite → retrieval → diagnosis → safety/critique) that
sits on top of the retrieval layer described below.

All facts below were verified on 2026-10-14 on this machine.

## 1. Environment

| Item | Value |
|---|---|
| Working dir | `/home/mohamed/garage_augmente_rag/handoff` (call it `handoff/`) |
| Python env | `handoff/.venv` (3.12; has `qdrant_client`, `sentence-transformers`, `fastapi`, `uvicorn`, `langchain-text-splitters`) — activate with `source .venv/bin/activate` |
| Qdrant | **RUNNING** at `http://localhost:6333` (docker compose: `handoff/docker-compose.yml`, storage dir `handoff/qdrant_storage/`) |
| Retrieval API | `scripts/embed_api.py` (FastAPI) — **NOT currently running**. Start: `GA_COLLECTION=manuals_structure GA_RERANKER=bge-m3 uvicorn embed_api:app --host 0.0.0.0 --port 8010` (run from `handoff/scripts/`) |
| Health checks | `curl http://localhost:6333/collections`, `curl http://localhost:8010/health` |

Env vars the code reads (see `scripts/rag_common.py`):
`QDRANT_URL` (default `http://localhost:6333`), `GA_COLLECTION` (default `manuals_structure`),
`GA_EMBED_MODEL` (default `bge-m3` — **must stay `bge-m3`, ingestion used it**), `GA_RERANKER`
(`bge-m3` | `mini` | `none`), `QDRANT_PATH` (set to run embedded Qdrant from a folder instead of the server),
`GA_DATA_DIR` (default `handoff/data/`).

## 2. What the knowledge base is

Corpus for **AI pre-diagnosis of car faults in the Tunisian market**: 2,019 official car owner's
manuals (PDFs from manufacturer/importer sites), one PDF page or one manual section = one "unit".
Text was extracted, OCR'd where needed, de-duplicated and tagged. Core set (what's indexed):
**98,377 units, ~39.5 M tokens, 68% French / 32% English**, covering 26 makes (Toyota, Hyundai,
Peugeot, Citroën, Renault, Kia, Mercedes, VW, BMW, Ford, Dacia, BYD, …) and the chapters the
project needs: warning lights, breakdowns ("what to do"), maintenance.
Users write in **French, English, Arabic, or Tunisian derja in Latin letters** ("dhaw el moteur
cha3el" = engine light is on, "zit" = oil, "skhana" = overheating).

## 3. Where it's stored

### Vector store (Qdrant, port 6333) — the primary access path
- `manuals_structure` — **101,288 points** — structure-based chunking (one chunk per unit; long units split at ~800 tokens). **Use this one.**
- `manuals_recursive` — 132,739 points — recursive 500-token/50-overlap chunks (comparison collection).
- Each point: two named vectors — `dense` (1024-d, BAAI/bge-m3, Cosine) + `sparse` (BM25 term
  weights, Qdrant IDF modifier). Sparse tokens: lowercased, accents stripped, FR/EN stop-words
  dropped, light de-pluralisation, hashed to 31-bit ids.

Payload fields per point (all present):
- `unit_id`, `text` (chunk text), `header` ("Make Model (years) · section path", embedded in front of the text at embedding time)
- `section_path`, `doc_type` (list of `warning_light` | `breakdown` | `maintenance` — keyword tags, some noise)
- `language` (`fr`/`en`), `source_type` (`official`/`aggregator`), `source_kind` (`manual`/`warning_light_api`)
- `vehicles` (list of `{make_key, model_family, model_keys[], year_min, year_max}` — every vehicle this exact text appears in), flattened as `make_keys`, `model_keys`, `year_min`, `year_max`
- `citation` `{doc_id, make, model, year_min, year_max, page, source_type, source_url, file, doc_format, language}` — the source manual to cite in answers
- `occurrences`, `ocr` (bool), and Kia warning lights only: `color`, `light_code`, `image_url`

Sample payload (verified live):
```json
{"unit_id": "m:adc350b92533d2f9", "doc_type": ["maintenance","warning_light"], "language": "fr",
 "make_keys": ["toyota"], "model_keys": ["yaris"], "year_min": 2014, "year_max": 2014,
 "vehicles": [{"make_key":"toyota","model_family":"yaris","model_keys":["yaris"],"year_min":2014,"year_max":2014}],
 "citation": {"doc_id":"1a21b297e6639d9d","make":"Toyota","model":"Yaris","page":412,
   "source_url":"https://s3.amazonaws.com/.../6b4b54d2....pdf","file":"Toyota_Yaris_Hybrid_2014_PZ49X-52E13-FR.pdf","language":"fr"},
 "occurrences": 1, "ocr": false, "text": "412\n8-2. Mesures à prendre en cas d'urgence ..."}
```

### Raw / structured data files (read-only; do not modify) — `handoff/data/`
| File | Contents |
|---|---|
| `units_core.jsonl.gz` | The 98,377 indexed units (full unit JSON: `unit_id`, `text`, `header`, `doc_type`, `language`, `source_type`, `source_kind`, `vehicles`, `make_keys`, `model_keys`, `year_min`, `year_max`, `citation`, `occurrences`, `ocr`) |
| `units_full.jsonl.gz` | 557,776 units, all text (superset, not indexed) |
| `warning_lights_kia.units.jsonl.gz` | 61 structured Kia warning-light records (also indexed, `source_kind=warning_light_api`, carry `color`/`light_code`/`image_url`) |
| `units_sample.jsonl` | 300 units, smoke tests |
| `obdex_generic.min.json.gz` | **9,533 generic OBD-II DTC records** (SAE J2012, OBDex, CC0): `code`, `category`, `title{en,de}`, `description{en,de}`, common causes w/ likelihood, symptoms, repair difficulty/cost/hours, MIL flag, related codes. Generic codes only (no P1xxx). |
| `warning_light_rules.json` | Hard urgency rules: `colours` (red→`stop`, amber→`soon`, green/blue/white→`info`, ISO 2575/UN R121) + 15 common lights with FR/EN/derja names, usual colour, urgency, checks. Input for the Safety/Critic agent. |
| `glossary.json` | 26 query-expansion entries: derja/FR/EN "match" forms → canonical FR/EN "expand" terms (auto-applied by the retrieval layer) |
| `documents.jsonl` | 2,019 source manuals: `doc_id`, make/model, years, `language`, `source_type`, `source_url`, `file`, `pages`, `units`, `ocr_used`, `tagged` |
| `vehicle_catalog.csv` | 26 makes, 364 model families + alias keys (e.g. `fiorino`↔`qubo`, `classe-c`↔`c-class`) |
| `stats.json` | counts per make / language / doc_type |
| `OBDEX_LICENSE-DATA.txt` | CC0 licence for the OBDex data |

Also: `handoff/icons/kia_warning_lights/` — 61 warning-light symbol images + `index.json`
(few-shot for a Vision Agent), `handoff/prompts/query_rewrite.md` — the LLM query-rewrite system
prompt (use it verbatim for your rewrite node), `handoff/HANDOFF.md` — full setup/operations doc
(read it for chunking/filter/limitations details), `handoff/REVIEW.md`, `handoff/provenance/`.

## 4. How to access the retrieval layer (three seams, in order of preference)

### a) HTTP API — `scripts/embed_api.py` (what n8n uses; the intended seam for the agent)
| Endpoint | Input | Output |
|---|---|---|
| `POST /search` | `{query, queries?, make?, model?, year?, doc_types?, limit=5, mode="hybrid", expand=true, rerank=true, collection}` | `results[]` (`text`, `header`, `score`, `rerank_score`, `filter_level`, `doc_type`, `color`, `citation{make,model,period,page,source_url,...}`), `dtc[]` (OBDex records for DTC codes found in the question text), `expansion_terms`, `filter_used` (`make+model+year` → `make+model` → `make` → `none`), `vehicle` (resolved keys), `rerank_query`, `rerank_applied`, `ms` |
| `GET /dtc/{code}?lang=en` | e.g. `P0301` | OBDex record (causes, symptoms, repair info, related codes) |
| `GET /light?name=<name>&colour=<colour>` | e.g. `name=oil pressure&colour=red` | urgency (`stop`/`soon`/`info`) + safety message (`message_fr`/`message_en`) from `warning_light_rules.json` |
| `POST /embed` | `{texts: []}` | embeddings (same bge-m3 model) |
| `GET /health` | | |

### b) Python library — `scripts/retrieval.py` + `scripts/rag_common.py` (import directly if the agent runs in-process)
```python
from qdrant_client import QdrantClient
from rag_common import Embedder, resolve_vehicle, build_filter
from retrieval import Retriever, Reranker, lookup_dtc, lookup_light, extract_dtcs, expand_query

client  = QdrantClient(url="http://localhost:6333")
retriever = Retriever(client, Embedder("bge-m3"), Reranker("bge-m3"))  # pass None reranker for no rerank
points, info = retriever.search("manuals_structure",
    query="dhaw orange mta3 el moteur cha3el w el karhba tet9atta",   # raw user message
    queries=["témoin de défaillance moteur orange allumé et le moteur cale",
             "engine warning light on and engine stalling"],          # LLM rewrites
    make="Peugeot", model="208", year=2019, doc_types=["warning_light"], limit=5)
# points: qdrant ScoredPoint with .payload (see §3); info: modules/expansion_terms/dtc/filter_used/ms
# standalone: extract_dtcs(text) -> ["P0301"]; lookup_dtc("P0301"); lookup_light("engine", "orange")
# CLI demo: python scripts/query_demo.py "<query>" --make Peugeot --model 208 --year 2019
```

### c) Direct Qdrant queries (when you need what's not in the API)
Dense: `QueryRequest(query=vec, using="dense", query_filter=..., limit=...)`; hybrid needs a
`Prefetch` on `dense` + `Prefetch` on `sparse` fused with RRF — `Retriever._search` implements
this; prefer calling it over re-implementing. Vehicle filtering **must** use the nested
`vehicles` condition from `build_filter()` (make/model/year must match the *same* source vehicle),
with the relaxation ladder `make+model+year → make+model → make → none`.

## 5. The retrieval pipeline (built in, per-request switchable)

1. **Query rewriting** (YOUR agent's LLM node) — raw message + vehicle + detected lights →
   2–3 technical FR/EN queries + `doc_types` + `dtc_codes`. Prompt: `prompts/query_rewrite.md`
   (returns strict JSON; keep vehicle OUT of queries — it's sent as filter).
2. **Glossary expansion** — `glossary.json` terms added to the BM25 leg (auto, `expand=true`).
3. **Structured lookups** — DTC codes found in the question → OBDex records (`info["dtc"]`);
   lights → `/light` urgency rules.
4. **Hybrid retrieval** — per-query-variant dense prefetch + one sparse prefetch, RRF fusion,
   under the nested vehicle filter, relaxed step by step when nothing matches; results from
   looser levels carry `filter_level` so you can down-weight confidence.
5. **Reranking** — `bge-reranker-v2-m3` cross-encoder reorders the top-30 candidates using the
   technical rewrite (never raw derja); if best score < 0.02 the hybrid order is kept
   (`rerank_applied` tells you which).
6. **Generation + critique** — YOUR agent: answer from the cited chunks; Safety/Critic applies
   the `/light` urgency rules (red ⇒ stop message), lowers confidence when `filter_used` ≠
   `make+model+year`, rejects claims no retrieved chunk supports.

Vehicle keys: lowercase ASCII with dashes (`Citroën C-Elysée` → `citroen`/`c-elysee`);
`resolve_vehicle()` maps free text via `vehicle_catalog.csv` aliases (`fiorino`↔`qubo`,
`serie-3`↔`3-series`) and longest-prefix fallback (`208 GT Line` → `208`).

## 6. Constraints for the agent

- Embedding model must stay **bge-m3** (1024-d) — anything else won't match the stored vectors.
- Answer language = the user's language (detect fr/en/ar/derja). Answers must cite the manual
  (`citation.source_url`, page, make/model/period) and never invent DTC codes.
- Red light ⇒ always emit the stop message from `/light`, even if retrieval disagrees.
- Manual content is **copyrighted (private academic use only)**: the API must stay on the local
  network, nothing from `data/`, `qdrant_storage/` or manual text may be published or pushed
  to a public repo. OBDex data is CC0 (fine to quote).
- `doc_type` tags are keyword-based with noise; prefer `manuals_full`/unfiltered results only as a
  labeled fallback, and surface `filter_level`/`rerank_score` as confidence signals.
- Missing from corpus: Mahindra XUV300/Scorpio, Chery Tiggo 1X/2/4 Pro, VW Caddy, Toyota Hiace —
  say "manual not available" rather than guessing.

## 7. Suggested LangGraph shape (the seams above are what the nodes call)

```
[rewrite] LLM node (prompts/query_rewrite.md) -> queries, doc_types, dtc_codes, lights
   |
[retrieve] POST /search (queries + make/model/year/doc_types, limit 5)
   +      GET /dtc/{code} for each dtc_code
   +      GET /light?name&colour for each light
   |
[diagnose] LLM node: answer from results (text+header+citation) + dtc records;
           every claim grounded in a chunk; cite source_url + page; answer in user's language
   |
[critic/safety] LLM or rules node: red light => stop message; reject unsupported claims;
           down-weight confidence if filter_used != "make+model+year"
   |
[respond]
```
Anything simpler (single LLM node around `/search`) is acceptable; do not re-implement chunking,
embedding, BM25, RRF or reranking — those live in the retrieval layer.

## 8. Verification commands

```bash
curl -s http://localhost:6333/collections | python3 -m json.tool   # both collections green
source .venv/bin/activate && cd scripts
GA_COLLECTION=manuals_structure GA_RERANKER=bge-m3 uvicorn embed_api:app --port 8010 &
curl -s http://localhost:8010/health
curl -s -X POST http://localhost:8010/search -H 'content-type: application/json' -d \
 '{"query":"voyant rouge huile moteur allumé","make":"Peugeot","model":"208","year":2019,"limit":5}'
#   -> expect 5 results with citation from a Peugeot 208 manual, filter_used "make+model+year"
curl -s "http://localhost:8010/light?name=oil+pressure&colour=red"   # -> urgency "stop"
curl -s http://localhost:8010/dtc/P0301                              # -> OBDex record
```
