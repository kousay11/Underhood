"""Decision model for the Critic / Safety Agent: LiquidAI/d1-3B.

d1-3B is not a chat model: `model.system_one(state, questions, images)` answers named, typed questions
in one forward pass with calibrated probabilities:
  noul   -> {"type": "noul", "noul": P(yes)}
  choice -> {"type": "choice", "choice": name, "confidence": p, "probabilities": {name: p}}
  score  -> {"type": "score", "score": expected level, "confidence": p, "probabilities": {...}, "legend": {...}}

Backends (DECISION_BACKEND):
  http  -> decision_server.py (wraps the model; run it on the GPU machine), DECISION_BASE_URL
  local -> load the model in this process (transformers >= 5.14, trust_remote_code)
  llm   -> emulate the same answers with the chat LLM (role CRITIC), when d1 is not available
  off   -> no model: the Critic applies its hard rules only
On failure the primary backend falls back to DECISION_FALLBACK (llm | off)."""
from __future__ import annotations

import base64
import json
import logging
import threading

import httpx

from . import llm
from . import device
from .config import settings
from .prompts import DECISION_EMULATION_SYSTEM
from .schemas import ProbOut

log = logging.getLogger("garage.decision")
_lock = threading.Lock()
_local = None


def _b64_image(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode()


# ------------------------------------------------------------------ backends
def _http(requests):
    payload = {"requests": [{"state": s, "questions": q, "images": [_b64_image(p) for p in (imgs or [])]}
                            for s, q, imgs in requests]}
    with httpx.Client(timeout=settings.decision_timeout) as c:
        r = c.post(settings.decision_base_url.rstrip("/") + "/system_one_batch", json=payload)
        r.raise_for_status()
        return [x["answers"] for x in r.json()["responses"]]


def _openrouter(requests):
    """Hosted d1 (`liquid/d1`) through OpenRouter's System One endpoint: one state per call (text / JSON
    only, no images), calls run in parallel. Same answer shapes as the local model."""
    from concurrent.futures import ThreadPoolExecutor
    url = settings.decision_base_url.rstrip("/") + "/systemone"
    headers = {"Authorization": f"Bearer {settings.decision_api_key}", "Content-Type": "application/json",
               "HTTP-Referer": "https://github.com/garage-augmente", "X-Title": "UnderHood"}

    def one(req):
        state, questions, images = req
        if images:
            raise ValueError("the System One API does not take images")
        body = {"model": settings.decision_model, "state": state if state is not None else "", "questions": questions}
        r = httpx.post(url, json=body, headers=headers, timeout=settings.decision_timeout)
        if r.status_code != 200:
            raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
        return r.json()["answers"]

    with ThreadPoolExecutor(max_workers=min(8, len(requests))) as pool:
        return list(pool.map(one, requests))


def supports_images():
    return settings.decision_backend in ("http", "local")


def _local_model():
    global _local
    with _lock:
        if _local is None:
            import torch
            from transformers import AutoModel
            dev = device.pick_device(settings.decision_device, settings.decision_min_free_mb)
            dtype = torch.bfloat16 if dev.startswith("cuda") else torch.float32
            _local = AutoModel.from_pretrained(settings.decision_model, trust_remote_code=True, dtype=dtype).to(dev)
            device.mark_resident("decision " + settings.decision_model, dev, str(dtype).replace("torch.", ""))
        return _local


def _local_run(requests):
    from PIL import Image
    m = _local_model()
    reqs = []
    for s, q, imgs in requests:
        ims = [Image.open(p).convert("RGB") for p in (imgs or [])]
        reqs.append((s, q, ims) if ims else (s, q))
    return [x["answers"] for x in m.system_one_batch(reqs)]


def _llm_emulate(requests):
    out = []
    for s, q, imgs in requests:
        images = [llm.image_part(p) for p in (imgs or [])]
        data, err = llm.chat_json("critic", DECISION_EMULATION_SYSTEM,
                                  json.dumps({"STATE": s, "QUESTIONS": q}, ensure_ascii=False), ProbOut,
                                  images=images or None)
        if data is None:
            raise RuntimeError(err)
        out.append({name: _from_emulated(qq, data["answers"].get(name)) for name, qq in q.items()})
    return out


def _from_emulated(q, a):
    """Turn an emulated answer into d1's answer shape."""
    if q["type"] == "noul":
        if isinstance(a, dict):
            p = a.get("yes", a.get("noul", a.get("p", 0.5)))
        elif isinstance(a, (int, float)):
            p = a
        elif isinstance(a, str):
            try:
                p = float(a)
            except ValueError:
                p = {"yes": 1.0, "true": 1.0, "oui": 1.0, "no": 0.0, "false": 0.0, "non": 0.0}.get(a.lower(), 0.5)
        else:
            p = 0.5
        try:
            p = float(p)
        except (TypeError, ValueError):
            p = 0.5
        return {"type": "noul", "noul": max(0.0, min(1.0, p / 100 if p > 1 else p)), "emulated": True}
    names = list(q["criteria"]) if isinstance(q.get("criteria"), dict) else [str(i) for i in range(len(q.get("criteria", [])))]
    probs = {n: float((a or {}).get(n, 0)) if isinstance(a, dict) else (1.0 if a == n else 0.0) for n in names}
    tot = sum(probs.values()) or 1.0
    probs = {n: p / tot for n, p in probs.items()}
    best = max(probs, key=probs.get)
    if q["type"] == "choice":
        return {"type": "choice", "choice": best, "confidence": probs[best], "probabilities": probs, "emulated": True}
    return {"type": "score", "score": sum(int(n) * p for n, p in probs.items()), "confidence": probs[best],
            "probabilities": probs, "emulated": True}


_BACKENDS = {"http": _http, "openrouter": _openrouter, "local": _local_run, "llm": _llm_emulate}


def health():
    b = settings.decision_backend
    if b == "openrouter":
        try:
            r = httpx.get(settings.decision_base_url.rstrip("/") + "/key", timeout=8,
                          headers={"Authorization": f"Bearer {settings.decision_api_key}"})
            return {"backend": b, "ok": r.status_code == 200, "model": settings.decision_model}
        except Exception as e:
            return {"backend": b, "ok": False, "error": str(e)[:200], "fallback": settings.decision_fallback}
    if b == "http":
        try:
            with httpx.Client(timeout=5) as c:
                r = c.get(settings.decision_base_url.rstrip("/") + "/health")
                return {"backend": b, "ok": r.status_code == 200, **(r.json() if r.status_code == 200 else {})}
        except Exception as e:
            return {"backend": b, "ok": False, "error": str(e)[:200], "fallback": settings.decision_fallback}
    if b == "llm":
        return {"backend": b, "ok": llm.available("critic")}
    return {"backend": b, "ok": b in ("local", "off")}


def ask_batch(requests):
    """requests: [(state, {name: question}, [image paths] | None)]
    -> (list of {name: answer} or None, backend used: http | local | llm | off, errors of the backends tried)."""
    if not requests:
        return [], None, []
    order = [settings.decision_backend]
    if settings.decision_fallback not in order:
        order.append(settings.decision_fallback)
    errors = []
    for b in order:
        if b == "off" or b not in _BACKENDS:
            break
        if b == "llm" and not llm.available("critic"):
            errors.append("llm: no LLM configured")
            continue
        try:
            return _BACKENDS[b](requests), b, errors
        except Exception as e:
            errors.append(f"{b}: {type(e).__name__}: {str(e)[:150]}")
            log.warning("decision backend %s failed: %s", b, e)
    return None, "off", errors


def p_yes(answer):
    return None if not answer else answer.get("noul")
