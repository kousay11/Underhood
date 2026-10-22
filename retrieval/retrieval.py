"""Modular retrieval for the Garage Augmenté manuals RAG.

The Diagnostic Agent's retrieval is split into small modules that can be switched on and off
(and compared with evaluate.py --ablation):

  1. pre-retrieval   query expansion with a FR / EN / Tunisian-derja car glossary (glossary.json)
                     + optional LLM rewrites passed in by n8n (`queries`)
  2. structured      exact lookups that must not go through a vector search:
                     DTC codes -> OBDex (data/obdex_generic.min.json.gz), light colour -> urgency
                     rules (data/warning_light_rules.json)
  3. retrieval       hybrid search in Qdrant: dense (BGE-M3) + sparse BM25 keywords, fused with
                     reciprocal rank fusion, under a nested make / model / year filter that is
                     relaxed step by step when nothing matches
  4. reranking       multilingual cross-encoder (bge-reranker-v2-m3) on the fused candidates

Sparse vectors are computed here (no extra model): tokens are lower-cased, accent-folded,
lightly de-pluralised and hashed to 32-bit ids (the full range of Qdrant's sparse indices);
documents get BM25 term-frequency weights and Qdrant applies the IDF part itself (sparse
vector modifier = IDF).
"""
import gzip
import hashlib
import json
import math
import os
import re
import time
import unicodedata
from functools import lru_cache

from rag_common import DATA, build_filter, load_catalog, pick_device, resolve_vehicle

# ------------------------------------------------------------------ sparse BM25
BM25_K1, BM25_B = 1.2, 0.75
BM25_AVGDL = float(os.environ.get("GA_BM25_AVGDL", 175))  # mean tokens per unit, measured on the core set (174)
STOP = set("""
a au aux avec ce ces cette dans de des du elle en est et il ils la le les leur lors mais ne ni nos notre nous on ou
par pas pour qu que qui sa se ses si son sont sur ta te tes toi ton tu un une vos votre vous y ete etre avoir fait
peut peuvent doit doivent selon suivant sous entre plus tres tout tous toute toutes
the and to of in is are be or for on with your you it this that as by at an if not can from when will may should
have has was were do does must any all into out up than then there these those which while also its our their
""".split())
TOKEN_RE = re.compile(r"[a-z0-9]+")

# Technical terms whose base form ends in 's' (invariable plurals): de-pluralisation must not
# strip their trailing 's'. Applied identically at index and query time (both call tokens()).
NO_DEPLURAL = {"chassis", "tapis"}


def fold(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def tokens(text):
    out = []
    for t in TOKEN_RE.findall(fold(text)):
        if t in STOP or (len(t) < 2 and not t.isdigit()):
            continue
        if len(t) > 4 and t.isalpha() and t not in NO_DEPLURAL:
            if t.endswith("aux"):
                t = t[:-1]          # niveaux -> niveau
            elif t.endswith("s") and not t.endswith("ss"):
                t = t[:-1]          # temoins -> temoin, pneus -> pneu
        out.append(t)
    return out


@lru_cache(maxsize=200_000)
def tid(tok):
    return int(hashlib.md5(tok.encode()).hexdigest()[:8], 16)


def bm25_doc(text):
    """(indices, values) for a document chunk: BM25 tf part; Qdrant adds IDF."""
    toks = tokens(text)
    if not toks:
        return [], []
    tf = {}
    for t in toks:
        tf[t] = tf.get(t, 0) + 1
    norm = BM25_K1 * (1 - BM25_B + BM25_B * len(toks) / BM25_AVGDL)
    idx, val = [], []
    for t, f in tf.items():
        idx.append(tid(t))
        val.append(round(f * (BM25_K1 + 1) / (f + norm), 4))
    return idx, val


def bm25_query(text):
    toks = sorted(set(tokens(text)))
    return [tid(t) for t in toks], [1.0] * len(toks)


# ------------------------------------------------------------------ pre-retrieval: glossary expansion
@lru_cache(maxsize=1)
def glossary():
    path = DATA / "glossary.json"
    if not path.exists():
        return []
    g = json.loads(path.read_text(encoding="utf-8"))
    return [(re.compile(r"(?<![a-z0-9])(" + "|".join(re.escape(fold(t)) for t in e["match"]) + r")(?![a-z0-9])"),
             e["expand"]) for e in g["entries"]]


def expand_query(q):
    """Add canonical FR / EN terms for car words found in the question (incl. derja transliterations)."""
    f = fold(q)
    added = []
    for rx, terms in glossary():
        if rx.search(f):
            added += [t for t in terms if fold(t) not in f and t not in added]
    return added


# ------------------------------------------------------------------ structured lookups
DTC_RE = re.compile(r"\b([PBCU][0-3][0-9A-F]{3})\b", re.I)


@lru_cache(maxsize=1)
def obdex():
    path = DATA / "obdex_generic.min.json.gz"
    if not path.exists():
        return {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return {r["code"]: r for r in json.load(f)}


def extract_dtcs(*texts):
    return sorted({m.upper() for t in texts if t for m in DTC_RE.findall(t)})


def lookup_dtc(code, lang="en"):
    r = obdex().get(code.upper())
    if not r:
        return {"code": code.upper(), "found": False}
    pick = lambda d: d.get(lang) or d.get("en") if isinstance(d, dict) else d
    return {"code": r["code"], "found": True, "category": r.get("category"), "title": pick(r.get("title", {})),
            "description": pick(r.get("description", {})),
            "common_causes": [{"cause": pick(c.get("label", {})), "likelihood": c.get("likelihood")}
                              for c in r.get("common_causes", [])],
            "symptoms": [pick(s) for s in r.get("symptoms", [])],
            "flags": r.get("flags", {}), "repair": r.get("repair", {}),
            "related_codes": r.get("related_codes", []), "source": "OBDex (CC0), SAE J2012 generic codes"}


@lru_cache(maxsize=1)
def light_rules():
    path = DATA / "warning_light_rules.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"lights": [], "colours": {}}


def lookup_light(name=None, colour=None):
    """Urgency guidance for a light (by name, any language / alias) and / or its colour."""
    rules = light_rules()
    out = {}
    if name and len(name.strip()) >= 3:
        f = fold(name)
        for l in rules["lights"]:
            if any(fold(a) in f or f in fold(a) for a in l["names"]):
                out["light"] = l
                break
    if colour:
        rule = rules["colours"].get(fold(colour))
        if rule and "same_as" in rule:
            rule = dict(rules["colours"][rule["same_as"]], colour=fold(colour))
        out["colour_rule"] = rule
    return out


# ------------------------------------------------------------------ reranking
RERANKERS = {"bge-m3": "BAAI/bge-reranker-v2-m3",
             "mini": "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1",
             "none": None}


class Reranker:
    def __init__(self, profile=None, device=None):
        from sentence_transformers import CrossEncoder
        profile = profile or os.environ.get("GA_RERANKER", "bge-m3")
        self.name = RERANKERS[profile]
        device = pick_device(device)
        kw = {"revision": os.environ["GA_RERANK_REVISION"]} if os.environ.get("GA_RERANK_REVISION") else {}
        self.model = CrossEncoder(self.name, max_length=512, device=device, **kw)
        self.device = device
        if device == "cuda":
            self.model.model.half()

    MIN_CONFIDENCE = float(os.environ.get("GA_RERANK_MIN", 0.02))

    def rerank(self, query, points, top):
        """Reorder by cross-encoder score. If the reranker is unsure about every candidate (best score below
        MIN_CONFIDENCE, e.g. a question it cannot read), keep the hybrid order instead of sorting noise."""
        if not points:
            return points, False
        pairs = [(query, (p.payload.get("header", "") + "\n" + p.payload.get("text", ""))[:2000]) for p in points]
        scores = [float(s) for s in self.model.predict(pairs, batch_size=16, show_progress_bar=False)]
        if "mmarco" in self.name:  # this model returns raw logits -> map to 0..1 like bge-reranker
            scores = [1 / (1 + math.exp(-s)) for s in scores]
        for p, s in zip(points, scores):
            p.payload["_rerank_score"] = float(s)
        if max(scores) < self.MIN_CONFIDENCE:
            return points[:top], False
        return sorted(points, key=lambda p: -p.payload["_rerank_score"])[:top], True


# ------------------------------------------------------------------ retriever
class Retriever:
    """Runs the modules in order. Every module can be disabled per call (for ablation studies)."""

    def __init__(self, client, embedder, reranker=None, catalog=None):
        self.client, self.emb, self.reranker = client, embedder, reranker
        self.catalog = catalog if catalog is not None else load_catalog()

    def _search(self, collection, dense_qs, sparse_q, flt, mode, limit):
        from qdrant_client import models as qm
        if mode == "dense":
            return self.client.query_points(collection, query=dense_qs[0], using="dense", query_filter=flt,
                                            limit=limit, with_payload=True).points
        idx, val = sparse_q
        sparse = qm.SparseVector(indices=idx, values=val)
        if mode == "sparse":
            return self.client.query_points(collection, query=sparse, using="sparse", query_filter=flt,
                                            limit=limit, with_payload=True).points
        prefetch = [qm.Prefetch(query=v, using="dense", filter=flt, limit=limit) for v in dense_qs]
        if idx:
            prefetch.append(qm.Prefetch(query=sparse, using="sparse", filter=flt, limit=limit))
        return self.client.query_points(collection, prefetch=prefetch, query=qm.FusionQuery(fusion=qm.Fusion.RRF),
                                        limit=limit, with_payload=True).points

    def search(self, collection, query, queries=None, make=None, model=None, year=None, doc_types=None,
               limit=5, mode="hybrid", expand=True, rerank=True, use_filter=True, relax=True, candidates=30):
        t0 = time.time()
        info: dict = {"modules": {"expansion": expand, "mode": mode, "rerank": bool(rerank and self.reranker),
                                 "vehicle_filter": use_filter}}
        # 1. pre-retrieval
        variants = [query] + [q for q in (queries or []) if q and q != query]
        added = expand_query(" ".join(variants)) if expand else []
        info["expansion_terms"] = added
        dense_qs = [self.emb.query(v).tolist() for v in variants[:4]]
        sparse_q = bm25_query(" ".join(variants + added))
        # 2. structured lookups
        codes = extract_dtcs(*variants)
        info["dtc"] = [lookup_dtc(c) for c in codes]
        # 3. retrieval with filter relaxation
        attempts = [("make+model+year", make, model, year), ("make+model", make, model, None),
                    ("make", make, None, None), ("none", None, None, None)] if use_filter else [("none", None, None, None)]
        if not relax:
            attempts = attempts[:1]
        n = candidates if (rerank and self.reranker) else limit
        levels = []  # (label, filter) without duplicates
        for label, mk, mdl, yr in attempts:
            if (mk, mdl, yr) not in [x[2] for x in levels]:
                levels.append((label, build_filter(mk, mdl, yr, doc_types, catalog=self.catalog), (mk, mdl, yr)))
        points, used, level_i = [], "none", len(levels)
        for i, (label, flt, _) in enumerate(levels):
            points = self._search(collection, dense_qs, sparse_q, flt, mode, n)
            if points:
                used, level_i = label, i
                break
        for p in points:
            p.payload["_filter_level"] = used
        info["filter_used"] = used
        info["vehicle"] = dict(zip(("make_key", "model_key"), resolve_vehicle(make, model, self.catalog)), year=year)
        # 4. reranking — the cross-encoder reads the technical rewrite (or the question + glossary terms),
        #    not raw derja it cannot understand
        if rerank and self.reranker:
            rq = queries[0] if queries else (f"{query} ({', '.join(added[:8])})" if added else query)
            points, applied = self.reranker.rerank(rq, points, limit)
            info["rerank_query"] = rq
            info["rerank_applied"] = applied
        points = points[:limit]
        # top-up: fewer results than asked at the strictest matching level -> fill from the next, looser levels,
        # after the vehicle-specific results (each result says which level it comes from)
        ids = {p.id for p in points}
        for label, flt, _ in levels[level_i + 1:]:
            if len(points) >= limit:
                break
            for p in self._search(collection, dense_qs, sparse_q, flt, mode, limit):
                if p.id not in ids and len(points) < limit:
                    p.payload["_filter_level"] = label
                    points.append(p)
                    ids.add(p.id)
        info["ms"] = int((time.time() - t0) * 1000)
        return points, info
