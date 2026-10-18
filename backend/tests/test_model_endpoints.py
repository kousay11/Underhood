"""U-06 AC2: GET /diag/models (the configured allow-list + current default per role, for the
UI picker) and POST /diag/models/default (the persisted default). Fakes: local-model
discovery is monkeypatched, the defaults file lives in tmp — no real llama-swap, no real
backend/model_defaults.json. The api keys must never leave the backend (not in any payload)."""
from types import SimpleNamespace

from fastapi.testclient import TestClient

import car_diag.providers as providers
import server as service
from test_providers import _patch, _settings


def _client(monkeypatch, tmp_path, local_ids, **kw):
    _patch(monkeypatch, tmp_path, local_ids, **kw)
    return TestClient(service.build_app())


def test_get_models_lists_allowlist_and_current_default(monkeypatch, tmp_path):
    client = _client(monkeypatch, tmp_path,
                     ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b", "some-text-14b"])
    r = client.get("/diag/models")
    assert r.status_code == 200
    body = r.json()
    assert body["llm"]["default"] == "qwen3.5-9b-thinking"
    assert [e["model"] for e in body["llm"]["allowed"]] == \
        ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b", "some-text-14b"]
    caps = {e["model"]: e["capabilities"] for e in body["llm"]["allowed"]}
    assert caps["minicpm-v-4.7-1b"] == ["vision"] and caps["some-text-14b"] == []
    # the vlm role only offers vision-capable candidates
    assert [e["model"] for e in body["vlm"]["allowed"]] == ["qwen3.5-9b-thinking",
                                                            "minicpm-v-4.7-1b"]
    # the api keys are backend-side secrets: never in the picker payload
    assert "k-llm" not in r.text and "k-local" not in r.text


def test_set_default_persists_and_new_client_sees_it(monkeypatch, tmp_path):
    c1 = _client(monkeypatch, tmp_path, ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"])
    r = c1.post("/diag/models/default", json={"role": "llm", "model": "minicpm-v-4.7-1b"})
    assert r.status_code == 200 and r.json()["ok"] is True
    # GET on the same app reflects it
    assert c1.get("/diag/models").json()["llm"]["default"] == "minicpm-v-4.7-1b"
    assert c1.get("/diag/models").json()["vlm"]["default"] == "qwen3.5-9b-thinking"  # untouched
    # and it PERSISTED: a brand-new app instance reads it from the file
    c2 = TestClient(service.build_app())
    assert c2.get("/diag/models").json()["llm"]["default"] == "minicpm-v-4.7-1b"


def test_set_default_unknown_model_400_with_allowed_list(monkeypatch, tmp_path):
    client = _client(monkeypatch, tmp_path, ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"])
    r = client.post("/diag/models/default", json={"role": "llm", "model": "qwen-typo-9b"})
    assert r.status_code == 400
    detail = r.json()["detail"]
    assert "qwen-typo-9b" in detail and "qwen3.5-9b-thinking" in detail
    # nothing was persisted
    assert providers.read_defaults() == {}


def test_set_default_unknown_role_400(monkeypatch, tmp_path):
    client = _client(monkeypatch, tmp_path, ["qwen3.5-9b-thinking"])
    r = client.post("/diag/models/default", json={"role": "critic", "model": "x"})
    assert r.status_code == 400 and "critic" in r.json()["detail"]


def test_set_default_rejects_missing_fields(monkeypatch, tmp_path):
    client = _client(monkeypatch, tmp_path, ["qwen3.5-9b-thinking"])
    assert client.post("/diag/models/default", json={}).status_code == 400
