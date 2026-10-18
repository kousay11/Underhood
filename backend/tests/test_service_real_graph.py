"""U-05 AC1: the equivalent of `curl POST /diag/run` with text + dashboard photo + engine clip
returns the ordered SSE node events and a final report event; the PDF is downloadable by
report id. Heavy seams are faked (no weights, no network, no LLM) — the perception,
retrieval, critic and writer paths are the real code end to end."""
import json
import wave
from types import SimpleNamespace

import numpy as np
import torch
import torch.nn as nn
from fastapi.testclient import TestClient
from PIL import Image

from car_diag import graph as graph_mod
from car_diag.agents import critic as critic_mod
from car_diag.agents import diagnostic as diag_mod
from car_diag.agents import intake as intake_mod
from car_diag.agents import writer as writer_mod
from car_diag.models import ModelManager
from car_diag.perception import audio as audio_mod
from car_diag.perception import vision as vision_mod
from car_diag.state import Hypothesis, Vehicle
from conftest import HandleAdapter
from test_providers import _patch
from test_stream_contract import sse_events


def _arr(v):
    return SimpleNamespace(tolist=lambda v=v: v)


def _fake_yolo():
    # class index 6 = "Oil" in YOLO_SHORT (see car_diag.knowledge)
    boxes = SimpleNamespace(cls=_arr([6]), conf=_arr([0.92]), xyxy=_arr([[0.0, 0.0, 12.0, 12.0]]))
    return SimpleNamespace(predict=lambda *a, **k: [SimpleNamespace(boxes=boxes)])


class FakeJudge:
    kind = "fake"

    def batch(self, requests):
        return [{"supported": {"noul": 0.9}} if "supported" in q else {"urgency": {"choice": "soon",
                                                                                    "probabilities": {}}}
                for _st, q in requests]


def _fake_ast():
    class M(nn.Module):
        def __init__(self):
            super().__init__()
            self.config = SimpleNamespace(id2label={0: "normal", 1: "knocking", 2: "valve_train"})
            self.fc = nn.Linear(8, 3)

        def forward(self, x):
            return SimpleNamespace(logits=self.fc(x))

    class FakeFE:
        sampling_rate = 16000
        model_input_names = ["input_values"]

        def __call__(self, chunks, sampling_rate, return_tensors):
            return {"input_values": torch.randn(len(chunks), 8)}

    fe = FakeFE()
    model = M().eval()
    return fe, model, "cpu"

def _png() -> bytes:
    buf = __import__("io").BytesIO()
    Image.new("RGB", (32, 32), (200, 30, 30)).save(buf, format="PNG")
    return buf.getvalue()


def _wav(seconds=1.2, sr=16000) -> bytes:
    buf = __import__("io").BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        t = np.arange(int(seconds * sr)) / sr
        w.writeframes((np.sin(2 * np.pi * 90 * t) * 8000).astype(np.int16).tobytes())
    return buf.getvalue()


def _mock_llms(monkeypatch, seen):
    monkeypatch.setattr(intake_mod, "ask_json", lambda *a, **k: Vehicle(make="peugeot", model="208", year=2019))

    def diag_ask(system, user, schema, **kw):
        if schema is diag_mod.Reformulation:
            seen["diag_user"] = user
            return diag_mod.Reformulation(queries=["niveau d'huile voyant peugeot 208"], systems=["engine"])
        return diag_mod.HypothesisList(hypotheses=[Hypothesis(cause="low oil level", system="engine",
                                                              confidence=0.8, rationale="r", source_ids=["S1"])])

    monkeypatch.setattr(diag_mod, "ask_json", diag_ask)
    monkeypatch.setattr(writer_mod, "ask_json", lambda *a, **k: writer_mod.ClientMessage(
        lights_explained=["l'huile est basse"], urgency_sentence="faites vérifier bientôt",
        likely_causes=["niveau d'huile bas"], what_to_do_now=["vérifier le niveau d'huile"]))


def test_run_with_text_photo_and_clip_streams_the_full_pipeline(fake_http, tmp_path, monkeypatch):
    import server as service

    # deterministic provider seam: no live llama-swap discovery, no real .env, tmp defaults file
    _patch(monkeypatch, tmp_path, ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"])

    seen = {}
    _mock_llms(monkeypatch, seen)
    (tmp_path / "photo.png").write_bytes(_png())
    (tmp_path / "clip.wav").write_bytes(_wav())

    m = ModelManager({
        "yolo": HandleAdapter("yolo", _fake_yolo(), heavy=False),
        "audio": HandleAdapter("audio", _fake_ast(), heavy=False),
        "critic": HandleAdapter("critic", FakeJudge(), heavy=True),
        "vlm": HandleAdapter("vlm", object(), heavy=False),
    })
    for mod in (vision_mod, audio_mod, critic_mod):
        monkeypatch.setattr(mod, "manager", m)
    monkeypatch.setattr(service, "settings", SimpleNamespace(output_dir=str(tmp_path / "out")))
    monkeypatch.setattr(writer_mod, "settings", SimpleNamespace(output_dir=str(tmp_path / "out")))
    client = TestClient(service.build_app(graph_mod.build_graph(), model_manager=m))

    with open(tmp_path / "photo.png", "rb") as img, open(tmp_path / "clip.wav", "rb") as aud:
        r = client.post("/diag/run",
                        data={"text": "niveau d'huile bas, moteur qui cale",
                              "vehicle_text": "peugeot 208 2019",
                              "dtc_codes": ["P0301"],
                              "audio_context": "idle",
                              "measurements": json.dumps({"engine_off_v": "12.1 V"})},
                        files={"image": ("photo.png", img, "image/png"),
                               "audio": ("clip.wav", aud, "audio/wav")})
    assert r.status_code == 200
    ev = sse_events(r)
    nodes = [d["node"] for e, d in ev if e == "node"]
    assert nodes[0] == "intake" and sorted(nodes[1:3]) == ["audio", "vision"]
    assert nodes[3:] == ["diagnostic", "critic", "writer"]

    # perception ran for real through the manager handles (fake weights): lights + audio in state
    by_node = {d["node"]: d["state"] for e, d in ev if e == "node"}
    assert by_node["vision"]["lights"][0]["code"] == "Oil" and by_node["vision"]["lights"][0]["confidence"] == 0.92
    assert by_node["audio"]["audio"]["label"] in ("normal", "knocking", "valve_train")
    # the measurements flowed into the diagnostic context
    assert "Measurements: engine_off_v 12.1 V" in seen["diag_user"]
    # retrieval ran over the fake HTTP seam with citations into the report
    assert (by_node["diagnostic"]["evidence"][0]["citation"]["page"] == 17)

    # final report event: shape per the ticket (client summary, work order, urgency, flags, uncertainty, id)
    last = ev[-1]
    assert last[0] == "report"
    rep = last[1]
    assert len(rep["report_id"]) == 16
    # the fake detected a RED oil light: the critic's offline floor beats the fake judge's "soon"
    assert rep["urgency"] == "stop"
    assert any("Low Engine Oil Warning Light" in f and "RED/critical" in f for f in rep["safety_flags"])
    assert rep["uncertainty"]
    assert rep["client"]["likely_causes"] == ["niveau d'huile bas"]
    assert rep["mechanic"]["hypotheses"][0]["cause"] == "low oil level"
    assert rep["mechanic"]["evidence"][0]["citation"]["page"] == 17

    # the PDF is downloadable by report id (real reportlab render, not the bytes in the stream)
    pdf = client.get(f"/diag/reports/{rep['report_id']}.pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and len(pdf.content) > 1024
    assert "application/pdf" in pdf.headers["content-type"]

    # health reports the fake heavy critic as resident (the manager the service uses)
    assert "critic" in client.get("/diag/health").json()["resident"]
