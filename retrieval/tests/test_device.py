"""Device selection (GPU -> CPU fallback) tests. CPU-only: torch is faked, no GPU, no Qdrant."""
import sys
import types

import rag_common


def fake_torch(available, free_mb=None, fail_mem_info=False):
    m = types.ModuleType("torch")

    class _Cuda:
        @staticmethod
        def is_available():
            return available

        @staticmethod
        def mem_get_info():
            if fail_mem_info:
                raise RuntimeError("driver wedged")
            return (int(free_mb or 0) * 1_000_000, 32_000 * 1_000_000)

    m.cuda = _Cuda  # dynamic module fake
    return m


def test_explicit_device_wins(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", fake_torch(False))
    assert rag_common.pick_device("cuda") == "cuda"
    assert rag_common.pick_device("cpu") == "cpu"


def test_no_gpu_falls_back_to_cpu(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", fake_torch(False))
    assert rag_common.pick_device(None) == "cpu"


def test_gpu_with_occupied_vram_falls_back_to_cpu(monkeypatch):
    # the real-world case: CUDA is 'available' but the local LLM server holds the VRAM
    monkeypatch.setitem(sys.modules, "torch", fake_torch(True, free_mb=800))
    assert rag_common.pick_device(None) == "cpu"


def test_gpu_with_free_vram_uses_cuda(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", fake_torch(True, free_mb=20_000))
    assert rag_common.pick_device(None) == "cuda"


def test_mem_query_failure_falls_back_to_cpu(monkeypatch):
    monkeypatch.setitem(sys.modules, "torch", fake_torch(True, fail_mem_info=True))
    assert rag_common.pick_device(None) == "cpu"
