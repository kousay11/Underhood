"""Evaluate retrieval: hit@k and MRR, per collection and per pipeline configuration.

Test file: JSONL, one query per line, for example
  {"query": "voyant pression d'huile rouge allumé", "make": "Peugeot", "model": "208", "year": 2019,
   "expect": ["pression d'huile"], "doc_types": ["warning_light"], "rewrites": ["témoin de pression d'huile moteur"]}
A result is relevant when its text or section path contains ANY of the "expect" strings (case- and
accent-insensitive). "rewrites" (optional) simulates the LLM query rewriting done in n8n.

Default: the full modular pipeline on each collection (compare structure vs recursive chunking):
  python evaluate.py --queries test_queries.example.jsonl --collections manuals_structure manuals_recursive

Ablation: add the modules one at a time, to show what each one brings:
  python evaluate.py --queries my_30_queries.jsonl --collections manuals_structure --ablation
    naive       dense search only, no vehicle filter
    +filter     + nested make / model / year filter (relaxed when nothing matches)
    +hybrid     + BM25 keyword vectors fused with the dense results (RRF)
    +expansion  + glossary expansion and the LLM rewrites from the test file
    +rerank     + cross-encoder reranking of the top 30 candidates (= full pipeline)
"""
import argparse
import json
import unicodedata

from rag_common import DEFAULT_MODEL, MODELS, QDRANT_URL, Embedder, read_jsonl
from retrieval import RERANKERS, Reranker, Retriever

ABLATION = [
    ("naive", dict(mode="dense", use_filter=False, expand=False, rerank=False, rewrites=False)),
    ("+filter", dict(mode="dense", use_filter=True, expand=False, rerank=False, rewrites=False)),
    ("+hybrid", dict(mode="hybrid", use_filter=True, expand=False, rerank=False, rewrites=False)),
    ("+expansion", dict(mode="hybrid", use_filter=True, expand=True, rerank=False, rewrites=True)),
    ("+rerank", dict(mode="hybrid", use_filter=True, expand=True, rerank=True, rewrites=True)),
]
FULL = [("full", ABLATION[-1][1])]


def norm(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--queries", required=True)
    ap.add_argument("--collections", nargs="+", required=True)
    ap.add_argument("--k", type=int, default=5)
    ap.add_argument("--ablation", action="store_true")
    ap.add_argument("--reranker", choices=list(RERANKERS), default=None)
    ap.add_argument("--embed-model", choices=list(MODELS), default=DEFAULT_MODEL)
    ap.add_argument("--qdrant-url", default=QDRANT_URL)
    ap.add_argument("--qdrant-path")
    ap.add_argument("--device", help="cuda / cpu (default: cuda if available)")
    ap.add_argument("--details", action="store_true")
    ap.add_argument("--out", help="write the report as JSON")
    a = ap.parse_args()
    from qdrant_client import QdrantClient
    client = QdrantClient(path=a.qdrant_path) if a.qdrant_path else QdrantClient(url=a.qdrant_url)
    configs = ABLATION if a.ablation else FULL
    needs_rr = any(c["rerank"] for _, c in configs) and a.reranker != "none"
    r = Retriever(client, Embedder(a.embed_model, device=a.device),
                  Reranker(a.reranker, device=a.device) if needs_rr else None)
    qs = list(read_jsonl(a.queries))
    report = {}
    for col in a.collections:
        for name, cfg in configs:
            hits, rr, ms = 0, 0.0, 0
            for q in qs:
                pts, info = r.search(col, q["query"], q.get("rewrites") if cfg["rewrites"] else None,
                                     q.get("make"), q.get("model"), q.get("year"), q.get("doc_types"), a.k,
                                     mode=cfg["mode"], expand=cfg["expand"], rerank=cfg["rerank"],
                                     use_filter=cfg["use_filter"])
                expect = [norm(e) for e in q["expect"]]
                rank = next((i for i, p in enumerate(pts, 1)
                             if any(e in norm(p.payload.get("text", "") + " " + p.payload.get("section_path", ""))
                                    for e in expect)), None)
                hits += rank is not None
                rr += 1 / rank if rank else 0
                ms += info["ms"]
                if a.details:
                    print(f"[{col} | {name}] rank={rank} filter={info['filter_used']} :: {q['query']}")
            report.setdefault(col, {})[name] = {f"hit@{a.k}": round(hits / len(qs), 3), "MRR": round(rr / len(qs), 3),
                                                "avg_ms": int(ms / len(qs))}
    print(f"\n{len(qs)} queries, k={a.k}")
    print(f"{'collection':24} {'config':12} {'hit@' + str(a.k):>8} {'MRR':>7} {'ms/query':>9}")
    for col, rows in report.items():
        for name, m in rows.items():
            print(f"{col:24} {name:12} {m[f'hit@{a.k}']:>8} {m['MRR']:>7} {m['avg_ms']:>9}")
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
