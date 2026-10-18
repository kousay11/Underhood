"""Device policy for the heavy models of this process (and of the decision server).

The GPU can be 'available' yet VRAM-occupied (a local LLM server, the retrieval service's embedder and
reranker), so a naive `cuda if available` either runs out of memory or squats the last free sliver.
Auto picks cuda only when enough VRAM is free, else mps, else cpu; an explicit request always wins.
The retrieval service applies the same rule to its own models (retrieval/rag_common.pick_device).

Loaded models are recorded here so /api/health can report what is resident in this process, and where.
"""
import threading


def pick_device(requested=None, min_free_mb=0):
    """'cuda' only if the GPU is available AND has >= min_free_mb free (MB); else 'mps'/'cpu'."""
    if requested and requested != "auto":
        return requested
    try:
        import torch
        if torch.cuda.is_available():
            if min_free_mb > 0:
                free_bytes, _total = torch.cuda.mem_get_info()
                if free_bytes / 1_000_000 < min_free_mb:
                    return _mps_or_cpu(torch)
            return "cuda"
        return _mps_or_cpu(torch)
    except Exception:
        return "cpu"


def _mps_or_cpu(torch):
    mps = getattr(getattr(torch, "backends", None), "mps", None)
    try:
        return "mps" if mps is not None and mps.is_available() else "cpu"
    except Exception:
        return "cpu"


def ultralytics_device(dev):
    """Ultralytics takes GPU indices ('0', '1'), not 'cuda' / 'cuda:1'."""
    if dev == "cuda":
        return "0"
    if dev.startswith("cuda:"):
        return dev.split(":", 1)[1]
    return dev


_resident = {}
_lock = threading.Lock()


def mark_resident(name, device, dtype=None):
    with _lock:
        _resident[name] = {"device": device, **({"dtype": dtype} if dtype else {})}


def forget(name):
    with _lock:
        _resident.pop(name, None)


def resident():
    """{model name: {device, dtype?}} for the heavy models currently loaded in this process."""
    with _lock:
        return {k: dict(v) for k, v in sorted(_resident.items())}
