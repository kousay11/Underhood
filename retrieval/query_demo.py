"""Search the manuals collection from the command line (full modular pipeline by default).

  python query_demo.py "voyant rouge huile moteur allumé" --make Peugeot --model 208 --year 2019
  python query_demo.py "dhaw el moteur cha3el" --make Kia --model Picanto --year 2022 --doc-type warning_light
  python query_demo.py "P0420 et voyant moteur orange" --make Renault --model "Clio 4" --year 2015
  python query_demo.py "tire pressure warning light" --make Hyundai --model i20 --mode dense --no-rerank
"""
import argparse
import json
import textwrap

from rag_common import COLLECTION, DEFAULT_MODEL, MODELS, QDRANT_URL, Embedder
from retrieval import RERANKERS, Reranker, Retriever


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("query")
    ap.add_argument("--rewrite", action="append", help="extra query variant (e.g. an LLM rewrite); repeatable")
    ap.add_argument("--make")
    ap.add_argument("--model")
    ap.add_argument("--year", type=int)
    ap.add_argument("--doc-type", action="append", choices=["warning_light", "breakdown", "maintenance"])
    ap.add_argument("--limit", type=int, default=5)
    ap.add_argument("--mode", choices=["hybrid", "dense", "sparse"], default="hybrid")
    ap.add_argument("--no-expand", action="store_true")
    ap.add_argument("--no-rerank", action="store_true")
    ap.add_argument("--reranker", choices=list(RERANKERS), default=None, help="default: env GA_RERANKER or bge-m3")
    ap.add_argument("--collection", default=COLLECTION)
    ap.add_argument("--embed-model", choices=list(MODELS), default=DEFAULT_MODEL)
    ap.add_argument("--qdrant-url", default=QDRANT_URL)
    ap.add_argument("--qdrant-path")
    a = ap.parse_args()
    from qdrant_client import QdrantClient
    client = QdrantClient(path=a.qdrant_path) if a.qdrant_path else QdrantClient(url=a.qdrant_url)
    reranker = None if a.no_rerank or a.reranker == "none" else Reranker(a.reranker)
    r = Retriever(client, Embedder(a.embed_model), reranker)
    points, info = r.search(a.collection, a.query, a.rewrite, a.make, a.model, a.year, a.doc_type, a.limit,
                            mode=a.mode, expand=not a.no_expand, rerank=not a.no_rerank)
    print("modules:", info["modules"], "| filter used:", info["filter_used"], "| vehicle:", info["vehicle"],
          f"| {info['ms']} ms")
    if info["expansion_terms"]:
        print("expansion:", ", ".join(info["expansion_terms"]))
    for d in info["dtc"]:
        print(f"DTC {d['code']}: {d.get('title', 'not in OBDex')}"
              + (f" — likely: {d['common_causes'][0]['cause']}" if d.get("common_causes") else ""))
    for i, p in enumerate(points, 1):
        c = p.payload.get("citation", {})
        rr = p.payload.get("_rerank_score")
        print(f"\n#{i}  score {p.score:.3f}" + (f"  rerank {rr:.3f}" if rr is not None else "")
              + f"  [{p.payload.get('_filter_level')}]"
              + f"  {c.get('make')} {c.get('model')} {c.get('period') or ''} p.{c.get('page', '-')}  {p.payload.get('doc_type')}")
        print("   ", p.payload.get("header", ""))
        print(textwrap.indent(textwrap.shorten(p.payload.get("text", ""), 500), "    "))
        print("    source:", c.get("source_url", ""))


if __name__ == "__main__":
    main()
