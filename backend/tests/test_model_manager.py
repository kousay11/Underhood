"""U-04: the model manager owns the in-process model lifecycle (PRD section D).

Fake handles only — no real weights: the policy is exercised with adapters that
record load/evict calls:
  - laziness: nothing heavy loads before first use
  - mutual exclusion: loading the VLM evicts the critic and vice versa (model
    released + CUDA cache cleared, in the manager, in one place)
  - the health payload reports the resident heavy set
  - device selection: an explicit request wins, auto falls back without a GPU
"""
import sys
import threading
import types

import pytest

from car_diag import models
from car_diag.models import ModelManager
from conftest import HandleAdapter


@pytest.fixture
def fakes():
    return {
        "vlm": HandleAdapter("vlm"),
        "critic": HandleAdapter("critic"),
        "audio": HandleAdapter("audio", heavy=False),
        "yolo": HandleAdapter("yolo", heavy=False),
    }


@pytest.fixture
def rig(fakes, monkeypatch):
    evicts = []
    monkeypatch.setattr(models, "clear_cuda", lambda: evicts.append("evict"))
    return ModelManager(fakes), evicts


def test_nothing_heavy_loads_before_first_use(rig, fakes):
    m, _ = rig
    assert m.resident() == []
    assert m.health()["resident"] == []
    assert all(a.loads == 0 for a in fakes.values())


def test_get_is_lazy_and_cached(rig, fakes):
    m, _ = rig
    h = m.get("audio")
    assert fakes["audio"].loads == 1
    assert m.get("audio") is h                      # second call: no reload
    assert fakes["audio"].loads == 1
    for name in ("vlm", "critic", "yolo"):          # nothing else was touched
        assert fakes[name].loads == 0
    assert m.resident() == []                       # audio is small, not a heavy resident


def test_loading_vlm_evicts_critic(rig, fakes, evicts=None):
    m, evicts = rig
    m.get("critic")
    assert m.resident() == ["critic"]
    m.get("vlm")
    assert fakes["critic"].unloads == 1             # critic model released
    assert fakes["vlm"].loads == 1
    assert m.resident() == ["vlm"]                  # vlm now resident, critic not
    assert evicts.count("evict") == 1               # CUDA cache cleared once, by the manager


def test_loading_critic_evicts_vlm(rig, fakes):
    m, evicts = rig
    m.get("vlm")
    m.get("critic")
    assert fakes["vlm"].unloads == 1
    assert m.resident() == ["critic"]
    assert evicts == ["evict"]


def test_health_reports_resident_set(rig, fakes):
    m, _ = rig
    m.get("critic")
    m.get("audio")
    h = m.health()
    assert h["ok"] is True
    assert h["resident"] == ["critic"]              # heavy only: small handles never listed
    assert h["models"]["critic"]["heavy"] is True
    assert h["models"]["audio"]["heavy"] is False


def test_small_models_are_never_evicted(rig, fakes):
    m, _ = rig
    m.get("audio")
    m.get("yolo")
    m.get("vlm")
    m.get("vlm")
    assert fakes["vlm"].loads == 1                  # cached while resident
    assert fakes["audio"].unloads == 0
    assert fakes["yolo"].unloads == 0


def test_explicit_unload(rig, fakes):
    m, _ = rig
    first = m.get("critic")
    m.unload("critic")
    assert fakes["critic"].unloads == 1
    assert m.resident() == []
    m.unload("vlm")                                  # unloading a not-loaded handle is a no-op
    assert fakes["vlm"].unloads == 0
    second = m.get("critic")                         # lazy reload
    assert second is not first and fakes["critic"].loads == 2


def test_concurrent_get_loads_once(rig, fakes):
    fakes["critic"].delay = 0.05
    m, _ = rig
    outs = []
    lock = threading.Lock()
    barrier = threading.Barrier(8)

    def go():
        barrier.wait()
        h = m.get("critic")
        with lock:
            outs.append(h)

    threads = [threading.Thread(target=go) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert all(o is outs[0] for o in outs)           # one shared handle, no double load
    assert fakes["critic"].loads == 1


def _fake_torch(cuda_available, mps_available=False, free_mb=None, fail_mem_info=False):
    m = types.ModuleType("torch")

    class _Cuda:
        @staticmethod
        def is_available():
            return cuda_available

        @staticmethod
        def empty_cache():
            pass

        @staticmethod
        def mem_get_info():
            if fail_mem_info:
                raise RuntimeError("no CUDA runtime")
            return (free_mb or 0) * 1_000_000, 32 * 1_000_000 * 1_000_000

    class _Mps:
        @staticmethod
        def is_available():
            return mps_available

    m.cuda = _Cuda  # type: ignore[reportAttributeAccessIssue]  # dynamic duck-typed fake (cf. retrieval/tests/test_device.py)
    m.backends = types.SimpleNamespace(mps=_Mps)  # type: ignore[reportAttributeAccessIssue]
    return m


def test_pick_backend_device_explicit_wins(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", _fake_torch(False))
    assert models.pick_backend_device("cpu") == "cpu"


def test_pick_backend_device_auto_falls_back_without_gpu(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", _fake_torch(False))
    assert models.pick_backend_device(None) == "cpu"
    assert models.pick_backend_device("auto") == "cpu"


def test_pick_backend_device_auto_prefers_gpu(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", _fake_torch(True))
    assert models.pick_backend_device("auto") == "cuda"


def test_pick_backend_device_skips_occupied_gpu(monkeypatch):
    """The GPU can be 'available' yet VRAM-occupied (a local LLM server holding 30/32 GB):
    auto must not pick cuda when less than min_free_mb is free, or the load OOMs (the
    retrieval service's pick_device makes the same check, GA_MIN_FREE_MB)."""
    monkeypatch.setitem(sys.modules, "torch", _fake_torch(True, free_mb=61))
    assert models.pick_backend_device("auto", min_free_mb=3000) == "cpu"


def test_pick_backend_device_uses_gpu_when_vram_free(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", _fake_torch(True, free_mb=8000))
    assert models.pick_backend_device("auto", min_free_mb=3000) == "cuda"


def test_pick_backend_device_mem_query_failure_falls_back(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", _fake_torch(True, fail_mem_info=True))
    assert models.pick_backend_device("auto", min_free_mb=3000) == "cpu"


def test_critic_adapter_uses_configured_min_free(monkeypatch):
    """The critic adapter applies the backend's min-free-VRAM policy (settings-driven)."""
    import types as _types

    import car_diag.models as models

    monkeypatch.setitem(sys.modules, "torch", _fake_torch(True, free_mb=100))
    loaded = {}

    class FakeD1:
        def __init__(self, name, device):
            loaded["device"] = device
            self.device = device

    monkeypatch.setattr(models, "D1Judge", FakeD1)
    monkeypatch.setattr(models, "settings", _types.SimpleNamespace(critic_model="fake-d1",
                                                                  critic_device="auto",
                                                                  min_free_mb=3000))
    h = models.CriticAdapter().load()
    assert h.device == "cpu" and loaded["device"] == "cpu"   # 100 MiB free < 3000 -> no doomed cuda load
