"""API tests with FastAPI's TestClient (offline: no LLM, no retrieval API, no decision model)."""
import json
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from garage_agent import api
from garage_agent.config import settings

ASSETS = Path(__file__).parent / "assets"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "rag_base_url", "http://127.0.0.1:9")
    monkeypatch.setattr(settings, "decision_backend", "off")
    monkeypatch.setattr(settings, "llm_base_url", "")
    monkeypatch.setattr(settings, "runs_dir", str(tmp_path))
    monkeypatch.setattr(api, "RUNS", tmp_path)
    return TestClient(api.app)


def test_health_and_catalog(client):
    h = client.get("/api/health").json()
    assert h["ok"] and h["vision"]["yolo_weights"] is True
    makes = client.get("/api/catalog/makes").json()
    assert any(m["key"] == "peugeot" for m in makes)
    models = client.get("/api/catalog/models", params={"make": "Peugeot"}).json()
    assert any(m["key"] == "208" for m in models)


def test_health_reports_resident_models(client):
    from garage_agent import device
    device.mark_resident("vision YOLO11s best.pt", "cpu")
    try:
        h = client.get("/api/health").json()
        assert h["resident"]["vision YOLO11s best.pt"] == {"device": "cpu"}
        assert h["device_policy"]["backend_device"] == settings.backend_device
    finally:
        device.forget("vision YOLO11s best.pt")


def test_async_job_with_photo(client):
    payload = {"text": "voyant rouge allumé", "vehicle": {"make": "Peugeot", "model": "208", "year": 2019}}
    with open(ASSETS / "dashboard.jpg", "rb") as f:
        r = client.post("/api/diagnoses", data={"payload": json.dumps(payload)},
                        files={"photo": ("dash.jpg", f, "image/jpeg")})
    assert r.status_code == 200
    job_id = r.json()["id"]
    for _ in range(240):
        j = client.get(f"/api/diagnoses/{job_id}").json()
        if j["status"] in ("done", "needs_info", "error"):
            break
        time.sleep(0.5)
    assert j["status"] == "done", j
    assert j["result"]["client"]["urgency"] == "stop"
    pdf = client.get(f"/api/diagnoses/{job_id}/report.pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    img = client.get(f"/api/diagnoses/{job_id}/photo")
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"


def test_needs_info_and_validation(client):
    r = client.post("/api/diagnose", data={"payload": json.dumps({"text": "bruit"})})
    assert r.json()["status"] == "needs_info"
    r = client.post("/api/diagnose", data={"payload": "{not json"})
    assert r.status_code == 422
    r = client.post("/api/diagnose", data={"payload": "{}"}, files={"photo": ("x.exe", b"MZ", "application/octet-stream")})
    assert r.status_code == 415
    assert client.get("/api/diagnoses/doesnotexist").status_code == 404


def test_api_key(client, monkeypatch):
    monkeypatch.setattr(settings, "api_key", "secret")
    assert client.get("/api/diagnoses/abc").status_code == 401
    assert client.get("/api/diagnoses/abc", headers={"X-API-Key": "secret"}).status_code == 404
