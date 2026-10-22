"""Shared settings and helpers for the Garage Augmenté owner's-manual RAG (Qdrant).

Used by ingest_qdrant.py, query_demo.py, evaluate.py and embed_api.py.
"""
import csv
import gzip
import json
import os
import re
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("GA_DATA_DIR", HERE.parent / "knowledge"))

QDRANT_URL = os.environ.get("QDRANT_URL", "http://localhost:6333")
COLLECTION = os.environ.get("GA_COLLECTION", "manuals_structure")

# Embedding models. The same profile must be used for ingestion and for queries.
MODELS = {
    # default: multilingual (FR/EN/AR), 1024-d, 8k context; best quality, ~2.3 GB download
    "bge-m3": dict(name="BAAI/bge-m3", query_prefix="", passage_prefix="", max_len=1024),
    # good alternative, needs "query: " / "passage: " prefixes
    "e5-large": dict(name="intfloat/multilingual-e5-large", query_prefix="query: ", passage_prefix="passage: ",
                     max_len=512),
    # small and fast (CPU-friendly), lower quality
    "e5-small": dict(name="intfloat/multilingual-e5-small", query_prefix="query: ", passage_prefix="passage: ",
                     max_len=512),
}
DEFAULT_MODEL = os.environ.get("GA_EMBED_MODEL", "bge-m3")
# Free VRAM required (per model) before CUDA is chosen: weights + activations with headroom.
MIN_FREE_MB = int(os.environ.get("GA_MIN_FREE_MB", 3000))


def pick_device(requested=None):
    """'cuda' if the GPU is present AND has enough free VRAM for a model, else 'cpu'.

    The GPU can be 'available' yet VRAM-occupied (e.g. the local LLM server holding 30/32 GB),
    so checking free memory is what lets the service fall back to CPU instead of OOMing at
    model load. An explicit `requested` device always wins.
    """
    if requested:
        return requested
    try:
        import torch
        if torch.cuda.is_available():
            free_mb, _total_mb = torch.cuda.mem_get_info()
            if free_mb / 1_000_000 >= MIN_FREE_MB:
                return "cuda"
    except Exception:
        pass
    return "cpu"

KEYWORD_FIELDS = ["make_keys", "model_keys", "doc_type", "language", "source_type", "source_kind",
                  "vehicles[].make_key", "vehicles[].model_keys"]
INTEGER_FIELDS = ["year_min", "year_max", "vehicles[].year_min", "vehicles[].year_max"]


def key(s):
    """Same normalisation as the corpus: 'Classe C' -> 'classe-c', 'Citroën' -> 'citroen'."""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9.+]+", "-", s).strip("-")


def read_jsonl(path):
    opener = gzip.open if str(path).endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def load_catalog():
    """vehicle_catalog.csv -> {make_key: {alias_key: model_family}} for resolving what a user typed."""
    cat = {}
    path = DATA / "vehicle_catalog.csv"
    if not path.exists():
        return cat
    for row in csv.DictReader(open(path, encoding="utf-8")):
        m = cat.setdefault(row["make_key"], {})
        for k in row["model_keys"].split("|"):
            m.setdefault(k, row["model_family"])
        m.setdefault(row["model_family"], row["model_family"])
    return cat


MAKE_ALIASES = {"vw": "volkswagen", "mercedes": "mercedes-benz", "benz": "mercedes-benz", "citroen": "citroen",
                "chevrolet": "chevrolet", "vauxhall": "opel", "cupra": "seat", "jaecoo": "omoda"}


def resolve_vehicle(make=None, model=None, catalog=None):
    """Map free text ('Peugeot', '208 GT Line') to (make_key, model_key) as stored in the payload."""
    mk = key(make) if make else None
    mk = MAKE_ALIASES.get(mk, mk) if mk else mk
    if not model:
        return mk, None
    mkey = key(model)
    catalog = catalog if catalog is not None else load_catalog()
    fams = catalog.get(mk, {})
    if mkey in fams:
        return mk, mkey
    compact = {k.replace("-", ""): k for k in fams}  # "Pro Ceed" -> "proceed", "C Elysee" -> "c-elysee"
    if mkey.replace("-", "") in compact:
        return mk, compact[mkey.replace("-", "")]
    # longest known key that prefixes what the user typed ("208-gt-line" -> "208", "clio-4" -> "clio")
    for k in sorted(fams, key=len, reverse=True):
        if mkey.startswith(k + "-") or mkey == k:
            return mk, k
    return mk, mkey


def build_filter(make=None, model=None, year=None, doc_types=None, language=None, catalog=None):
    """Qdrant filter: make/model/year are matched together on the same vehicle (nested filter)."""
    from qdrant_client import models as qm
    mk, mdl = resolve_vehicle(make, model, catalog)
    inner = []
    if mk:
        inner.append(qm.FieldCondition(key="make_key", match=qm.MatchValue(value=mk)))
    if mdl:
        inner.append(qm.FieldCondition(key="model_keys", match=qm.MatchAny(any=[mdl])))
    if year:
        inner.append(qm.FieldCondition(key="year_min", range=qm.Range(lte=int(year))))
        inner.append(qm.FieldCondition(key="year_max", range=qm.Range(gte=int(year))))
    must = []
    if inner:
        must.append(qm.NestedCondition(nested=qm.Nested(key="vehicles", filter=qm.Filter(must=inner))))
    if doc_types:
        must.append(qm.FieldCondition(key="doc_type", match=qm.MatchAny(any=list(doc_types))))
    if language:
        must.append(qm.FieldCondition(key="language", match=qm.MatchValue(value=language)))
    return qm.Filter(must=must) if must else None


class Embedder:
    def __init__(self, profile=DEFAULT_MODEL, device=None, fp16=True):
        import torch
        import transformers
        from sentence_transformers import SentenceTransformer
        transformers.logging.set_verbosity_error()  # token-count calls on long pages are expected
        self.cfg = MODELS[profile]
        device = pick_device(device)
        kw = {"revision": os.environ["GA_EMBED_REVISION"]} if os.environ.get("GA_EMBED_REVISION") else {}
        self.model = SentenceTransformer(str(self.cfg["name"]), device=device, **kw)
        self.model.max_seq_length = self.cfg["max_len"]
        if fp16 and device == "cuda":
            self.model.half()
        self.device = device
        get_dim = getattr(self.model, "get_embedding_dimension", None) or self.model.get_sentence_embedding_dimension
        self.dim = get_dim()
        self.tokenizer = self.model.tokenizer

    def passages(self, texts, batch_size=32):
        return self.model.encode([self.cfg["passage_prefix"] + t for t in texts], batch_size=batch_size,
                                 normalize_embeddings=True, convert_to_numpy=True, show_progress_bar=False)

    def query(self, text):
        return self.model.encode([self.cfg["query_prefix"] + text], normalize_embeddings=True,
                                 convert_to_numpy=True)[0]

    def count_tokens(self, text):
        return len(self.tokenizer(text, add_special_tokens=False)["input_ids"])
