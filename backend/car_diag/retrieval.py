"""Retrieval over HTTP — the only retrieval seam (ADR-0001).

The retrieval service owns the embedder, the reranker and the Qdrant collection
(models resident in one process, GPU boundary = process boundary). This module is a
thin client for its contract:
  POST /search  hybrid search + rerank -> Evidence with the service's citation payload
  GET  /dtc     full OBDex record for a DTC code (causes, symptoms, repair estimate)
  GET  /light   urgency rule for a warning light (for the critic / safety agent)
No in-process embedder, reranker, or vector-database client in the diagnostic package.
"""
import httpx

from .config import settings
from .state import Evidence


def _request(method: str, path: str, **kw):
    with httpx.Client(base_url=settings.retrieval_url, timeout=120.0) as c:
        r = c.post(path, **kw) if method == "POST" else c.get(path, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"retrieval service {path} -> HTTP {r.status_code}")
    return r.json()


def search(queries: list[str], make: str | None = None, model: str | None = None, year: int | None = None,
           *, symptoms: str | None = None, doc_types: list[str] | None = None,
           limit: int | None = None) -> list[Evidence]:
    """POST /search -> ranked Evidence carrying the service's citation payload.

    `symptoms` (the client's own words) grounds the search; `queries` are the agent's
    technical rewrites (the service reranks against the first one). `doc_types` is the
    only filter the corpus supports — the old `system`/`make` payload filters are gone
    (the corpus has no `system` axis; make/model/year ride in the nested vehicle filter).
    """
    if not queries:
        return []
    body = {"query": symptoms or queries[0], "queries": queries, "make": make, "model": model,
            "year": year, "doc_types": doc_types, "limit": limit or settings.retrieval_limit}
    info = _request("POST", "/search", json=body)
    out = []
    for i, res in enumerate(info.get("results", [])):
        citation = res.get("citation") or {}
        header = res.get("header") or "?"
        out.append(Evidence(
            id=f"S{i + 1}",
            text=res.get("text") or "",
            source=f"{header} (p.{citation['page']})" if citation.get("page") else header,
            score=float(res.get("rerank_score") or res.get("score") or 0.0),
            header=header,
            doc_type=res.get("doc_type") or [],
            citation=citation,
        ))
    return out


def dtc(code: str, lang: str = "en") -> dict:
    """GET /dtc/{code} -> the full OBDex record (single DTC knowledge source)."""
    return _request("GET", f"/dtc/{code.strip().upper()}", params={"lang": lang})


def light(name: str | None = None, colour: str | None = None) -> dict:
    """GET /light -> urgency rule for a warning light."""
    return _request("GET", "/light",
                    params={k: v for k, v in (("name", name), ("colour", colour)) if v})
