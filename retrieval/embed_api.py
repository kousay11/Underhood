"""HTTP API for n8n: the retrieval part of the Diagnostic Agent, as a modular RAG.

  uvicorn embed_api:app --host 0.0.0.0 --port 8010

POST /search      full pipeline: glossary expansion (+ LLM rewrites) -> DTC lookup -> hybrid dense + BM25
                  search with a nested make / model / year filter (relaxed if empty) -> cross-encoder rerank
  {"query": "dhaw el moteur cha3el w zit na9sa", "queries": ["voyant moteur allumé et niveau d'huile bas"],
   "make": "Peugeot", "model": "208", "year": 2019, "doc_types": ["warning_light"], "limit": 5,
   "mode": "hybrid", "expand": true, "rerank": true, "collection": "manuals_structure"}
  -> {"filter_used", "vehicle", "modules", "expansion_terms", "dtc": [...OBDex...], "ms",
      "results": [{"score", "rerank_score", "text", "header", "doc_type", "color", "citation"}]}
GET  /dtc/{code}                          OBDex record (causes, symptoms, related codes, repair estimate)
GET  /light?name=...&colour=...           urgency rule for a warning light (for the Critic / Safety Agent)
POST /embed   {"texts": ["..."]}          query embeddings (dense)
GET  /health    liveness + which heavy models are currently resident
Environment: QDRANT_URL (or QDRANT_PATH for an embedded local folder), GA_COLLECTION, GA_EMBED_MODEL,
             GA_RERANKER (bge-m3 | mini | none), GA_DEVICE (cuda | cpu — default: cuda when the
             GPU has >= GA_MIN_FREE_MB (3000) of free VRAM, else CPU fallback), GA_MIN_FREE_MB.
The models warm up at startup under a lock (double-checked init): the first real request pays
no load cost and concurrent first-requests cannot double-load (PRD E4).
"""
import asyncio
import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from pydantic import BaseModel

from rag_common import COLLECTION, DEFAULT_MODEL, QDRANT_URL, Embedder
from retrieval import Reranker, Retriever, lookup_dtc, lookup_light

# Lazy shared state, double-checked under a module lock: concurrent first-requests (or a
# startup warm-up racing one) cannot load the embedder/reranker twice (~2.5 GB per copy).
_state: dict = {}
_state_lock = threading.Lock()


def _build_state() -> dict:
    from qdrant_client import QdrantClient
    path = os.environ.get("QDRANT_PATH")
    client = QdrantClient(path=path) if path else QdrantClient(url=QDRANT_URL)
    device = os.environ.get("GA_DEVICE")  # None -> auto: cuda if enough free VRAM, else cpu
    emb = Embedder(os.environ.get("GA_EMBED_MODEL", DEFAULT_MODEL), device=device)
    profile = os.environ.get("GA_RERANKER", "bge-m3")
    reranker = None if profile == "none" else Reranker(profile, device=device)
    return {"retriever": Retriever(client, emb, reranker), "reranker": profile}


def state():
    if not _state:
        with _state_lock:
            if not _state:
                _state.update(_build_state())
    return _state


def _warmup():
    """Load the models at service start, not at the first request (PRD E4)."""
    state()


@asynccontextmanager
async def _lifespan(app):
    await asyncio.get_running_loop().run_in_executor(None, _warmup)
    yield


app = FastAPI(title="Garage Augmenté manuals search (modular RAG)", lifespan=_lifespan)


class SearchIn(BaseModel):
    query: str
    queries: list[str] | None = None
    make: str | None = None
    model: str | None = None
    year: int | None = None
    doc_types: list[str] | None = None
    limit: int = 5
    mode: str = "hybrid"
    expand: bool = True
    rerank: bool = True
    collection: str = COLLECTION


class EmbedIn(BaseModel):
    texts: list[str]


@app.get("/health")
def health():
    s = state()
    e = s["retriever"].emb
    resident = [f"embedder {e.cfg['name']} ({e.device})"]
    if s["reranker"] != "none":
        rr_device = getattr(s["retriever"].reranker, "device", "unknown")
        resident.append(f"reranker {s['reranker']} ({rr_device})")
    return {"ok": True, "model": e.cfg["name"], "device": e.device, "reranker": s["reranker"],
            "collection": COLLECTION, "resident": resident}


@app.post("/embed")
def embed(body: EmbedIn):
    e = state()["retriever"].emb
    return {"vectors": [e.query(t).tolist() for t in body.texts]}


@app.get("/dtc/{code}")
def dtc(code: str, lang: str = "en"):
    return lookup_dtc(code, lang)


@app.get("/light")
def light(name: str | None = None, colour: str | None = None):
    return lookup_light(name, colour)


@app.post("/search")
def search(body: SearchIn):
    r = state()["retriever"]
    points, info = r.search(body.collection, body.query, body.queries, body.make, body.model, body.year,
                            body.doc_types, body.limit, mode=body.mode, expand=body.expand, rerank=body.rerank)
    info["results"] = [{"score": round(p.score, 4), "rerank_score": p.payload.get("_rerank_score"),
                        "filter_level": p.payload.get("_filter_level"),
                        "text": p.payload.get("text"), "header": p.payload.get("header"),
                        "doc_type": p.payload.get("doc_type"), "color": p.payload.get("color"),
                        "citation": p.payload.get("citation")} for p in points]
    return info
