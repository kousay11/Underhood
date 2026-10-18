"""Domain constants: class lists of your two models, default colours, DTC families."""
import re
from typing import Literal

# ---- Vision (order = YOLO class ids of round-4 training, names = OUR list)
YOLO_CLASSES = ['Anti Lock Braking System', 'Braking System Issue', 'Charging System Issue', 'Check Engine',
                'Electronic Stability Problem -ESP-', 'Engine Overheating Warning Light',
                'Low Engine Oil Warning Light', 'Low Tire Pressure Warning Light', 'Master warning light',
                'SRS-Airbag']
YOLO_SHORT = ["ABS", "Brake", "Charge", "CheckEng", "ESP", "Overheat", "Oil", "Tire", "Master", "Airbag"]

# colour the symbol has on most cars (used when the crop colour can't be measured)
# + system tag (shapes the search queries and the report — not a vector filter)
LIGHT_INFO: dict[str, tuple[Literal["red", "amber"], str]] = {
    "ABS":      ("amber", "brakes"),
    "Brake":    ("red",   "brakes"),
    "Charge":   ("red",   "electrical"),
    "CheckEng": ("amber", "engine"),
    "ESP":      ("amber", "chassis"),
    "Overheat": ("red",   "cooling"),
    "Oil":      ("red",   "lubrication"),
    "Tire":     ("amber", "tyres"),
    "Master":   ("red",   "general"),
    "Airbag":   ("red",   "safety"),
}

# ---- Audio (sorted(KEEP) = id order of the AST head; the model config also stores id2label)
AUDIO_INFO = {               # label -> (abnormal?, system, plain description)
    "bad_ignition":          (True,  "ignition",    "misfire / ignition fault"),
    "dead_battery":          (True,  "electrical",  "weak or dead battery at start"),
    "low_oil":               (True,  "lubrication", "low oil level (valve-train ticking)"),
    "normal_brakes":         (False, "brakes",      "normal braking noise"),
    "normal_engine_idle":    (False, "engine",      "normal idle"),
    "normal_engine_startup": (False, "engine",      "normal start-up"),
    "power_steering":        (True,  "steering",    "power-steering pump whine"),
    "serpentine_belt":       (True,  "accessory_drive", "serpentine belt squeal"),
    "worn_out_brakes":       (True,  "brakes",      "worn brake pads (grinding / squeal)"),
}

# ---- DTC families (SAE J2012 structure)
DTC_SYSTEM = {"P": "powertrain", "C": "chassis", "B": "body", "U": "network"}
P_SUBSYSTEM = {
    "0": "fuel & air metering / auxiliary emissions", "1": "fuel & air metering",
    "2": "fuel & air metering (injector circuit)", "3": "ignition system or misfire",
    "4": "auxiliary emission controls", "5": "vehicle speed, idle control & auxiliary inputs",
    "6": "computer & output circuits", "7": "transmission", "8": "transmission", "9": "transmission",
    "A": "hybrid propulsion", "B": "hybrid propulsion", "C": "hybrid propulsion",
}
DTC_RE = re.compile(r"\b([PCBU])([0-3])([0-9A-F])([0-9A-F]{2})\b", re.I)


def dtc_family(code: str) -> dict:
    m = DTC_RE.fullmatch(code.strip().upper())
    if not m:
        return {"code": code, "valid": False}
    letter, generic, sub, _ = m.groups()
    return {
        "code": code.upper(), "valid": True,
        "domain": DTC_SYSTEM[letter],
        "generic": generic in "02" if letter == "P" else generic == "0",
        "family": f"{letter}{generic}{sub}xx",
        "subsystem": P_SUBSYSTEM.get(sub, "manufacturer specific") if letter == "P" else DTC_SYSTEM[letter],
    }
