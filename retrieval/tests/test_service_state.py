"""U-04 (PRD E4): the retrieval service's lazy state is double-checked under a module
lock and warms up at startup — concurrent first-requests cannot double-load the
embedder/reranker (~2.5 GB per extra copy). Fakes only: no real weights, no Qdrant."""
import sys
import threading
import time
import types

import pytest

import embed_api
from fastapi.testclient import TestClient


class FakeEmb:
    cfg = {"name": "bge-m3"}
    device = "cpu"

    def __init__(self, profile=None, device=None, loads: list[str] | None = None):
        if loads is not None:                      # an empty list is falsy — append to it, not `loads or []`
            loads.append("embedder")
        time.sleep(0.05)                              # widen the race window

    def query(self, text):
        return [0.0]


@pytest.fixture
def fakes(monkeypatch):
    loads: list[str] = []

    class FakeEmbFactory:
        def __call__(self, profile=None, device=None):
            return FakeEmb(profile=profile, device=device, loads=loads)

    class FakeQdrant:
        def __init__(self, url=None, path=None):
            pass

    qc = types.ModuleType("qdrant_client")
    qc.QdrantClient = FakeQdrant  # type: ignore[reportAttributeAccessIssue]  # dynamic duck-typed fake
    monkeypatch.setitem(sys.modules, "qdrant_client", qc)
    monkeypatch.setattr(embed_api, "Embedder", FakeEmbFactory())
    monkeypatch.setattr(embed_api, "Reranker", lambda profile, device=None: None)
    embed_api._state.clear()
    yield loads
    embed_api._state.clear()


def test_startup_warmup_loads_models_before_any_request(fakes):
    with TestClient(embed_api.app) as client:
        assert fakes == ["embedder"]                   # warmed up at startup, not on first request
        r = client.get("/health")
    assert r.status_code == 200
    assert fakes == ["embedder"]                       # the health probe loaded nothing extra


def test_concurrent_first_requests_cannot_double_load(fakes):
    outs, lock, barrier = [], threading.Lock(), threading.Barrier(8)

    def go():
        barrier.wait()
        s = embed_api.state()
        with lock:
            outs.append(s)

    threads = [threading.Thread(target=go) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert all(o is outs[0] for o in outs)             # one shared state object
    assert fakes.count("embedder") == 1                # ...and exactly one model load


def test_health_reports_resident_models(fakes):
    with TestClient(embed_api.app) as client:
        body = client.get("/health").json()
    assert body["ok"] is True
    assert any("embedder" in x for x in body["resident"])
    assert any("reranker" in x for x in body["resident"])


def test_health_with_reranker_none_lists_embedder_only(fakes, monkeypatch):
    monkeypatch.setenv("GA_RERANKER", "none")
    with TestClient(embed_api.app) as client:
        body = client.get("/health").json()
    assert body["reranker"] == "none"
    assert body["resident"] and all("reranker" not in x for x in body["resident"])
