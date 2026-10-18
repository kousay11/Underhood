"""HTTP wrapper for the decision model LiquidAI/d1-3B (used by the Critic / Safety Agent).

d1-3B answers named, typed questions about a state in one forward pass (`model.system_one`), so it
cannot be served by an OpenAI chat endpoint. Run this next to the GPU:

  python decision_server.py --host 0.0.0.0 --port 8020                 # downloads LiquidAI/d1-3B (6.2 GB) once
  python decision_server.py --fake                                     # no model: fixed answers, for tests

POST /system_one        {"state": ..., "questions": {name: question}, "images": [base64, ...]}
POST /system_one_batch  {"requests": [{"state", "questions", "images"}, ...]}  -> {"responses": [...]}
GET  /health
Needs transformers >= 5.14, torch, pillow. bf16 on a GPU needs ~7 GB VRAM; CPU works in float32 (~13 GB RAM, slow).
Device: an explicit --device wins; otherwise the GPU is used only when DECISION_MIN_FREE_MB (default 8192) of VRAM is
free, so a GPU held by another model makes the server fall back to CPU instead of running out of memory.
"""
from __future__ import annotations

import argparse
import base64
import io
import os
import threading
import time

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from garage_agent.device import pick_device   # import-light (torch is imported lazily)

app = FastAPI(title="d1-3B decision server")
_engine = {"model": None, "name": None, "device": None, "dtype": None, "fake": False}
_lock = threading.Lock()


class Req(BaseModel):
    state: object = None
    questions: dict
    images: list[str] = Field(default_factory=list)


class BatchReq(BaseModel):
    requests: list[Req]


def _images(b64s):
    from PIL import Image
    return [Image.open(io.BytesIO(base64.b64decode(b))).convert("RGB") for b in b64s]


def _fake_answer(q):
    """Deterministic stand-in with d1's answer shapes (tests only)."""
    t = q.get("type")
    if t == "noul":
        return {"type": "noul", "noul": 0.7}
    crit = q.get("criteria") or {}
    names = list(crit) if isinstance(crit, dict) else [str(i) for i in range(len(crit))]
    probs = {n: (0.6 if i == 0 else 0.4 / max(1, len(names) - 1)) for i, n in enumerate(names)}
    if t == "choice":
        return {"type": "choice", "choice": names[0], "confidence": 0.6, "probabilities": probs}
    return {"type": "score", "score": sum(i * p for i, p in enumerate(probs.values())), "confidence": 0.6,
            "probabilities": probs, "legend": {str(i): str(c) for i, c in enumerate(crit)}}


def load(name, device=None, compile_=False, dtype_name=None):
    import torch
    from transformers import AutoModel
    device = pick_device(device, int(os.environ.get("DECISION_MIN_FREE_MB", 8192)))   # GPU only if ~7 GB are free
    dtype = getattr(torch, dtype_name) if dtype_name else (torch.float32 if device == "cpu" else torch.bfloat16)
    model = AutoModel.from_pretrained(name, trust_remote_code=True, dtype=dtype).to(device)
    if compile_ and device.startswith("cuda"):
        model.compile(mode="reduce-overhead")
    _engine.update(model=model, name=name, device=device, dtype=str(dtype))


def run_batch(reqs):
    if _engine["fake"]:
        return [{"answers": {n: _fake_answer(q) for n, q in r.questions.items()},
                 "usage": {"input_tokens": 0, "output_tokens": 0}, "fake": True} for r in reqs]
    if _engine["model"] is None:
        raise HTTPException(503, "model not loaded")
    batch = []
    for r in reqs:
        ims = _images(r.images) if r.images else None
        batch.append((r.state, r.questions, ims) if ims else (r.state, r.questions))
    with _lock:                       # one forward pass at a time on the GPU
        return _engine["model"].system_one_batch(batch)


@app.get("/health")
def health():
    return {"ok": _engine["fake"] or _engine["model"] is not None, "model": _engine["name"],
            "device": _engine["device"], "dtype": _engine["dtype"], "fake": _engine["fake"]}


@app.post("/system_one")
def system_one(r: Req):
    t0 = time.time()
    out = run_batch([r])[0]
    return dict(out, ms=round((time.time() - t0) * 1000, 1))


@app.post("/system_one_batch")
def system_one_batch(b: BatchReq):
    t0 = time.time()
    return {"responses": run_batch(b.requests), "ms": round((time.time() - t0) * 1000, 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8020)
    ap.add_argument("--model", default=os.environ.get("DECISION_MODEL", "LiquidAI/d1-3B"))
    ap.add_argument("--device", default=None, help="cuda | cuda:1 | cpu (default: cuda only if DECISION_MIN_FREE_MB of VRAM is free, else cpu)")
    ap.add_argument("--compile", action="store_true", help="CUDA graphs for single questions (warm-up needed)")
    ap.add_argument("--dtype", default=None, help="bfloat16 | float16 | float32 (default: bf16 on GPU, fp32 on CPU; "
                                                     "bfloat16 halves CPU RAM to ~7 GB, slower)")
    ap.add_argument("--fake", action="store_true", help="no model, fixed answers (tests)")
    a = ap.parse_args()
    if a.fake:
        _engine.update(fake=True, name="fake")
    else:
        print(f"loading {a.model} ...", flush=True)
        load(a.model, a.device, a.compile, a.dtype)
        print(f"loaded on {_engine['device']} ({_engine['dtype']})", flush=True)
    import uvicorn
    uvicorn.run(app, host=a.host, port=a.port)


if __name__ == "__main__":
    main()
