"""Chunk, embed and load the owner's-manual units into a Qdrant collection.

Input: one or more units files (JSONL or JSONL.GZ) produced on the collection PC:
  data/units_core.jsonl.gz          tagged pages (warning lights, breakdowns, maintenance), de-duplicated
  data/units_full.jsonl.gz          every useful page, de-duplicated (optional, ~7x bigger)
  data/warning_lights_kia.units.jsonl.gz   structured Kia warning-light records
Each unit = one manual page / web-manual section (or one Kia warning light) with its vehicle metadata.

Chunking strategies (the project compares both, one collection each):
  structure  one chunk per page/section; pages longer than --max-tokens are split recursively
  recursive  RecursiveCharacterTextSplitter, 500 tokens with 50 overlap (tokens of the embedding model)
Every chunk is embedded with a short header "Make Model (years) · section path" in front of its text;
the header is also stored in the payload.

Each point gets two named vectors, for the modular RAG's hybrid retrieval:
  dense   BGE-M3 (or the chosen profile) sentence embedding
  sparse  BM25 keyword weights computed locally (retrieval.bm25_doc); Qdrant applies IDF
          (sparse vector modifier IDF), so exact tokens such as "ESP", "AdBlue" or "P0420" match.

Resumable: progress is saved in state/ingest_<collection>.json; re-run the same command to continue.

Examples:
  python ingest_qdrant.py --input ../data/units_core.jsonl.gz ../data/warning_lights_kia.units.jsonl.gz \
      --collection manuals_structure --chunking structure
  python ingest_qdrant.py --input ../data/units_core.jsonl.gz ../data/warning_lights_kia.units.jsonl.gz \
      --collection manuals_recursive --chunking recursive
  python ingest_qdrant.py ... --limit 300 --qdrant-path ./local_qdrant     # smoke test without a server
"""
import argparse
import json
import time
import uuid
from pathlib import Path

from rag_common import (DEFAULT_MODEL, INTEGER_FIELDS, KEYWORD_FIELDS, MODELS, QDRANT_URL, Embedder, HERE,
                        read_jsonl)
from retrieval import bm25_doc

NS = uuid.UUID("6f1c2a3e-8a7b-4c1d-9e2f-3a4b5c6d7e8f")
# Safety margin (in tokens) when budgeting the embedded string: header and chunk are counted
# separately, so tokenisation at their boundary can drift by a few tokens (E5b).
MARGIN = 32
PAYLOAD_KEYS = ["unit_id", "section_path", "doc_type", "language", "source_type", "source_kind", "make_keys",
                "model_keys", "year_min", "year_max", "vehicles", "citation", "occurrences", "ocr", "color",
                "light_code", "image_url"]


def header(u):
    c = u.get("citation", {})
    years = f"{u.get('year_min') or ''}-{u.get('year_max') or ''}".strip("-")
    head = f"{c.get('make', '')} {c.get('model', '')}".strip()
    if years:
        head += f" ({years})"
    if u.get("section_path"):
        head += f" · {u['section_path']}"
    return head[:300]


def make_splitter(tokenizer, size, overlap):
    from langchain_text_splitters import RecursiveCharacterTextSplitter
    return RecursiveCharacterTextSplitter.from_huggingface_tokenizer(
        tokenizer, chunk_size=size, chunk_overlap=overlap, separators=["\n\n", "\n", ". ", " ", ""])


def chunk_budget(window, margin, header_tokens):
    """Max tokens for a chunk body so that header + '\\n' + chunk fits the embedder's window.

    The header's token count is reserved up front (E5b): no page is silently truncated past
    the window.
    """
    return max(window - margin - header_tokens, 0)


def chunks_of(h, u, strategy, emb, base_size, base_overlap, window, margin=MARGIN):
    text = u["text"].strip()
    if not text:
        return []
    budget = chunk_budget(window, margin, emb.count_tokens(h + "\n"))
    if strategy == "structure" and emb.count_tokens(text) <= budget:
        return [text]
    size = max(1, min(base_size, budget))
    overlap = max(0, min(base_overlap, size // 2))
    splitter = make_splitter(emb.tokenizer, size, overlap)
    return [c for c in splitter.split_text(text) if c.strip()]


def stable_count(read, timeout=120.0, interval=2.0, stable=2):
    """Poll read() until it returns the same value `stable` times in a row (bounded by timeout).

    Used after the final upsert batch (wait=False): the reported collection count must be the
    live one, not a lagging snapshot (E5a).
    """
    last, seen, t0 = None, 0, time.time()
    while True:
        v = read()
        seen = seen + 1 if v == last else 1
        last = v
        if seen >= stable:
            return v
        if time.time() - t0 >= timeout:
            return v
        time.sleep(interval)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", nargs="+", required=True)
    ap.add_argument("--collection", required=True)
    ap.add_argument("--chunking", choices=["structure", "recursive"], default="structure")
    ap.add_argument("--model", choices=list(MODELS), default=DEFAULT_MODEL)
    ap.add_argument("--max-tokens", type=int, default=1000, help="structure: split pages longer than this")
    ap.add_argument("--chunk-size", type=int, default=500, help="recursive: chunk size in tokens")
    ap.add_argument("--chunk-overlap", type=int, default=50, help="recursive: overlap in tokens")
    ap.add_argument("--batch", type=int, default=32, help="embedding batch size (lower it if the GPU runs out of memory)")
    ap.add_argument("--qdrant-url", default=QDRANT_URL)
    ap.add_argument("--qdrant-path", help="use an embedded local Qdrant in this folder instead of a server")
    ap.add_argument("--recreate", action="store_true", help="drop the collection and start again")
    ap.add_argument("--quantize", action="store_true", help="int8 scalar quantisation (4x less RAM for vectors)")
    ap.add_argument("--limit", type=int, help="only the first N units (testing)")
    ap.add_argument("--device", help="cuda / cpu (default: cuda if available)")
    a = ap.parse_args()

    from qdrant_client import QdrantClient
    from qdrant_client import models as qm

    client = QdrantClient(path=a.qdrant_path) if a.qdrant_path else QdrantClient(url=a.qdrant_url, timeout=120)
    emb = Embedder(a.model, device=a.device)
    print(f"model {MODELS[a.model]['name']} on {emb.device}, dim {emb.dim}")

    state_dir = HERE / "state"
    state_dir.mkdir(exist_ok=True)
    state_file = state_dir / f"ingest_{a.collection}.json"
    state = json.loads(state_file.read_text()) if state_file.exists() and not a.recreate else {}
    if a.recreate and a.collection and state_file.exists():
        state_file.unlink()
    if state and (state.get("model") != a.model or state.get("chunking") != a.chunking):
        raise SystemExit(f"{state_file} was made with model={state.get('model')} chunking={state.get('chunking')}; "
                         f"use --recreate to start over with different settings")

    exists = client.collection_exists(a.collection)
    if a.recreate and exists:
        client.delete_collection(a.collection)
        exists = False
    if not exists:
        client.create_collection(
            a.collection,
            vectors_config={"dense": qm.VectorParams(size=emb.dim, distance=qm.Distance.COSINE, on_disk=False)},
            sparse_vectors_config={"sparse": qm.SparseVectorParams(modifier=qm.Modifier.IDF)},
            on_disk_payload=True,
            quantization_config=qm.ScalarQuantization(scalar=qm.ScalarQuantizationConfig(
                type=qm.ScalarType.INT8, always_ram=True)) if a.quantize else None,
        )
        if not a.qdrant_path:  # payload indexes are ignored by the embedded local mode
            for f in KEYWORD_FIELDS:
                client.create_payload_index(a.collection, f, qm.PayloadSchemaType.KEYWORD)
            for f in INTEGER_FIELDS:
                client.create_payload_index(a.collection, f, qm.PayloadSchemaType.INTEGER)
        state = {}
    state.update(model=a.model, chunking=a.chunking)
    done_units = state.get("units_done", 0)

    size = a.chunk_size if a.chunking == "recursive" else int(a.max_tokens * 0.8)
    overlap = a.chunk_overlap if a.chunking == "recursive" else int(size * 0.1)
    window = MODELS[a.model]["max_len"]

    def units():
        n = 0
        for path in a.input:
            for u in read_jsonl(path):
                n += 1
                if a.limit and n > a.limit:
                    return
                yield n, u

    buf, n_units, n_points, t0 = [], 0, state.get("points", 0), time.time()

    def flush():
        nonlocal n_points
        if not buf:
            return
        vecs = emb.passages([h + "\n" + c for h, c, _, _, _ in buf], batch_size=a.batch)
        points = []
        for (h, c, u, i, k), v in zip(buf, vecs):
            payload = {kk: u[kk] for kk in PAYLOAD_KEYS if u.get(kk) not in (None, [], "")}
            payload.update(text=c, header=h, chunk_index=i, chunk_count=k, chunking=a.chunking)
            pid = str(uuid.uuid5(NS, f"{u['unit_id']}:{a.chunking}:{i}"))
            idx, val = bm25_doc(h + "\n" + c)
            vector = {"dense": v.tolist()}
            if idx:
                vector["sparse"] = qm.SparseVector(indices=idx, values=val)
            points.append(qm.PointStruct(id=pid, vector=vector, payload=payload))
        client.upsert(a.collection, points=points, wait=False)
        n_points += len(points)
        buf.clear()

    last_save = time.time()
    for n, u in units():
        n_units = n
        if n <= done_units:
            continue
        h = header(u)
        cs = chunks_of(h, u, a.chunking, emb, size, overlap, window)
        for i, c in enumerate(cs):
            buf.append((h, c, u, i, len(cs)))
        if len(buf) >= a.batch * 8:
            flush()
            if time.time() - last_save > 30:
                state.update(units_done=n, points=n_points)
                state_file.write_text(json.dumps(state))
                last_save = time.time()
                rate = (n - done_units) / max(time.time() - t0, 1)
                print(f"{n} units, {n_points} chunks, {rate:.1f} units/s", flush=True)
    flush()
    state.update(units_done=n_units, points=n_points, finished=True)
    state_file.write_text(json.dumps(state))
    # the final batch was upserted with wait=False; poll the count until stable so the
    # reported total is the live one (E5a)
    count = stable_count(lambda: client.get_collection(a.collection).points_count)
    print(f"done: {n_units} units -> {n_points} chunks; collection '{a.collection}' has {count} points "
          f"in {int(time.time() - t0)} s")


if __name__ == "__main__":
    main()
