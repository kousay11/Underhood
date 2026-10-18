"""U-06: model providers — (base_url, api_key, model, capabilities) per role (llm | vlm).
Pure logic: local-model discovery is injected (monkeypatched), settings are monkeypatched
(no real .env, no HTTP). The service endpoints and the /diag/run validation live in the
next slices; this file pins the allow-list composition, the override validation, and the
persisted-default precedence (override > persisted > env, never a silent fallback)."""
import json
from pathlib import Path
from types import SimpleNamespace

import car_diag.providers as providers


def _settings(**kw):
    base = dict(llm_base_url="http://localhost:8080/v1", llm_api_key="k-llm",
                llm_model="qwen3.5-9b-thinking", llm_temperature=0.1,
                vlm_base_url="http://localhost:8080/v1", vlm_model="qwen3.5-9b-thinking",
                local_models_url="http://localhost:8080/v1", local_models_api_key="k-local",
                vision_models="qwen3.5-9b-thinking,minicpm-v-4.7-1b",
                model_defaults_file="model_defaults.json")
    base.update(kw)
    return SimpleNamespace(**base)


def _patch(monkeypatch, tmp_path, local_ids, **kw):
    monkeypatch.setattr(providers, "settings", _settings(
        model_defaults_file=str(tmp_path / "defaults.json"), **kw))
    monkeypatch.setattr(providers, "local_model_ids", lambda: local_ids)


def test_allowlist_composes_env_provider_plus_local_models(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path,
           ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b", "some-text-14b"])
    al = providers.allowlist()
    # llm role: the env provider first, then every model the local server serves (no dups)
    llm = [e.model for e in al["llm"]]
    assert llm == ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b", "some-text-14b"]
    assert al["llm"][0].source == "env" and al["llm"][1].source == "local"
    # capabilities: only the vision-listed models advertise vision
    caps = {e.model: e.capabilities for e in al["llm"]}
    assert caps["qwen3.5-9b-thinking"] == ("vision",)
    assert caps["minicpm-v-4.7-1b"] == ("vision",)
    assert caps["some-text-14b"] == ()


def test_vlm_allowlist_is_the_env_vlm_plus_vision_capable_locals(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path,
           ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b", "some-text-14b"])
    vlm = [e.model for e in providers.allowlist()["vlm"]]
    # a text-only local model is not a VLM candidate — the picker would be noise
    assert vlm == ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"]
    # but the env-configured VLM provider is always in its own allow-list
    _patch(monkeypatch, tmp_path, ["minicpm-v-4.7-1b"], vlm_model="hosted-vlm-7b")
    vlm = [e.model for e in providers.allowlist()["vlm"]]
    assert "hosted-vlm-7b" in vlm and vlm[0] == "hosted-vlm-7b"


def test_validate_override_known_and_unknown(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path, ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"])
    al = providers.allowlist()
    p = providers.validate_override("llm", "minicpm-v-4.7-1b", al)
    assert p.model == "minicpm-v-4.7-1b" and p.base_url == "http://localhost:8080/v1"
    try:
        providers.validate_override("llm", "qwen-typo-9b", al)
        raise AssertionError("unknown model must raise")
    except ValueError as e:
        # the error carries the model AND the allowed list (ticket: never a silent fallback)
        assert "qwen-typo-9b" in str(e)
        assert "qwen3.5-9b-thinking" in str(e) and "minicpm-v-4.7-1b" in str(e)


def test_local_discovery_failure_never_breaks_the_allowlist(monkeypatch, tmp_path):
    """The local model server is down: the env provider stays selectable, nothing 500s.
    Exercised through the real seam — the HTTP call fails, local_model_ids swallows it
    and returns [], so the allow-list degrades to the env provider only."""
    monkeypatch.setattr(providers, "settings", _settings(
        model_defaults_file=str(tmp_path / "defaults.json")))
    import httpx
    def boom(*a, **k):
        raise httpx.ConnectError("connection refused")
    monkeypatch.setattr(httpx, "get", boom)
    al = providers.allowlist()
    assert [e.model for e in al["llm"]] == ["qwen3.5-9b-thinking"]


def test_persisted_default_roundtrip_and_precedence(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path, ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"])
    # no persisted default -> the env provider's model
    assert providers.resolve("llm", None).model == "qwen3.5-9b-thinking"
    # persisted default wins for new runs
    providers.write_default("llm", "minicpm-v-4.7-1b")
    assert providers.resolve("llm", None).model == "minicpm-v-4.7-1b"
    persisted = json.loads((tmp_path / "defaults.json").read_text())
    assert persisted == {"llm": "minicpm-v-4.7-1b"}
    # a per-run override beats the persisted default (for that run only)
    ov = providers.Provider(model="some-x", base_url="http://h/v1", api_key="k")
    assert providers.resolve("llm", ov).model == "some-x"
    # the persisted default is untouched by the override
    assert providers.resolve("llm", None).model == "minicpm-v-4.7-1b"
    # a persisted default that is no longer allowed falls back (never a silent break)
    providers.write_default("llm", "vanished-model")
    assert providers.resolve("llm", None).model == "qwen3.5-9b-thinking"


def test_vlm_role_persisted_default(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path, ["qwen3.5-9b-thinking", "minicpm-v-4.7-1b"])
    providers.write_default("vlm", "minicpm-v-4.7-1b")
    assert providers.resolve("vlm", None).model == "minicpm-v-4.7-1b"
    # roles stay independent
    assert providers.resolve("llm", None).model == "qwen3.5-9b-thinking"
