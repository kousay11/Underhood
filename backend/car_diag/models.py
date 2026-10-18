"""Model manager: the single owner of the in-process model lifecycle (PRD section D).

Device/dtype selection, lazy load on first use, explicit unload, and the residency
policy in one place: **the VLM and the critic are never resident at the same time** —
loading one evicts the other (model released + CUDA cache cleared). Small perception
models (audio, yolo) load through the same seam but are never evicted.

Agents never manage torch state themselves: each `manager.get(name)` returns a ready
handle. v1 adapters:
  vlm    -> `external` adapter only: HTTP to the configured OpenAI-compatible provider.
           The local VLM is a separately served process (its own VRAM), so the handle
           carries no in-process weights. An `in-process` adapter (loading VLM weights
           inside the backend via transformers) is a documented future slot — the
           eviction policy above is already in place for it.
  critic -> in-process LiquidAI d1 (its packed decision API is not OpenAI-compatible)
           with the lexical fallback for machines without it. d1 is the only heavy
           model resident in the backend process in v1.
  audio  -> the fine-tuned AST classifier (small, no eviction).
  yolo   -> the warning-light detector (small, no eviction).

Process boundary = residency boundary: the retrieval service keeps its embedder +
reranker in its own process; nothing in the diagnostic package may import them
(locked by tests/test_no_inprocess_retrieval.py).
"""
import json
import re
import threading
from dataclasses import dataclass
from typing import Any, Protocol

from pydantic import SecretStr

from .config import settings


@dataclass(frozen=True)
class ModelHandle:
    """A ready model plus its residency bookkeeping (heavy = occupies in-process VRAM)."""
    obj: Any
    heavy: bool = False
    device: str | None = None


class Adapter(Protocol):
    """Loads and releases one model behind a manager handle. Structural protocol: the
    real adapters subclass it (for the default no-op unload), test fakes just duck-type it."""
    name: str

    def load(self) -> ModelHandle: ...

    def unload(self, handle: ModelHandle) -> None:
        pass


def _mps_or_cpu() -> str:
    try:
        import torch
        mps = getattr(torch.backends, "mps", None)
        if mps is not None and mps.is_available():
            return "mps"
    except Exception:
        pass
    return "cpu"


def pick_backend_device(requested: str | None = None, min_free_mb: int = 0) -> str:
    """The backend process' device policy: an explicit request wins; auto picks cuda only
    when the GPU is available AND at least min_free_mb of VRAM is free (the GPU can be
    'available' yet VRAM-occupied by a local LLM server — the retrieval service makes the
    same check, GA_MIN_FREE_MB), else mps, else cpu. (Distinct from the retrieval
    service's pick_device: different process, different model family.)"""
    if requested and requested != "auto":
        return requested
    try:
        import torch
        if torch.cuda.is_available():
            if min_free_mb > 0:
                free_mb, _total_mb = torch.cuda.mem_get_info()
                if free_mb / 1_000_000 < min_free_mb:
                    return _mps_or_cpu()
            return "cuda"
        return _mps_or_cpu()
    except Exception:
        return "cpu"


def clear_cuda() -> None:
    """Free cached CUDA memory after an eviction (no-op without torch/CUDA)."""
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass


class ModelManager:
    """Owns the lifecycle of the in-process models: lazy load, explicit unload, one policy.

    Residency policy (the user's rule): the VLM and the critic are never resident at
    the same time — loading one evicts the other. With v1's external VLM the policy is
    trivially satisfied; it is enforced uniformly so a future in-process VLM adapter
    lands with it already in place.
    """

    EXCLUSIVE = frozenset({"vlm", "critic"})

    def __init__(self, adapters: dict[str, Adapter]):
        self._adapters = dict(adapters)
        self._loaded: dict[str, ModelHandle] = {}
        self._lock = threading.RLock()

    def get(self, name: str) -> Any:
        """Return a ready handle, loading on first use (double-checked under the lock)."""
        h = self._loaded.get(name)
        if h is not None:
            return h.obj
        with self._lock:
            h = self._loaded.get(name)
            if h is None:
                if name in self.EXCLUSIVE:
                    for other in list(self._loaded):
                        if other in self.EXCLUSIVE:
                            self._evict(other)
                h = self._adapters[name].load()
                self._loaded[name] = h
        return h.obj

    def unload(self, name: str) -> None:
        with self._lock:
            self._evict(name)

    def _evict(self, name: str) -> None:
        h = self._loaded.pop(name, None)
        if h is not None:
            self._adapters[name].unload(h)
            clear_cuda()

    def resident(self) -> list[str]:
        """The heavy in-process models currently loaded."""
        with self._lock:
            return sorted(n for n, h in self._loaded.items() if h.heavy)

    def health(self) -> dict:
        """Liveness + residency payload (the body of /diag/health in U-05)."""
        with self._lock:
            return {
                "ok": True,
                "resident": self.resident(),
                "models": {n: {"heavy": h.heavy, "device": h.device}
                           for n, h in sorted(self._loaded.items())},
            }

    def vlm_handle(self, overrides: dict | None = None) -> Any:
        """External VLM handle: the shared one, or a per-request one built from overrides
        (hosted HTTP client — no in-process weights, so no eviction interaction, and it is
        not tracked as resident)."""
        if not overrides:
            return self.get("vlm")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(base_url=overrides.get("vlm_base_url") or settings.vlm_base_url,
                          api_key=SecretStr(overrides.get("vlm_api_key") or settings.llm_api_key),
                          model=overrides.get("vlm_model") or settings.vlm_model, temperature=0)


# ------------------------------------------------------------------ v1 adapters

class ExternalVLMAdapter(Adapter):
    """v1 VLM handle: the VLM is served externally (OpenAI-compatible endpoint), so the
    handle is an HTTP client — no in-process weights. The in-process adapter is the
    documented future slot; the manager's eviction policy is already in place for it."""
    name = "vlm"

    def load(self) -> ModelHandle:
        from langchain_openai import ChatOpenAI
        return ModelHandle(ChatOpenAI(base_url=settings.vlm_base_url, api_key=SecretStr(settings.llm_api_key),
                                      model=settings.vlm_model, temperature=0),
                           heavy=False, device=None)


class D1Judge:
    """LiquidAI d1-3B decision model — the critic's in-process adapter."""
    kind = "d1"

    def __init__(self, name: str, device: str):
        import torch
        from transformers import AutoModel
        dtype = torch.float32 if device == "cpu" else torch.bfloat16
        self.device = device
        self.model = AutoModel.from_pretrained(name, trust_remote_code=True, dtype=dtype).to(device).eval()

    def batch(self, requests):
        """requests: [(state, {name: question})] -> list of answer dicts."""
        return [r["answers"] for r in self.model.system_one_batch(requests)]


def _lexical_support(claim: str, passages: list[str]) -> float:
    """Fallback: share of the claim's content words found in the cited passages."""
    words = {w for w in re.findall(r"[a-zA-Z]{4,}", claim.lower())}
    if not words or not passages:
        return 0.0
    ev = " ".join(passages).lower()
    return sum(w in ev for w in words) / len(words)


class LexicalJudge:
    """The critic's fallback when d1 is unavailable: the same .batch() contract, no weights.
    Request contexts arrive as JSON strings (the d1 system_one_batch format), so the task
    is discriminated by the question map, not the context type."""
    kind = "lexical"

    def batch(self, requests):
        answers = []
        for st, q in requests:
            if "supported" in q:
                if isinstance(st, str):
                    try:
                        parsed = json.loads(st)
                        st = parsed if isinstance(parsed, dict) else {}
                    except (ValueError, TypeError):
                        st = {}            # unparsable context -> no support (claim gets flagged + capped: stricter, never weaker)
                sup = _lexical_support(st.get("claimed_cause", "") + " " + st.get("rationale", ""),
                                       st.get("evidence") or [])
                answers.append({"supported": {"noul": sup}})
            else:
                answers.append({"urgency": {"choice": "soon", "probabilities": {}}})
        return answers


class CriticAdapter(Adapter):
    name = "critic"

    def load(self) -> ModelHandle:
        try:
            judge = D1Judge(settings.critic_model, pick_backend_device(settings.critic_device,
                                                                       settings.min_free_mb))
            return ModelHandle(judge, heavy=True, device=judge.device)
        except Exception as e:                      # keeps the pipeline usable on machines without it
            print(f"[critic] d1 unavailable ({e}); using lexical fallback")
            return ModelHandle(LexicalJudge(), heavy=False, device=None)


class AudioAdapter(Adapter):
    name = "audio"

    def load(self) -> ModelHandle:
        from transformers import AutoFeatureExtractor, AutoModelForAudioClassification
        fe = AutoFeatureExtractor.from_pretrained(settings.audio_model_dir)
        model = AutoModelForAudioClassification.from_pretrained(settings.audio_model_dir).eval()
        dev = pick_backend_device(settings.backend_device, settings.min_free_mb)
        return ModelHandle((fe, model.to(dev), dev), heavy=False, device=dev)


class YoloAdapter(Adapter):
    name = "yolo"

    def load(self) -> ModelHandle:
        from ultralytics import YOLO
        dev = pick_backend_device(settings.backend_device, settings.min_free_mb)
        m = YOLO(settings.yolo_weights)
        m.to(dev)   # ultralytics grabs the GPU on its own otherwise — pin the policy
        return ModelHandle(m, heavy=False, device=dev)


def build_manager(adapters: dict[str, Adapter] | None = None) -> ModelManager:
    adapters = adapters or {a.name: a for a in (ExternalVLMAdapter(), CriticAdapter(),
                                                AudioAdapter(), YoloAdapter())}
    return ModelManager(adapters)


# Module singleton: the agents get their handles from here. Construction loads nothing —
# every model loads lazily on the first manager.get().
manager = build_manager()
