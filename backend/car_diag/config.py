"""All settings come from environment variables (or a .env file)."""
import os
from dataclasses import dataclass, field
from dotenv import load_dotenv

load_dotenv()


def _f(name, default):
    return float(os.getenv(name, default))


@dataclass(frozen=True)
class Settings:
    # --- Text LLM (any OpenAI-compatible server: vLLM, llama.cpp, Ollama, LM Studio...)
    llm_base_url: str = os.getenv("LLM_BASE_URL", "http://localhost:8000/v1")
    llm_api_key: str = os.getenv("LLM_API_KEY", "not-needed")
    llm_model: str = os.getenv("LLM_MODEL", "Qwen/Qwen2.5-7B-Instruct")
    llm_temperature: float = _f("LLM_TEMPERATURE", 0.1)

    # --- Optional VLM for the vision branch (VISION_BACKEND=vlm), also OpenAI-compatible
    vision_backend: str = os.getenv("VISION_BACKEND", "yolo")          # yolo | vlm
    vlm_base_url: str = os.getenv("VLM_BASE_URL", os.getenv("LLM_BASE_URL", "http://localhost:8000/v1"))
    vlm_model: str = os.getenv("VLM_MODEL", "Qwen/Qwen2.5-VL-7B-Instruct")

    # --- Perception models (your trained weights)
    yolo_weights: str = os.getenv("YOLO_WEIGHTS", "models/best.pt")
    yolo_imgsz: int = int(os.getenv("YOLO_IMGSZ", 960))               # same as training
    yolo_conf: float = _f("YOLO_CONF", 0.25)
    audio_model_dir: str = os.getenv("AUDIO_MODEL_DIR", "models/car-audio-v3-best")

    # --- Critic: LiquidAI d1-3B decision model (loaded in-process with transformers)
    critic_model: str = os.getenv("CRITIC_MODEL", "LiquidAI/d1-3B")
    critic_device: str = os.getenv("CRITIC_DEVICE", "auto")             # auto | cuda | mps | cpu

    # --- RAG
    qdrant_url: str = os.getenv("QDRANT_URL", "http://localhost:6333")
    qdrant_collection: str = os.getenv("QDRANT_COLLECTION", "car_manuals")
    embed_model: str = os.getenv("EMBED_MODEL", "BAAI/bge-m3")
    rerank_model: str = os.getenv("RERANK_MODEL", "BAAI/bge-reranker-v2-m3")
    retrieve_k: int = int(os.getenv("RETRIEVE_K", 30))
    rerank_k: int = int(os.getenv("RERANK_K", 6))

    # --- Safety thresholds
    low_conf: float = _f("LOW_CONF", 0.55)          # below -> "uncertain"
    support_min: float = _f("SUPPORT_MIN", 0.5)     # d1 P(supported) below -> claim flagged
    audio_min_conf: float = _f("AUDIO_MIN_CONF", 0.5)

    output_dir: str = os.getenv("OUTPUT_DIR", "outputs")


settings = Settings()
