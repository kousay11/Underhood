"""All settings come from environment variables (or a .env file)."""
import os
from dataclasses import dataclass, field
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()


def _f(name, default):
    return float(os.getenv(name, default))


@dataclass(frozen=True)
class Settings:
    # --- Text LLM (any OpenAI-compatible server: vLLM, llama.cpp, Ollama, LM Studio, llama-swap...).
    # Defaults point at the local model server's actually-served model (U-06: no dead port,
    # no unserved model name).
    llm_base_url: str = os.getenv("LLM_BASE_URL", "http://localhost:8080/v1")
    llm_api_key: str = os.getenv("LLM_API_KEY", "not-needed")
    llm_model: str = os.getenv("LLM_MODEL", "qwen3.5-9b-thinking")
    llm_temperature: float = _f("LLM_TEMPERATURE", 0.1)

    # --- Optional VLM for the vision branch (VISION_BACKEND=vlm), also OpenAI-compatible.
    # Default: the local 9B, which IS vision-capable (its start script loads --mmproj).
    vision_backend: str = os.getenv("VISION_BACKEND", "yolo")          # yolo | vlm
    vlm_base_url: str = os.getenv("VLM_BASE_URL", os.getenv("LLM_BASE_URL", "http://localhost:8080/v1"))
    vlm_model: str = os.getenv("VLM_MODEL", "qwen3.5-9b-thinking")

    # --- Model-provider allow-list (U-06): the local model server whose /models feed the
    # picker's allow-list (llama-swap by default; the key defaults to the LLM key).
    local_models_url: str = os.getenv("LOCAL_MODELS_URL", "http://localhost:8080/v1")
    local_models_api_key: str = os.getenv("LOCAL_MODELS_API_KEY",
                                          os.getenv("LLM_API_KEY", "not-needed"))
    # Local model ids that carry a vision projection (the vlm role's candidates advertise it)
    vision_models: str = os.getenv("VISION_MODELS", "qwen3.5-9b-thinking,minicpm-v-4.7-1b")

    # --- Persisted model default (POST /diag/models/default, backend-owned file)
    model_defaults_file: str = os.getenv(
        "MODEL_DEFAULTS_FILE",
        str(Path(__file__).resolve().parents[1] / "model_defaults.json"))

    # --- Perception models (your trained weights)
    yolo_weights: str = os.getenv("YOLO_WEIGHTS", "models/best.pt")
    yolo_imgsz: int = int(os.getenv("YOLO_IMGSZ", 960))               # same as training
    yolo_conf: float = _f("YOLO_CONF", 0.25)
    audio_model_dir: str = os.getenv("AUDIO_MODEL_DIR", "models/car-audio-v3-best")

    # --- Perception device: CPU by default — the GPU is shared with the local LLM stack
    # (llama-swap/ninfer) and the backend must not squat its VRAM. BACKEND_DEVICE=auto opts
    # in (with the min-free-VRAM check); cuda/mps are explicit.
    backend_device: str = os.getenv("BACKEND_DEVICE", "cpu")          # cpu | auto | cuda | mps

    # --- Critic: LiquidAI d1-3B decision model (loaded in-process with transformers).
    # CPU by default: the GPU is shared with the local LLM stack (llama-swap/ninfer) and the
    # backend must not squat its VRAM; opt in with CRITIC_DEVICE=cuda when the GPU is yours.
    critic_model: str = os.getenv("CRITIC_MODEL", "LiquidAI/d1-3B")
    critic_device: str = os.getenv("CRITIC_DEVICE", "cpu")             # cpu | auto | cuda | mps

    # --- Backend GPU residency: min free VRAM (MiB) before auto picks cuda (the GPU can be
    # "available" yet VRAM-occupied by the local LLM server — same check as the retrieval
    # service's GA_MIN_FREE_MB). Sized for d1-3B bf16 (~6 GB weights + activations).
    min_free_mb: int = int(os.getenv("BACKEND_MIN_FREE_MB", "8192"))

    # --- Retrieval (handoff retrieval service; ADR-0001: the only retrieval seam)
    retrieval_url: str = os.getenv("RETRIEVAL_URL", "http://localhost:8010")
    retrieval_limit: int = int(os.getenv("RETRIEVAL_LIMIT", 6))

    # --- Safety thresholds
    low_conf: float = _f("LOW_CONF", 0.55)          # below -> "uncertain"
    support_min: float = _f("SUPPORT_MIN", 0.5)     # d1 P(supported) below -> claim flagged
    audio_min_conf: float = _f("AUDIO_MIN_CONF", 0.5)

    output_dir: str = os.getenv("OUTPUT_DIR", "outputs")


settings = Settings()
