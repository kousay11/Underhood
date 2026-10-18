"""Warning-light detection: your YOLO11 round-4 weights (default) or a VLM few-shot prompt.

The models come from the model manager's handles (yolo / vlm) — no model construction
here (U-04)."""
import base64
import json
from typing import Literal

import numpy as np
from PIL import Image

from ..config import settings
from ..knowledge import LIGHT_INFO, YOLO_CLASSES, YOLO_SHORT
from ..models import manager
from ..state import WarningLight


def measure_colour(img: Image.Image, box) -> Literal["red", "amber", "unknown"]:
    """Dominant lit colour inside the box: red vs amber, from bright saturated pixels (HSV)."""
    x1, y1, x2, y2 = map(int, box)
    crop = np.asarray(img.crop((x1, y1, x2, y2)).convert("HSV")).reshape(-1, 3).astype(int)
    if len(crop) == 0:
        return "unknown"
    h, s, v = crop[:, 0] * 360 / 255, crop[:, 1], crop[:, 2]
    lit = (s > 90) & (v > 120)                      # glowing symbol pixels only
    if lit.sum() < 15:
        return "unknown"
    h = h[lit]
    red = ((h < 15) | (h > 340)).sum()
    amber = ((h >= 15) & (h < 55)).sum()
    if max(red, amber) < 0.3 * lit.sum():           # mostly green / blue / white -> not decisive
        return "unknown"
    return "red" if red >= amber else "amber"


def detect_yolo(image_path: str) -> list[WarningLight]:
    img = Image.open(image_path).convert("RGB")
    r = manager.get("yolo").predict(image_path, imgsz=settings.yolo_imgsz, conf=settings.yolo_conf, verbose=False)[0]
    best: dict[str, WarningLight] = {}
    for cls, conf, box in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist(), r.boxes.xyxy.tolist()):
        short = YOLO_SHORT[int(cls)]
        default_colour, system = LIGHT_INFO[short]
        measured = measure_colour(img, box)
        light = WarningLight(code=short, name=YOLO_CLASSES[int(cls)],
                             colour=measured if measured != "unknown" else default_colour,
                             confidence=round(conf, 3), bbox=[round(b, 1) for b in box], system=system)
        if short not in best or conf > best[short].confidence:     # one entry per symbol
            best[short] = light
    return sorted(best.values(), key=lambda l: -l.confidence)


VLM_PROMPT = """You inspect car dashboard photos. List ONLY warning lights that are lit.
Allowed codes: {codes}.
Examples:
- Red oil-can symbol lit -> {{"code":"Oil","colour":"red","confidence":0.9}}
- Yellow engine outline lit -> {{"code":"CheckEng","colour":"amber","confidence":0.85}}
- Car with wavy lines in yellow -> {{"code":"ESP","colour":"amber","confidence":0.8}}
Ignore turn signals, headlights, seat belt, door open, fuel level.
Return JSON: {{"lights":[{{"code":...,"colour":"red|amber","confidence":0..1}}]}}"""


def detect_vlm(image_path: str, provider=None) -> list[WarningLight]:
    from langchain_core.messages import HumanMessage
    from ..llm import _extract_json

    vlm = manager.vlm_handle(provider)   # external adapter: HTTP; provider = the run's effective VLM provider
    b64 = base64.b64encode(open(image_path, "rb").read()).decode()
    msg = HumanMessage(content=[
        {"type": "text", "text": VLM_PROMPT.format(codes=", ".join(YOLO_SHORT))},
        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
    ])
    data = json.loads(_extract_json(vlm.invoke([msg]).content))
    out = []
    for d in data.get("lights", []):
        if d.get("code") not in LIGHT_INFO:
            continue
        default_colour, system = LIGHT_INFO[d["code"]]
        out.append(WarningLight(code=d["code"], name=YOLO_CLASSES[YOLO_SHORT.index(d["code"])],
                                colour=d.get("colour") if d.get("colour") in ("red", "amber") else default_colour,
                                confidence=float(d.get("confidence", 0.5)), system=system))
    return out


def detect(image_path: str, provider=None) -> list[WarningLight]:
    """Dispatch to the configured backend (vision_backend). `provider` is the run's effective
    VLM provider (validated override > persisted default > env, resolved at the service
    boundary); it does not affect the YOLO path."""
    return detect_vlm(image_path, provider) if settings.vision_backend == "vlm" else detect_yolo(image_path)
