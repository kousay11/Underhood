"""Model providers (U-06, PRD section C): a provider is (base_url, api_key, model,
capabilities), two roles — `llm` (intake extraction, reformulation, hypotheses, writer)
and `vlm` (vision cross-check). Any OpenAI-compatible server qualifies (vLLM, Ollama,
llama.cpp, llama-swap, a hosted API).

The allow-list is what the UI picker shows (GET /diag/models) and what per-run overrides
are validated against: the env-configured provider for the role + the models the local
model server currently serves. Unknown override -> ValueError with the allowed list,
never a silent fallback (a typo must not silently break a diagnosis).

Precedence for a new run: per-request override > persisted default (POST /diag/models/
default, backend-owned file) > env default.
"""
import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .config import settings

ROLES = ("llm", "vlm")


@dataclass(frozen=True)
class Provider:
    model: str
    base_url: str
    api_key: str
    capabilities: tuple[str, ...] = ()
    source: str = "env"    # env | local


def local_model_ids() -> list[str]:
    """Model ids the local model server currently serves (OpenAI /models shape).
    On any failure (server down, timeout, bad shape) -> []: the env provider stays
    selectable and a diagnosis never depends on discovery succeeding."""
    try:
        import httpx
        r = httpx.get(f"{settings.local_models_url}/models",
                      headers={"Authorization": f"Bearer {settings.local_models_api_key}"},
                      timeout=5)
        r.raise_for_status()
        return [m["id"] for m in r.json().get("data", []) if isinstance(m, dict) and "id" in m]
    except Exception:
        return []


def _vision_ids() -> set[str]:
    return {x.strip() for x in settings.vision_models.split(",") if x.strip()}


def allowlist() -> dict[str, list[Provider]]:
    """role -> configured allow-list (env provider first, then the local server's models)."""
    vision = _vision_ids()
    out: dict[str, list[Provider]] = {}
    for role in ROLES:
        entries: list[Provider] = []
        if role == "llm":
            entries.append(Provider(model=settings.llm_model, base_url=settings.llm_base_url,
                                    api_key=settings.llm_api_key,
                                    capabilities=("vision",) if settings.llm_model in vision else (),
                                    source="env"))
        else:
            entries.append(Provider(model=settings.vlm_model, base_url=settings.vlm_base_url,
                                    api_key=settings.llm_api_key,
                                    capabilities=("vision",), source="env"))
        for mid in local_model_ids():
            if any(e.model == mid for e in entries):
                continue
            if role == "vlm" and mid not in vision:
                continue    # text-only locals are not VLM candidates
            entries.append(Provider(model=mid, base_url=settings.local_models_url,
                                    api_key=settings.local_models_api_key,
                                    capabilities=("vision",) if mid in vision else (),
                                    source="local"))
        out[role] = entries
    return out


def validate_override(role: str, model: str, al: dict[str, list[Provider]] | None = None) -> Provider:
    """The override's model must be in the role's allow-list; unknown -> ValueError that
    names the model AND the allowed list (the service maps it to a 4xx)."""
    if role not in ROLES:
        raise ValueError(f"unknown role '{role}' — allowed roles: {', '.join(ROLES)}")
    al = al if al is not None else allowlist()
    for e in al[role]:
        if e.model == model:
            return e
    allowed = ", ".join(e.model for e in al[role]) or "(none configured)"
    raise ValueError(f"unknown {role} model '{model}' — allowed: {allowed}")


# ---------------------------------------------------------------- persisted default
def read_defaults() -> dict[str, str]:
    p = Path(settings.model_defaults_file)
    if not p.is_file():
        return {}
    try:
        d = json.loads(p.read_text())
        return {k: str(v) for k, v in d.items() if k in ROLES}
    except Exception:
        return {}    # a corrupt defaults file falls back to env, never a crash


def write_default(role: str, model: str) -> None:
    d = read_defaults()
    d[role] = model
    p = Path(settings.model_defaults_file)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(d, indent=2))


def resolve(role: str, override: Provider | None) -> Provider:
    """The effective provider for a new run: override > persisted default (if still in the
    allow-list) > env default."""
    if override is not None:
        return override
    entries = allowlist()[role]
    want = read_defaults().get(role)
    for e in entries:
        if e.model == want:
            return e
    return entries[0]


def run_provider(state: Mapping[str, Any], role: str) -> Provider | None:
    """The run's override for a role (validated at the service boundary before the run
    started) — None when the run has none, i.e. the env/persisted default applies. Every
    call of that role in the run uses this same provider: no mixed generations mid-run."""
    raw = state.get("model_overrides")
    ov = raw if isinstance(raw, dict) else {}
    model = ov.get(f"{role}_model")
    if not model:
        return None
    if role == "llm":
        return Provider(model=model,
                        base_url=ov.get("llm_base_url") or settings.llm_base_url,
                        api_key=ov.get("llm_api_key") or settings.llm_api_key, source="override")
    return Provider(model=model,
                    base_url=ov.get("vlm_base_url") or settings.vlm_base_url,
                    api_key=ov.get("vlm_api_key") or settings.llm_api_key, source="override")
