"""Qdrant retrieval with make/system payload filters + cross-encoder rerank."""
from functools import lru_cache

from qdrant_client import QdrantClient, models
from sentence_transformers import CrossEncoder, SentenceTransformer

from ..config import settings
from ..state import Evidence


@lru_cache
def _client():
    return QdrantClient(url=settings.qdrant_url)


@lru_cache
def _embedder():
    return SentenceTransformer(settings.embed_model)


@lru_cache
def _reranker():
    return CrossEncoder(settings.rerank_model)


def embed(texts: list[str]):
    return _embedder().encode(texts, normalize_embeddings=True).tolist()


def _filter(make: str | None, systems: list[str] | None) -> models.Filter | None:
    must = []
    if make:   # brand docs + generic docs ("all")
        must.append(models.FieldCondition(key="make", match=models.MatchAny(any=[make.lower(), "all"])))
    if systems:
        must.append(models.FieldCondition(key="system", match=models.MatchAny(any=systems + ["general"])))
    return models.Filter(must=must) if must else None


def retrieve(queries: list[str], make: str | None, systems: list[str] | None) -> list[Evidence]:
    """Multi-query search -> dedupe -> rerank against the first (main) query."""
    client, hits = _client(), {}
    for flt in (_filter(make, systems), _filter(None, systems), None):     # relax filters if too few hits
        for q, vec in zip(queries, embed(queries)):
            res = client.query_points(settings.qdrant_collection, query=vec, query_filter=flt,
                                      limit=settings.retrieve_k, with_payload=True).points
            for p in res:
                hits.setdefault(p.id, p)
        if len(hits) >= settings.rerank_k:
            break
    if not hits:
        return []

    pts = list(hits.values())
    main = " ".join(queries[:2])
    scores = _reranker().predict([(main, p.payload["text"]) for p in pts])
    ranked = sorted(zip(pts, scores), key=lambda t: -t[1])[: settings.rerank_k]
    return [Evidence(id=f"S{i + 1}", text=p.payload["text"], source=p.payload.get("source", "?"),
                     make=p.payload.get("make"), system=p.payload.get("system"), score=float(s))
            for i, (p, s) in enumerate(ranked)]
