"""U-05 AC4: the CLI entry point and the standalone perception service are gone; YOLO + AST
load in the backend process (one copy each, via the model manager); the graph has exactly one
production caller (the service)."""
import re
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent

GRAPH_REF = re.compile(r"car_diag\.graph|from car_diag import graph|from \.graph import|from \.\.graph import")


def test_standalone_perception_service_is_gone():
    # media_api.py served AST/YOLO on :8011 in its own process — the file must not exist
    assert not list(ROOT.rglob("media_api.py"))


def test_cli_entry_point_is_gone():
    # the old CLI ran the graph from a top-level script; only the service may import it now
    assert not (BACKEND / "run.py").exists()
    top_level = [p.name for p in BACKEND.glob("*.py")]
    assert "server.py" in top_level and all(n in ("server.py",) for n in top_level)


def test_graph_has_exactly_one_production_caller():
    refs = []
    files = list((BACKEND / "car_diag").rglob("*.py")) + [BACKEND / "server.py"]
    for p in files:
        if GRAPH_REF.search(p.read_text()):
            refs.append(p.name)
    # server.py is the only production module that imports the graph (the tests import it
    # deliberately — they test the graph through the service's contract)
    assert refs == ["server.py"]


def test_yolo_and_ast_load_in_the_backend_process_through_the_manager():
    """One copy each: the perception code asks the model manager for handles (no local model
    construction), and the manager's adapter registry owns the yolo/audio loaders."""
    import car_diag.models as models_mod

    # the perception code asks the model manager for handles (no local model construction)
    for rel in ("car_diag/perception/vision.py", "car_diag/perception/audio.py"):
        src = (BACKEND / rel).read_text()
        assert not re.search(r"YOLO\(|from_pretrained|AST\(", src)
        assert re.search(r"manager\.get\(|manager\.vlm_handle\(", src)  # via the manager
    # the manager's registry (in the backend process) owns the perception model loaders
    assert {"yolo", "audio"} <= set(models_mod.build_manager()._adapters)


def test_web_proxy_has_a_single_backend_entry():
    cfg = (ROOT / "web" / "vite.config.ts").read_text()
    assert '"/diag": { target: "http://localhost:8011"' in cfg
    for gone in ('"/api"', '"/media"', '"/llm"'):
        assert gone not in cfg
