"""YOLO11s dashboard warning-light detector (best_R4.pt, 10 classes, trained at 960 px)."""
from __future__ import annotations

import threading
from pathlib import Path

from PIL import Image

from .. import knowledge
from ..config import settings
from ..device import mark_resident, pick_device, ultralytics_device
from .images import light_colour

_lock = threading.Lock()
_model = None


def available():
    return Path(settings.yolo_weights).exists()


def model():
    global _model
    with _lock:
        if _model is None:
            from ultralytics import YOLO
            _model = YOLO(settings.yolo_weights)
            # pin the device once, with the same VRAM-aware policy as the other models
            # (left alone, ultralytics takes the GPU whatever its free memory)
            dev = settings.yolo_device or ultralytics_device(pick_device(settings.backend_device, settings.perception_min_free_mb))
            _model.overrides["device"] = dev
            mark_resident("vision YOLO11s " + Path(settings.yolo_weights).name, dev if dev in ("cpu", "mps") else f"cuda:{dev}")
        return _model


def class_names():
    return dict(model().names)


def detect(photo_path, conf=None):
    """Lit lights on a (normalised) dashboard photo, one entry per class (best box kept):
    [{light_id, label, short, name_fr, name_en, confidence, box, colour, colour_source, colour_share}]."""
    m = model()
    kw = {"imgsz": settings.yolo_imgsz, "conf": conf or settings.yolo_conf, "verbose": False}
    kw["device"] = m.overrides.get("device") or "cpu"
    r = m.predict(str(photo_path), **kw)[0]
    names = r.names
    best = {}
    with Image.open(photo_path) as im:
        im = im.convert("RGB")
        for c, p, b in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist(), r.boxes.xyxy.tolist()):
            info = knowledge.vision_class(names[int(c)]) or knowledge.vision_class(int(c))
            if info is None:
                continue
            colour, share, lit = light_colour(im, b)
            det = {"light_id": info["light_id"], "label": info["label"], "short": info["short"],
                   "name_fr": info["name_fr"], "name_en": info["name_en"], "confidence": round(float(p), 3),
                   "box": [round(v, 1) for v in b], "colour": colour or knowledge.normalise_colour(info["usual_colour"]),
                   "colour_source": "photo" if colour else "usual", "colour_share": share, "lit_pixels": lit,
                   "instances": 1}
            prev = best.get(info["light_id"])
            if prev is None or det["confidence"] > prev["confidence"]:
                det["instances"] = (prev["instances"] + 1) if prev else 1
                best[info["light_id"]] = det
            else:
                prev["instances"] += 1
    return sorted(best.values(), key=lambda d: -d["confidence"])
