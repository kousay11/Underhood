"""Settings, read once from the environment (and an optional backend/.env file)."""
import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PKG_DATA = Path(__file__).resolve().parent / "data"


def _load_dotenv(path: Path):
    """Minimal .env reader (KEY=VALUE lines); real environment variables win."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv(BACKEND_DIR / ".env.local")     # machine-specific overrides (not shipped), read first so they win
_load_dotenv(BACKEND_DIR / ".env")


def env(name, default=None):
    v = os.environ.get(name)
    return default if v is None or v == "" else v


def env_path(name, default):
    """Paths in settings are relative to the backend folder, whatever the working directory."""
    p = Path(env(name, default))
    return str(p if p.is_absolute() else (BACKEND_DIR / p).resolve())


def env_float(name, default):
    return float(env(name, default))


def env_bool(name, default):
    return str(env(name, default)).lower() in ("1", "true", "yes", "on")


@dataclass
class Settings:
    # chat LLM (OpenAI-compatible). Per-role overrides: <ROLE>_LLM_BASE_URL / _MODEL / _API_KEY,
    # roles = INTAKE, REWRITE, DIAGNOSE, WRITER, CRITIC (critic only used when the decision backend is "llm").
    llm_base_url: str = field(default_factory=lambda: env("LLM_BASE_URL", ""))
    llm_model: str = field(default_factory=lambda: env("LLM_MODEL", "qwen2.5:7b-instruct"))
    llm_api_key: str = field(default_factory=lambda: env("LLM_API_KEY", "not-needed"))
    llm_temperature: float = field(default_factory=lambda: env_float("LLM_TEMPERATURE", 0.1))
    llm_timeout: float = field(default_factory=lambda: env_float("LLM_TIMEOUT", 180))
    llm_json_mode: bool = field(default_factory=lambda: env_bool("LLM_JSON_MODE", True))
    llm_max_tokens: int = field(default_factory=lambda: int(env("LLM_MAX_TOKENS", 1200)))
    # thinking / reasoning models (MiniCPM5, Ling, Qwen3...): "off" | "low" | "medium" | "high" | "" (server default).
    # Translated per server: OpenRouter -> reasoning{}, Ollama -> think, vLLM / SGLang -> chat_template_kwargs.
    llm_reasoning: str = field(default_factory=lambda: env("LLM_REASONING", "off"))
    llm_extra_body: str = field(default_factory=lambda: env("LLM_EXTRA_BODY", ""))     # raw JSON, overrides the above

    # retrieval API on the friend's PC (handoff/scripts/embed_api.py)
    rag_base_url: str = field(default_factory=lambda: env("RAG_BASE_URL", "http://localhost:8010"))
    rag_collection: str = field(default_factory=lambda: env("RAG_COLLECTION", "manuals_structure"))
    rag_limit: int = field(default_factory=lambda: int(env("RAG_LIMIT", 6)))
    rag_timeout: float = field(default_factory=lambda: env_float("RAG_TIMEOUT", 120))
    rag_rerank: bool = field(default_factory=lambda: env_bool("RAG_RERANK", True))

    # vision
    vision_backend: str = field(default_factory=lambda: env("VISION_BACKEND", "yolo"))   # yolo | vlm | both
    yolo_weights: str = field(default_factory=lambda: env_path("YOLO_WEIGHTS", "../models/best.pt"))
    yolo_conf: float = field(default_factory=lambda: env_float("YOLO_CONF", 0.25))
    yolo_imgsz: int = field(default_factory=lambda: int(env("YOLO_IMGSZ", 960)))
    yolo_device: str = field(default_factory=lambda: env("YOLO_DEVICE", ""))            # "" = auto, "cpu", "0"
    # device policy for this process' models (garage_agent/device.py): auto = GPU only when enough VRAM is free
    backend_device: str = field(default_factory=lambda: env("BACKEND_DEVICE", "auto"))  # auto | cpu | cuda | cuda:1 | mps
    perception_min_free_mb: int = field(default_factory=lambda: int(env("PERCEPTION_MIN_FREE_MB", 1024)))
    vlm_base_url: str = field(default_factory=lambda: env("VLM_BASE_URL", ""))
    vlm_model: str = field(default_factory=lambda: env("VLM_MODEL", "qwen2.5vl:7b"))
    vlm_api_key: str = field(default_factory=lambda: env("VLM_API_KEY", "not-needed"))

    # audio (fine-tuned AST folder; missing folder = audio agent reports "unavailable")
    audio_model_dir: str = field(default_factory=lambda: env_path("AUDIO_MODEL_DIR", "../models/car-audio-v3-best"))
    audio_min_conf: float = field(default_factory=lambda: env_float("AUDIO_MIN_CONF", 0.5))
    audio_max_seconds: float = field(default_factory=lambda: env_float("AUDIO_MAX_SECONDS", 10.24))

    # decision model for the Critic (LiquidAI/d1-3B)
    # http (decision_server.py) | openrouter (hosted liquid/d1, System One API) | local | llm | off
    decision_backend: str = field(default_factory=lambda: env("DECISION_BACKEND", "http"))
    decision_fallback: str = field(default_factory=lambda: env("DECISION_FALLBACK", "llm"))  # llm | off
    decision_base_url: str = field(default_factory=lambda: env("DECISION_BASE_URL", "http://localhost:8020"))
    decision_model: str = field(default_factory=lambda: env("DECISION_MODEL", "LiquidAI/d1-3B"))
    decision_api_key: str = field(default_factory=lambda: env("DECISION_API_KEY", env("LLM_API_KEY", "")))
    decision_timeout: float = field(default_factory=lambda: env_float("DECISION_TIMEOUT", 60))
    # DECISION_BACKEND=local: d1-3B bf16 needs ~7 GB of VRAM, else it runs on CPU in float32 (~13 GB RAM, slower)
    decision_device: str = field(default_factory=lambda: env("DECISION_DEVICE", "auto"))
    decision_min_free_mb: int = field(default_factory=lambda: int(env("DECISION_MIN_FREE_MB", 8192)))
    support_min: float = field(default_factory=lambda: env_float("CRITIC_SUPPORT_MIN", 0.35))
    vision_confirm_min: float = field(default_factory=lambda: env_float("CRITIC_VISION_CONFIRM_MIN", 0.3))

    # output
    mechanic_language: str = field(default_factory=lambda: env("MECHANIC_LANGUAGE", "fr"))  # fr | en
    runs_dir: str = field(default_factory=lambda: env_path("RUNS_DIR", "runs"))
    api_key: str = field(default_factory=lambda: env("APP_API_KEY", ""))          # optional shared secret for the app
    max_upload_mb: float = field(default_factory=lambda: env_float("MAX_UPLOAD_MB", 25))

    def role(self, role: str):
        """LLM endpoint for one agent role, falling back to the shared LLM_* settings."""
        if role == "vlm":
            return {"base_url": self.vlm_base_url, "model": self.vlm_model, "api_key": self.vlm_api_key}
        p = role.upper() + "_LLM_"
        return {"base_url": env(p + "BASE_URL", self.llm_base_url), "model": env(p + "MODEL", self.llm_model),
                "api_key": env(p + "API_KEY", self.llm_api_key)}


settings = Settings()
