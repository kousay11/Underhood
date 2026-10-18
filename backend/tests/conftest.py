"""Shared fakes for backend tests: a stub `httpx` module that records calls (no network),
and a fake model-manager adapter that records load/evict calls (no real weights).

The retrieval seam (car_diag.retrieval) imports the `httpx` module, so tests swap that
module attribute for a FakeHTTP instance. Nothing in these tests touches :8010.
"""
import time

import pytest

from car_diag.models import ModelHandle


class HandleAdapter:
    """Fake model-manager adapter: records load/unload calls.

    With a fixed `obj` it always returns that handle (behavioral tests); with `obj=None`
    it returns a fresh object per load (policy tests that must see a reload).
    """

    def __init__(self, name, obj=None, heavy=True, delay=0.0):
        self.name, self.obj, self.heavy, self.delay = name, obj, heavy, delay
        self.loads, self.unloads = 0, 0

    def load(self):
        if self.delay:
            time.sleep(self.delay)
        self.loads += 1
        return ModelHandle(obj=self.obj if self.obj is not None else object(),
                           heavy=self.heavy, device="cuda")

    def unload(self, handle):
        self.unloads += 1


class FakeResponse:
    def __init__(self, body, status_code=200):
        self._body, self.status_code = body, status_code

    def json(self):
        return self._body


class FakeHTTP:
    """Duck-typed stand-in for the httpx module (Client / post / get)."""

    def __init__(self, search=None, dtc=None, light=None, fail=False):
        self.search, self.dtc, self.light, self.fail = search, dtc, light, fail
        self.calls = []          # (method, path, payload-or-params)
        self.base_url = None

    def Client(self, base_url=None, timeout=None):
        self.base_url = base_url
        return self

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def post(self, path, **kw):
        self.calls.append(("POST", path, kw.get("json")))
        if self.fail:
            return FakeResponse({"error": "boom"}, 500)
        assert path == "/search", path
        return FakeResponse(self.search if self.search is not None else {"results": []})

    def get(self, path, **kw):
        self.calls.append(("GET", path, kw.get("params")))
        if self.fail:
            return FakeResponse({"error": "boom"}, 500)
        if path.startswith("/dtc/"):
            code = path.rsplit("/", 1)[-1]
            return FakeResponse(self.dtc if self.dtc is not None else {"code": code, "found": False})
        assert path == "/light", path
        return FakeResponse(self.light if self.light is not None else {})


CITATION = {"doc_id": "4abb38bf", "make": "Peugeot", "model": "208", "generation": "p2",
            "page": 17, "file": "Peugeot_208.p2_eGuide_fr_fr.pdf",
            "source_url": "https://public.servicebox.peugeot.com/x.pdf", "doc_format": "eGuide",
            "language": "fr"}

SEARCH_BODY = {
    "filter_used": "make+model+year",
    "dtc": [],
    "results": [
        {"score": 1.33, "rerank_score": 0.7, "filter_level": "make+model+year",
         "text": "Témoins lumineux ... niveau d'huile",
         "header": "Peugeot 208 (2019-2020) · Instruments de bord > Témoins lumineux",
         "doc_type": ["warning_light"], "color": None, "citation": CITATION},
        {"score": 0.5, "rerank_score": None, "filter_level": "make",
         "text": "Vidange moteur ... huile",
         "header": "Peugeot 208 (2019-2020) · Maintenance > Vidange",
         "doc_type": ["maintenance"], "color": None, "citation": {"doc_id": "d2", "make": "Peugeot",
                                                                  "model": "208", "file": "x.pdf"}},
    ],
}

OBDEX_P0301 = {"code": "P0301", "found": True, "category": "powertrain",
               "title": "Cylinder 1 Misfire Detected",
               "description": "Misfires concentrated on cylinder 1.",
               "common_causes": [{"cause": "Ignition coil for cylinder 1 failed", "likelihood": "high"},
                                  {"cause": "Spark plug for cylinder 1 worn or fouled", "likelihood": "high"}],
               "symptoms": ["Check engine light on or flashing", "Rough idle and uneven running"],
               "flags": {"mil": True},
               "repair": {"difficulty": "easy", "diy_possible": True,
                          "estimated_cost_eur": [40, 800], "estimated_hours": [0.3, 4]},
               "related_codes": ["P0302"], "source": "OBDex (CC0), SAE J2012 generic codes"}


@pytest.fixture
def fake_http(monkeypatch):
    import car_diag.retrieval as r
    fake = FakeHTTP(search=SEARCH_BODY, dtc=OBDEX_P0301)
    monkeypatch.setattr(r, "httpx", fake)
    return fake
