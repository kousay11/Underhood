"""VLM alternative for the Vision Agent: few-shot prompt to an OpenAI-compatible vision model
(e.g. Qwen2.5-VL in Ollama / vLLM). Optional reference icons (VLM_FEWSHOT_DIR, one PNG per class
named like the class short name: Oil.png, ABS.png ...) are sent before the photo."""
from __future__ import annotations

import json
from pathlib import Path

from .. import knowledge, llm
from ..config import env
from ..prompts import VLM_SYSTEM
from ..schemas import VlmOut


def available():
    return llm.available("vlm")


def _fewshot():
    d = env("VLM_FEWSHOT_DIR")
    if not d or not Path(d).is_dir():
        return [], ""
    parts, names = [], []
    for label, info in knowledge.vision_classes().items():
        p = Path(d) / f'{info["short"]}.png'
        if p.exists():
            parts.append(llm.image_part(p, "image/png"))
            names.append(label)
    note = ("The first images are reference icons, in this order: " + json.dumps(names) +
            ". The LAST image is the dashboard photo to inspect.") if parts else ""
    return parts, note


def detect(photo_path):
    classes = "\n".join(f"- {k}" for k in knowledge.vision_classes())
    shots, note = _fewshot()
    images = shots + [llm.image_part(photo_path)]
    data, err = llm.chat_json("vlm", VLM_SYSTEM.format(classes=classes),
                              (note + "\n" if note else "") + "List the lit warning lights.", VlmOut, images=images)
    if data is None:
        return None, err
    out = {}
    for l in data["lights"]:
        info = knowledge.vision_class(l.get("cls_name") or l.get("name") or "")
        if info is None:
            continue
        colour = knowledge.normalise_colour(l.get("colour")) or knowledge.normalise_colour(info["usual_colour"])
        det = {"light_id": info["light_id"], "label": info["label"], "short": info["short"],
               "name_fr": info["name_fr"], "name_en": info["name_en"], "confidence": round(l["confidence"], 3),
               "box": None, "colour": colour, "colour_source": "vlm", "instances": 1}
        if info["light_id"] not in out or det["confidence"] > out[info["light_id"]]["confidence"]:
            out[info["light_id"]] = det
    return sorted(out.values(), key=lambda d: -d["confidence"]), None
