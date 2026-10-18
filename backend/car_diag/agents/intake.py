"""1. Intake / Router: validate inputs, extract the vehicle profile, ask for what's missing."""
import os
import re

from langgraph.types import interrupt

from ..knowledge import DTC_RE
from ..llm import ask_json
from ..providers import run_provider
from ..state import DiagState, Vehicle

AUDIO_EXT = {".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".opus"}
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}

SYSTEM = """You extract a car's profile from free text (any language).
Return make (lower-case brand), model, year (int) and mileage_km (int, convert miles x1.609).
Use null for anything not stated. Never guess."""


def _valid_file(path, exts):
    return bool(path) and os.path.isfile(path) and os.path.splitext(path)[1].lower() in exts


def intake_node(state: DiagState) -> dict:
    s = dict(state)
    errors = []

    # ---- input validation
    if s.get("image_path") and not _valid_file(s["image_path"], IMG_EXT):
        errors.append(f"image ignored (unreadable or wrong type): {s['image_path']}"); s["image_path"] = None
    if s.get("audio_path") and not _valid_file(s["audio_path"], AUDIO_EXT):
        errors.append(f"audio ignored (unreadable or wrong type): {s['audio_path']}"); s["audio_path"] = None
    # DTCs: from the field or written inside the symptoms
    dtcs = {c.upper() for c in s.get("dtc_codes") or [] if DTC_RE.fullmatch(c.strip().upper())}
    dtcs |= {"".join(m) .upper() for m in DTC_RE.findall(s.get("symptoms") or "")}

    # ---- vehicle extraction
    text = " ".join(t for t in (s.get("vehicle_text"), s.get("symptoms")) if t)
    vehicle = ask_json(SYSTEM, text, Vehicle, provider=run_provider(state, "llm")) if text.strip() else Vehicle()

    # ---- what is missing?
    has_signal = any([s.get("image_path"), s.get("audio_path"), s.get("symptoms"), dtcs])
    blocking = []
    if not has_signal:
        blocking.append("at least one of: dashboard photo, engine sound, symptom description, DTC code")
    if not vehicle.make:
        blocking.append("vehicle make and model")
    optional = [n for n, ok in [("vehicle year", vehicle.year), ("mileage", vehicle.mileage_km),
                                ("dashboard photo", s.get("image_path")), ("engine sound", s.get("audio_path")),
                                ("DTC code", dtcs)] if not ok]

    if blocking:
        # Human-in-the-loop: the graph pauses here; resume with Command(resume={...new fields...})
        answer = interrupt({"question": "To start the pre-diagnosis I still need: " + "; ".join(blocking),
                            "missing": blocking})
        if isinstance(answer, dict) and answer:
            merged = {**state, **answer}
            merged["vehicle_text"] = " ".join(filter(None, [state.get("vehicle_text"), answer.get("vehicle_text")]))
            return intake_node(merged)          # re-validate with the new info
        # empty answer -> continue with what we have (the critic will lower confidence)

    route = [b for b, ok in [("vision", s.get("image_path")), ("audio", s.get("audio_path"))] if ok]
    return {
        "image_path": s.get("image_path"), "audio_path": s.get("audio_path"),
        "symptoms": s.get("symptoms"), "dtc_codes": sorted(dtcs), "vehicle": vehicle,
        "missing": blocking + optional, "route": route, "language": s.get("language") or "en",
        "errors": errors, "trace": [f"intake: vehicle={vehicle.model_dump(exclude_none=True)} route={route}"],
    }


def route_branches(state: DiagState) -> list[str]:
    """Fan-out after intake. Both perception nodes always run (each is a no-op when its input is
    absent) so the join before the diagnostic agent is a simple, always-satisfied barrier."""
    return ["vision", "audio"]
