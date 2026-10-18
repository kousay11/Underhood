"""Device policy: an explicit request wins; auto takes the GPU only when it has enough free VRAM (no torch needed)."""
import sys
import types

import pytest

from garage_agent import device


def fake_torch(cuda=True, free_mb=10_000, mps=False):
    t = types.SimpleNamespace()
    t.cuda = types.SimpleNamespace(is_available=lambda: cuda, mem_get_info=lambda: (free_mb * 1_000_000, 32_000 * 1_000_000))
    t.backends = types.SimpleNamespace(mps=types.SimpleNamespace(is_available=lambda: mps))
    return t


@pytest.fixture
def torch(monkeypatch):
    def install(**kw):
        monkeypatch.setitem(sys.modules, "torch", fake_torch(**kw))
    return install


def test_explicit_request_wins(torch):
    torch(cuda=True, free_mb=30_000)
    assert device.pick_device("cpu", min_free_mb=1) == "cpu"
    assert device.pick_device("cuda:1") == "cuda:1"


def test_auto_takes_the_gpu_when_enough_vram_is_free(torch):
    torch(cuda=True, free_mb=9_000)
    assert device.pick_device(None, min_free_mb=8_192) == "cuda"
    assert device.pick_device("auto", min_free_mb=0) == "cuda"


def test_auto_falls_back_when_the_gpu_is_occupied(torch):
    torch(cuda=True, free_mb=2_000)                    # e.g. a local LLM server holds the VRAM
    assert device.pick_device(None, min_free_mb=8_192) == "cpu"
    torch(cuda=True, free_mb=2_000, mps=True)
    assert device.pick_device(None, min_free_mb=8_192) == "mps"


def test_no_gpu_and_no_torch(torch, monkeypatch):
    torch(cuda=False)
    assert device.pick_device() == "cpu"
    monkeypatch.setitem(sys.modules, "torch", None)    # import torch -> ImportError
    assert device.pick_device() == "cpu"


def test_ultralytics_device_names():
    assert device.ultralytics_device("cuda") == "0"
    assert device.ultralytics_device("cuda:1") == "1"
    assert device.ultralytics_device("cpu") == "cpu"


def test_resident_registry():
    device.forget("yolo")
    device.mark_resident("yolo", "cpu")
    device.mark_resident("ast", "cuda", "float32")
    r = device.resident()
    assert r["yolo"] == {"device": "cpu"} and r["ast"] == {"device": "cuda", "dtype": "float32"}
    device.forget("ast"); device.forget("yolo")
    assert "ast" not in device.resident()
