"""2a · Vision Agent: lit warning lights on the dashboard photo and their colour (red = urgent).
VISION_BACKEND = yolo (default, best_R4.pt) | vlm (few-shot vision LLM) | both (union, agreement noted)."""
from __future__ import annotations

import time
from pathlib import Path

from ..config import settings
from ..perception import images, vlm, yolo
from ..state import step


def _merge(a, b):
    """Union of YOLO (a) and VLM (b) detections by light id."""
    out = {d["light_id"]: dict(d, sources=["yolo"]) for d in a}
    for d in b:
        if d["light_id"] in out:
            o = out[d["light_id"]]
            o["sources"].append("vlm")
            o["confidence"] = max(o["confidence"], d["confidence"])
            if o["colour_source"] == "usual" and d.get("colour"):
                o["colour"], o["colour_source"] = d["colour"], "vlm"
        else:
            out[d["light_id"]] = dict(d, sources=["vlm"])
    return sorted(out.values(), key=lambda d: -d["confidence"])


def vision_node(state):
    t0 = time.time()
    plan, inp = state["plan"], state["inputs"]
    if "vision" not in plan["run"]:
        return {"vision": {"status": "not_provided", "lights": []}, "progress": [step("vision", status="skipped")]}
    wd = Path(state["workdir"])
    errors, used_llm = [], False
    try:
        photo, size = images.normalise_photo(inp["photo_path"], wd / "photo.jpg")
    except Exception as e:
        return {"vision": {"status": "error", "lights": [], "error": str(e)[:200]},
                "errors": [f"vision: cannot read photo ({e})"], "progress": [step("vision", status="error")]}

    backend = settings.vision_backend.lower()
    lights, used = [], []
    if backend in ("yolo", "both"):
        if yolo.available():
            try:
                lights = yolo.detect(photo)
                used.append("yolo")
            except Exception as e:
                errors.append(f"vision: YOLO failed ({type(e).__name__}: {str(e)[:150]})")
        else:
            errors.append(f"vision: YOLO weights not found at {settings.yolo_weights}")
    if backend in ("vlm", "both") or (not used and vlm.available()):
        if vlm.available():
            v, err = vlm.detect(photo)
            if v is not None:
                lights = _merge(lights, v) if "yolo" in used else [dict(d, sources=["vlm"]) for d in v]
                used.append("vlm")
                used_llm = True
            else:
                errors.append(err)
    for d in lights:
        d.setdefault("sources", used[:1])
        # flashing cannot be seen on a still photo: the app has a "a light is flashing" switch
        d["flashing_reported"] = bool(inp.get("lights_flashing"))

    annotated = None
    if any(d.get("box") for d in lights):
        annotated = images.draw_boxes(photo, wd / "photo_annotated.jpg", lights)
    status = "error" if not used else ("ok" if lights else "no_lights")
    result = {"status": status, "backends": used, "lights": lights, "photo_path": photo,
              "annotated_path": annotated or photo, "image_size": size,
              "model": "YOLO11s best_R4 (10 classes, 960 px)" if "yolo" in used else settings.vlm_model}
    return {"vision": result, "errors": errors, "llm_used": {"vision": used_llm},
            "timings": {"vision": round(time.time() - t0, 2)},
            "progress": [step("vision", status=status, lights=[d["light_id"] for d in lights])]}
