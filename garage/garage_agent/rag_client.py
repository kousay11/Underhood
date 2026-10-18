"""Client for the retrieval API on the friend's PC (handoff/scripts/embed_api.py).

/search runs the modular RAG (glossary expansion, hybrid dense + BM25, nested vehicle filter with
relaxation, reranking). /dtc and /light fall back to the local copies in knowledge.py when the API
is unreachable, so the safety rules never depend on the network."""
from __future__ import annotations

import logging

import httpx

from . import knowledge
from .config import settings

log = logging.getLogger("garage.rag")


class RagClient:
    def __init__(self, base_url=None, timeout=None):
        self.base_url = (base_url or settings.rag_base_url).rstrip("/")
        self.timeout = timeout or settings.rag_timeout

    def _get(self, path, **params):
        with httpx.Client(timeout=self.timeout) as c:
            r = c.get(self.base_url + path, params={k: v for k, v in params.items() if v is not None})
            r.raise_for_status()
            return r.json()

    def health(self):
        try:
            with httpx.Client(timeout=5) as c:
                r = c.get(self.base_url + "/health")
                return {"ok": r.status_code == 200, **(r.json() if r.status_code == 200 else {})}
        except Exception as e:
            return {"ok": False, "error": f"{type(e).__name__}: {e}"[:200]}

    def search(self, query, queries=None, make=None, model=None, year=None, doc_types=None, limit=None):
        """Returns the API response ({results, filter_used, dtc, ...}) or {"error": ..., "results": []}."""
        body = {"query": query or " ".join(queries or []) or "voyant", "queries": queries or None,
                "make": make, "model": model, "year": year, "doc_types": doc_types or None,
                "limit": limit or settings.rag_limit, "rerank": settings.rag_rerank,
                "collection": settings.rag_collection}
        try:
            with httpx.Client(timeout=self.timeout) as c:
                r = c.post(self.base_url + "/search", json=body)
                r.raise_for_status()
                return r.json()
        except Exception as e:
            log.warning("search failed: %s", e)
            return {"error": f"{type(e).__name__}: {e}"[:300], "results": [], "filter_used": None}

    def dtc(self, code, lang="en"):
        try:
            rec = self._get(f"/dtc/{code}", lang=lang)
            rec.setdefault("family", knowledge.dtc_family(code))
            return rec
        except Exception:
            return dict(knowledge.lookup_dtc(code, lang), served_by="local")

    def light(self, name=None, colour=None):
        try:
            return self._get("/light", name=name, colour=colour)
        except Exception:
            return dict(knowledge.lookup_light(name, colour), served_by="local")
