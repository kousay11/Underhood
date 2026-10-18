"""2a Vision agent and 2b Audio agent (run in parallel)."""
from ..config import settings
from ..providers import run_provider
from ..state import DiagState


def vision_node(state: DiagState) -> dict:
    image_path = state.get("image_path")
    if not image_path:
        return {"lights": [], "trace": ["vision: skipped (no photo)"]}
    try:
        from ..perception.vision import detect
        lights = detect(image_path, run_provider(state, "vlm"))   # the run's effective VLM provider
        desc = ", ".join(f"{l.code}({l.colour},{l.confidence:.2f})" for l in lights) or "no light detected"
        return {"lights": lights, "trace": [f"vision[{settings.vision_backend}]: {desc}"]}
    except Exception as e:                       # perception failure must not kill the run
        return {"lights": [], "errors": [f"vision failed: {e}"], "trace": ["vision: error"]}


def audio_node(state: DiagState) -> dict:
    audio_path = state.get("audio_path")
    if not audio_path:
        return {"audio": None, "trace": ["audio: skipped (no clip)"]}
    try:
        from ..perception.audio import classify
        res = classify(audio_path)
        return {"audio": res, "trace": [f"audio: {res.label} ({res.confidence:.2f}) top3={res.top3}"]}
    except Exception as e:
        return {"audio": None, "errors": [f"audio failed: {e}"], "trace": ["audio: error"]}
