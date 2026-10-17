"""Index technical docs into Qdrant.

Layout expected (metadata comes from the folder names):
    data/docs/<make or 'all'>/<system>/<file>.pdf|.txt|.md
e.g. data/docs/all/lubrication/oil_pressure_warning.md
     data/docs/renault/ignition/clio_iv_misfire.pdf

Run:  python -m car_diag.rag.ingest data/docs --recreate
"""
import argparse
import uuid
from pathlib import Path

from langchain_text_splitters import RecursiveCharacterTextSplitter
from qdrant_client import models

from ..config import settings
from .retriever import _client, _embedder, embed


def load_text(p: Path) -> list[tuple[str, str]]:
    """-> [(text, source_label)]  (one item per PDF page so citations keep the page)."""
    if p.suffix.lower() == ".pdf":
        from pypdf import PdfReader
        return [(pg.extract_text() or "", f"{p.name} p.{i + 1}") for i, pg in enumerate(PdfReader(p).pages)]
    return [(p.read_text(encoding="utf-8", errors="ignore"), p.name)]


def main(root: str, recreate: bool):
    client, root = _client(), Path(root)
    dim = _embedder().get_sentence_embedding_dimension()
    if recreate and client.collection_exists(settings.qdrant_collection):
        client.delete_collection(settings.qdrant_collection)
    if not client.collection_exists(settings.qdrant_collection):
        client.create_collection(settings.qdrant_collection,
                                 vectors_config=models.VectorParams(size=dim, distance=models.Distance.COSINE))
        for key in ("make", "system"):
            client.create_payload_index(settings.qdrant_collection, key, models.PayloadSchemaType.KEYWORD)

    splitter = RecursiveCharacterTextSplitter(chunk_size=900, chunk_overlap=150)
    batch = []
    for f in sorted(root.rglob("*")):
        if f.suffix.lower() not in {".pdf", ".txt", ".md"}:
            continue
        rel = f.relative_to(root).parts
        make = rel[0].lower() if len(rel) > 2 else "all"
        system = rel[1].lower() if len(rel) > 2 else "general"
        for text, src in load_text(f):
            for chunk in splitter.split_text(text):
                batch.append({"text": chunk, "source": src, "make": make, "system": system})

    print(f"{len(batch)} chunks")
    for i in range(0, len(batch), 128):
        part = batch[i:i + 128]
        vecs = embed([b["text"] for b in part])
        client.upsert(settings.qdrant_collection, points=[
            models.PointStruct(id=str(uuid.uuid4()), vector=v, payload=b) for v, b in zip(vecs, part)])
    print("done")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("root")
    ap.add_argument("--recreate", action="store_true")
    a = ap.parse_args()
    main(a.root, a.recreate)
