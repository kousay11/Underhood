"""Chunking budget (E5b) and final-count stability (E5a) tests. CPU-only: no GPU, no Qdrant."""
import os
import time

import ingest_qdrant as ing

WINDOW = 1024
MARGIN = 32

# the real (cached) BGE-M3 tokenizer is needed only for the split path — CPU, no model weights
os.environ.setdefault("HF_HUB_OFFLINE", "1")
from transformers import AutoTokenizer

_TOK = AutoTokenizer.from_pretrained("BAAI/bge-m3")


class RealEmb:
    tokenizer = _TOK

    def count_tokens(self, s):
        return len(_TOK(s, add_special_tokens=False)["input_ids"])


class FakeEmb:
    tokenizer = None

    def count_tokens(self, s):
        return len(s.split())


def test_chunk_budget_reserves_header_tokens():
    assert ing.chunk_budget(WINDOW, MARGIN, 50) == 942
    assert ing.chunk_budget(512, MARGIN, 200) == 280
    assert ing.chunk_budget(WINDOW, MARGIN, 1000) == 0  # pathological header alone eats the window


def test_single_chunk_when_header_plus_body_fits():
    u = {"text": " ".join(f"w{i}" for i in range(39))}  # 39 tokens
    h = "Peugeot 208 (2014-2019) · section"  # 8 tokens
    assert ing.chunks_of(h, u, "structure", FakeEmb(), 800, 80, WINDOW, MARGIN) == [u["text"]]


def test_splits_when_header_eats_most_of_the_budget():
    u = {"text": " ".join(f"w{i}" for i in range(300))}  # 300 tokens
    h = "x " * 900  # ~900 tokens -> budget ~92, must split
    emb = RealEmb()
    assert emb.count_tokens(h + "\n") > 800  # the header really does eat the budget
    assert len(ing.chunks_of(h, u, "structure", emb, 800, 80, WINDOW, MARGIN)) > 1


def test_split_chunks_never_exceed_the_embedder_window():
    # property: no produced chunk, with its header in front, goes past the window (no silent truncation)
    h = "Peugeot 208 (2014-2019) · Maintenance · Vidange · " + "filtre " * 30
    text = "Le filtre à huile doit être remplacé à chaque vidange du moteur. " * 120
    emb = RealEmb()
    assert emb.count_tokens(h + "\n") + emb.count_tokens(text) > WINDOW  # the old budget would truncate this
    chunks = ing.chunks_of(h, {"text": text}, "structure", emb, 800, 80, WINDOW, MARGIN)
    assert len(chunks) > 1
    for c in chunks:
        assert emb.count_tokens(h + "\n" + c) <= WINDOW


def test_stable_count_polls_until_stable():
    vals = iter([100, 101, 101, 101])  # in-flight batch applied, then count settles
    assert ing.stable_count(lambda: next(vals), timeout=5.0, interval=0.01, stable=2) == 101


def test_stable_count_is_bounded():
    calls = 0

    def read():
        nonlocal calls
        calls += 1
        return calls  # never stabilises
    t0 = time.time()
    ing.stable_count(read, timeout=0.3, interval=0.05, stable=3)
    assert time.time() - t0 < 3.0
