"""U-06 AC1/AC5 + US33/US13: per-run model overrides — validated against the allow-list
(unknown -> 4xx with the allowed list, never a silent fallback) and applied to EVERY LLM
call of the run (intake extraction, reformulation, hypotheses, writer — no mixed
generations mid-run). Real graph; the LLMs are fakes that capture the per-run provider,
the critic/retrieval seams are faked (no weights, no llama-swap, no d1)."""
from types import SimpleNamespace

from fastapi.testclient import TestClient

from car_diag import graph as graph_mod
from car_diag.agents import critic as critic_mod
from car_diag.agents import diagnostic as diag_mod
from car_diag.agents import intake as intake_mod
from car_diag.agents import writer as writer_mod
from car_diag.models import ModelManager
from car_diag.state import Hypothesis, Vehicle
from conftest import HandleAdapter
from test_providers import _patch
from test_service_real_graph import FakeJudge
from test_stream_contract import sse_events


def _client(monkeypatch, tmp_path, capture,
            local_ids=("qwen3.5-9b-thinking", "minicpm-v-4.7-1b", "some-text-14b")):
    _patch(monkeypatch, tmp_path, list(local_ids))
    # real graph; the LLMs are fakes that capture the per-run provider kwarg
    monkeypatch.setattr(intake_mod, "ask_json",
                        lambda system, user, schema, **k: (capture.append(k.get("provider"))
                                                           or Vehicle(make="peugeot", model="208")))

    def diag_ask(system, user, schema, **k):
        capture.append(k.get("provider"))
        if schema is diag_mod.Reformulation:
            return diag_mod.Reformulation(queries=["huile voyant peugeot"], systems=["engine"])
        return diag_mod.HypothesisList(hypotheses=[Hypothesis(cause="low oil", system="engine",
                                                              confidence=0.8, rationale="r",
                                                              source_ids=["S1"])])
    monkeypatch.setattr(diag_mod, "ask_json", diag_ask)
    monkeypatch.setattr(writer_mod, "ask_json",
                        lambda system, user, schema, **k: (capture.append(k.get("provider"))
                                                           or writer_mod.ClientMessage(
                                                               lights_explained=["l'huile est basse"],
                                                               urgency_sentence="bientôt",
                                                               likely_causes=["niveau d'huile bas"],
                                                               what_to_do_now=["vérifier"])))
    m = ModelManager({"critic": HandleAdapter("critic", FakeJudge(), heavy=True)})
    monkeypatch.setattr(critic_mod, "manager", m)
    import server as service
    monkeypatch.setattr(service, "settings", SimpleNamespace(output_dir=str(tmp_path / "out")))
    monkeypatch.setattr(writer_mod, "settings", SimpleNamespace(output_dir=str(tmp_path / "out")))
    return TestClient(service.build_app(graph_mod.build_graph(), model_manager=m))


def test_valid_llm_override_applies_to_every_llm_call_of_the_run(fake_http, tmp_path, monkeypatch):
    capture = []
    client = _client(monkeypatch, tmp_path, capture)
    r = client.post("/diag/run", data={"text": "niveau d'huile bas", "vehicle_text": "peugeot 208",
                                       "llm_model": "minicpm-v-4.7-1b"})
    assert r.status_code == 200
    assert sse_events(r)[-1][0] == "report"
    # every LLM call of the run (intake, reformulation, hypotheses, writer) used the override —
    # no mixed generations mid-run
    assert len(capture) == 4
    assert all(p is not None and p.model == "minicpm-v-4.7-1b" for p in capture)


def test_run_without_override_uses_the_default_provider(fake_http, tmp_path, monkeypatch):
    """No per-run override and no persisted default: every LLM call uses the env default
    (injected by the service, so the run is explicit about its provider end to end)."""
    capture = []
    client = _client(monkeypatch, tmp_path, capture)
    r = client.post("/diag/run", data={"text": "niveau d'huile bas", "vehicle_text": "peugeot 208"})
    assert r.status_code == 200 and sse_events(r)[-1][0] == "report"
    assert len(capture) == 4 and all(p is not None and p.model == "qwen3.5-9b-thinking"
                                     for p in capture)


def test_unknown_llm_override_400_with_allowed_list_and_nothing_runs(fake_http, tmp_path, monkeypatch):
    capture = []
    client = _client(monkeypatch, tmp_path, capture)
    r = client.post("/diag/run", data={"text": "x", "vehicle_text": "peugeot",
                                       "llm_model": "qwen-typo-9b"})
    assert r.status_code == 400
    detail = r.json()["detail"]
    assert "qwen-typo-9b" in detail and "qwen3.5-9b-thinking" in detail
    assert capture == []    # the run never started — never a silent fallback


def test_unknown_vlm_override_400_with_allowed_list(fake_http, tmp_path, monkeypatch):
    capture = []
    client = _client(monkeypatch, tmp_path, capture)
    r = client.post("/diag/run", data={"text": "x", "vlm_model": "nope-vlm"})
    assert r.status_code == 400 and "nope-vlm" in r.json()["detail"]


def test_persisted_default_applies_to_new_runs_and_override_wins_for_one_run_only(
        fake_http, tmp_path, monkeypatch):
    """US40/AC2: POST /diag/models/default persists — NEW runs (no per-run override) use it;
    a per-run override still wins for that run only, without clobbering the persisted default."""
    capture = []
    client = _client(monkeypatch, tmp_path, capture)
    r = client.post("/diag/models/default", json={"role": "llm", "model": "minicpm-v-4.7-1b"})
    assert r.status_code == 200
    # new run, no override -> every LLM call uses the persisted default
    r = client.post("/diag/run", data={"text": "niveau d'huile bas", "vehicle_text": "peugeot 208"})
    assert r.status_code == 200 and sse_events(r)[-1][0] == "report"
    assert len(capture) == 4
    assert all(p is not None and p.model == "minicpm-v-4.7-1b" for p in capture)
    # a per-run override wins for that run only...
    capture.clear()
    r = client.post("/diag/run", data={"text": "x", "vehicle_text": "peugeot",
                                       "llm_model": "qwen3.5-9b-thinking"})
    assert r.status_code == 200
    assert len(capture) == 4 and all(p.model == "qwen3.5-9b-thinking" for p in capture)
    # ...and the persisted default survives the override
    assert client.get("/diag/models").json()["llm"]["default"] == "minicpm-v-4.7-1b"
