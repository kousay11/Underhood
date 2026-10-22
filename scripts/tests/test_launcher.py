import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile
from types import SimpleNamespace
import pytest

spec = importlib.util.spec_from_file_location(
    "garage", Path(__file__).resolve().parents[1] / "garage.py"
)
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(g, "ROOT", tmp_path)
    monkeypatch.setattr(g, "STATE", tmp_path / ".garage")
    return tmp_path


def asset(p):
    return {"name": p.name, "size": p.stat().st_size, "sha256": g.digest(p)}


def test_existing_download_verified_without_network(isolated, monkeypatch):
    p = g.STATE / "downloads/data.snapshot"
    p.parent.mkdir(parents=True)
    p.write_bytes(b"abc")
    monkeypatch.setattr(
        g.urllib.request, "urlopen", lambda *a, **k: pytest.fail("unexpected network")
    )
    assert g.acquire(asset(p)) == p


def test_bad_checksum_rejected(isolated):
    p = isolated / "data"
    p.write_bytes(b"abc")
    s = asset(p)
    s["sha256"] = "0" * 64
    with pytest.raises(g.GarageError):
        g.acquire(s, isolated)


def test_local_assets_no_public_url_needed(isolated):
    p = isolated / "data"
    p.write_bytes(b"test")
    assert g.acquire(asset(p), isolated) == p


def test_missing_release_actionable(isolated):
    with pytest.raises(g.GarageError, match="assets-dir"):
        g.acquire({"name": "test", "size": 3, "sha256": "0" * 64})


def test_disk_full(isolated, monkeypatch):
    monkeypatch.setattr(g.shutil, "disk_usage", lambda p: SimpleNamespace(free=0))
    with pytest.raises(g.GarageError, match="Espace"):
        g.disk_check(isolated, 100)


def test_env_preserves_unrelated_values(isolated):
    p = isolated / ".env"
    p.write_text("# hello\nLLM_API_KEY=secret\nRAG_RERANK=false\nAPP_API_KEY=private\n")
    g.env_write(p, {"RAG_RERANK": "true"})
    assert g.env_read(p) == {
        "LLM_API_KEY": "secret",
        "RAG_RERANK": "true",
        "APP_API_KEY": "private",
    }
    if os.name != "nt":
        assert p.stat().st_mode & 0o777 == 0o600


@pytest.mark.parametrize(
    "name",
    [
        "../escape",
        "models/car-audio-v3-best/../../escape",
        "backend/.env",
        "models/car-audio-v3-best/..\\escape",
    ],
)
def test_archive_escape_rejected(isolated, name):
    p = isolated / "bad.zip"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr(name, "bad")
    with pytest.raises(g.GarageError):
        g.extract_models(p)


def test_existing_model_not_overwritten(isolated):
    p = isolated / "models/best.pt"
    p.parent.mkdir()
    p.write_bytes(b"original")
    zpath = isolated / "models.zip"
    with zipfile.ZipFile(zpath, "w") as z:
        z.writestr("models/best.pt", b"changed")
    with pytest.raises(g.GarageError):
        g.extract_models(zpath)
    assert p.read_bytes() == b"original"


def test_extract_idempotent(isolated):
    p = isolated / "models.zip"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr("models/best.pt", b"weights")
    g.extract_models(p)
    g.extract_models(p)
    assert (isolated / "models/best.pt").read_bytes() == b"weights"


def test_pid_reuse_never_killed(isolated):
    import psutil

    current = {"pid": os.getpid(), "created": psutil.Process().create_time() - 100}
    assert not g.alive(current)
    g.stop_process(current)


def test_stop_owned_process_only(isolated):
    import psutil

    p = subprocess.Popen([sys.executable, "-c", "import time;time.sleep(60)"])
    try:
        rec = {"pid": p.pid, "created": psutil.Process(p.pid).create_time()}
        assert g.alive(rec)
        g.stop_process(rec)
        assert not g.alive(rec)
    finally:
        if p.poll() is None:
            p.kill()
        p.wait()


def test_snapshot_compatibility():
    info = {
        "points_count": 3,
        "config": {
            "params": {
                "vectors": {"dense": {"size": 1024}},
                "sparse_vectors": {"sparse": {}},
            }
        },
    }
    g.validate_collection(info, {"points_count": 3}, exact=True)
    with pytest.raises(g.GarageError):
        g.validate_collection(info, {"points_count": 4}, exact=True)
    info["config"]["params"]["vectors"]["dense"]["size"] = 768
    with pytest.raises(g.GarageError):
        g.validate_collection(info, {})


def test_export_version_cannot_escape(isolated):
    with pytest.raises(g.GarageError):
        g.prepare_release(SimpleNamespace(version="../oops"))


def test_foreign_qdrant_never_started(isolated, monkeypatch):
    def out(args):
        return (
            json.dumps(
                [
                    {
                        "Mounts": [
                            {
                                "Destination": "/qdrant/storage",
                                "Source": "/foreign/storage",
                            }
                        ]
                    }
                ]
            )
            if args[1] == "inspect"
            else "id"
        )

    monkeypatch.setattr(g, "output", out)
    monkeypatch.setattr(
        g, "run", lambda *a, **k: pytest.fail("must not mutate foreign container")
    )
    with pytest.raises(g.GarageError, match="autre dossier"):
        g.ensure_qdrant({})


def test_partial_download_restarted_then_verified(isolated, monkeypatch):
    import io

    p = g.STATE / "downloads/a"
    p.parent.mkdir(parents=True)
    p.with_suffix(".part").write_bytes(b"partial")
    payload = b"complete"
    monkeypatch.setattr(
        g.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(payload)
    )
    s = {
        "name": "a",
        "size": len(payload),
        "sha256": g.hashlib.sha256(payload).hexdigest(),
        "url": "https://example.test/a",
    }
    assert g.acquire(s).read_bytes() == payload


def test_windows_mount_paths(monkeypatch):
    from pathlib import PureWindowsPath

    monkeypatch.setattr(g, "WIN", True)
    monkeypatch.setattr(g, "ROOT", PureWindowsPath("C:/Projects/UnderHood"))
    assert g.same_storage_mount(
        "/run/desktop/mnt/host/c/Projects/UnderHood/qdrant/storage"
    )
    assert g.same_storage_mount("C:\\Projects\\UnderHood\\qdrant\\storage")
    assert not g.same_storage_mount("/run/desktop/mnt/host/c/Other/qdrant/storage")


def test_stop_keeps_external_services(isolated, monkeypatch):
    monkeypatch.setattr(
        g, "run", lambda *a, **k: pytest.fail("must not stop external Docker")
    )
    g.stop(SimpleNamespace())
    assert not g.state()


def test_live_external_port_blocks_setup(isolated, monkeypatch):
    m = {
        "schema": 1,
        "collection": g.COLLECTION,
        "assets": {"models": {"url": "https://example.test/models"}},
    }
    g.save_json(isolated / "scripts/assets-manifest.json", m)
    monkeypatch.setattr(g.shutil, "which", lambda _: "/tool")
    monkeypatch.setattr(g, "output", lambda _: "v24.21.0")
    monkeypatch.setattr(g, "run", lambda *a, **k: None)
    monkeypatch.setattr(g, "occupied", lambda port: port == 8000)
    with pytest.raises(g.GarageError, match="Arrêter backend"):
        g.setup(SimpleNamespace(assets_dir=None, profile="cpu"))


def test_release_assets_archive_allowlist():
    root = Path(__file__).resolve().parents[2]
    p = root / "dist-assets/rag-data-v1/perception-models.zip"
    if not p.exists():
        pytest.skip("maintainer assets absent in clean clone")
    with zipfile.ZipFile(p) as z:
        assert len(z.namelist()) == 9
        assert not any(
            ".env" in n or "training_args" in n or "runs/" in n for n in z.namelist()
        )


def test_real_process_start_restart_stop(isolated, monkeypatch):
    import socket

    ports = {}
    for name in g.PORTS:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            ports[name] = sock.getsockname()[1]
    monkeypatch.setattr(g, "PORTS", ports)
    monkeypatch.setattr(g, "ensure_qdrant", lambda m: None)
    monkeypatch.setattr(g, "collection_info", lambda: {"points_count": 1})
    monkeypatch.setattr(g, "validate_collection", lambda *a, **k: None)
    for folder in ("retrieval", "backend", "mobile"):
        (isolated / folder).mkdir()
    g.save_json(g.STATE / "config.json", {"profile": "cpu", "manifest": {}})
    real_popen = g.subprocess.Popen
    launched = []

    def fake_service(command, **kwargs):
        # Real sockets and real owned child processes; model/server internals are irrelevant here.
        name = next(
            n
            for n in ports
            if kwargs["cwd"].name
            == {"rag": "retrieval", "backend": "backend", "mobile": "mobile"}[n]
        )
        worker = (
            'from http.server import BaseHTTPRequestHandler,HTTPServer\nclass H(BaseHTTPRequestHandler):\n def do_GET(self):\n  self.send_response(200);self.end_headers();self.wfile.write(b"{}")\nHTTPServer(("127.0.0.1",'
            + str(ports[name])
            + "),H).serve_forever()"
        )
        p = real_popen([sys.executable, "-c", worker], **kwargs)
        launched.append(p)
        return p

    monkeypatch.setattr(g.subprocess, "Popen", fake_service)
    try:
        g.start(SimpleNamespace(host_ip="127.0.0.1"))
        assert len(launched) == 3
        g.start(SimpleNamespace(host_ip="127.0.0.1"))
        assert len(launched) == 3
        g.stop(SimpleNamespace())
        assert not g.state()
        assert all(not g.occupied(p) for p in ports.values())
    finally:
        for p in launched:
            if p.poll() is None:
                p.kill()
            p.wait()
