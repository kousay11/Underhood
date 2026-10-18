"""Pydantic models: the app's request, and the JSON each LLM step must return (lenient on purpose:
small local models get list/str/number shapes slightly wrong, the validators coerce them)."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

CONF_LEVELS = ("low", "medium", "high")
URGENCIES = ("stop", "soon", "monitor")


def as_list(v):
    if v is None or v == "":
        return []
    if isinstance(v, (list, tuple)):
        return list(v)
    return [v]


def as_str_list(v):
    return [str(x).strip() for x in as_list(v) if str(x).strip()]


def as_int(v):
    if v in (None, ""):
        return None
    try:
        return int(float(str(v).lower().replace(" ", "").replace(",", "").replace("km", "")))
    except ValueError:
        return None


def as_conf(v):
    s = str(v).strip().lower()
    if s in CONF_LEVELS:
        return s
    try:
        f = float(s)
        f = f / 100 if f > 1 else f
        return "high" if f >= 0.75 else "medium" if f >= 0.45 else "low"
    except ValueError:
        return {"élevée": "high", "elevee": "high", "haute": "high", "moyenne": "medium",
                "faible": "low", "basse": "low"}.get(s, "low")


def as_urgency(v):
    s = str(v).strip().lower()
    return {"stop_driving": "stop", "stop": "stop", "urgent": "stop", "soon": "soon", "monitor": "monitor",
            "info": "monitor", "low": "monitor"}.get(s, "soon")


class Lenient(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


# ------------------------------------------------------------------ app request
class VehicleIn(Lenient):
    make: str | None = None
    model: str | None = None
    year: int | None = None
    mileage: int | None = None
    fuel: str | None = None          # petrol | diesel | hybrid | electric | lpg

    @field_validator("year", "mileage", mode="before")
    @classmethod
    def coerce_int(cls, v):
        return as_int(v)


class DiagnoseRequest(Lenient):
    text: str = ""
    vehicle: VehicleIn = Field(default_factory=VehicleIn)
    dtc_codes: list[str] = Field(default_factory=list)
    audio_context: Literal["idle", "startup", "braking", "driving", "unknown"] = "unknown"
    lights_flashing: bool = False
    lights_selected: list[str] = Field(default_factory=list)   # light ids the driver ticked in the app (no photo needed)
    ui_language: Literal["fr", "en"] = "fr"
    allow_incomplete: bool = False

    @field_validator("ui_language", mode="before")
    @classmethod
    def coerce_language(cls, v):
        return v if v in ("fr", "en") else "fr"

    @field_validator("lights_selected", mode="before")
    @classmethod
    def coerce_selected(cls, v):
        return [s.lower() for s in as_str_list(v)]

    @field_validator("dtc_codes", mode="before")
    @classmethod
    def coerce_codes(cls, v):
        out = []
        for x in as_list(v):
            out += [c for c in str(x).replace(",", " ").replace(";", " ").split() if c]
        return [c.upper() for c in out]


# ------------------------------------------------------------------ LLM outputs
class IntakeExtraction(Lenient):
    make: str | None = None
    model: str | None = None
    year: int | None = None
    mileage: int | None = None
    language_of_user: str = "fr"
    lights_mentioned: list[str] = Field(default_factory=list)
    symptoms_summary: str = ""

    @field_validator("lights_mentioned", mode="before")
    @classmethod
    def coerce_lists(cls, v):
        return as_str_list(v)

    @field_validator("year", "mileage", mode="before")
    @classmethod
    def coerce_int(cls, v):
        return as_int(v)

    @field_validator("make", "model", "symptoms_summary", "language_of_user", mode="before")
    @classmethod
    def coerce_str(cls, v):
        return None if v is None else str(v)


class LightRef(Lenient):
    name: str
    colour: str | None = None
    flashing: bool = False

    @field_validator("flashing", mode="before")
    @classmethod
    def coerce_flash(cls, v):
        return v if isinstance(v, bool) else str(v).lower() in ("true", "1", "yes")


class RewriteOut(Lenient):
    queries: list[str] = Field(default_factory=list)
    doc_types: list[str] = Field(default_factory=list)
    dtc_codes: list[str] = Field(default_factory=list)
    lights: list[LightRef] = Field(default_factory=list)
    language_of_user: str = "fr"

    @field_validator("queries", "doc_types", "dtc_codes", mode="before")
    @classmethod
    def coerce_lists(cls, v):
        return as_str_list(v)

    @field_validator("lights", mode="before")
    @classmethod
    def coerce_lights(cls, v):
        return [{"name": x} if isinstance(x, str) else x for x in as_list(v)]

    @field_validator("doc_types")
    @classmethod
    def known_types(cls, v):
        return [t for t in v if t in ("warning_light", "breakdown", "maintenance")]


class Hypothesis(Lenient):
    cause: str
    system: str = ""
    confidence: str = "low"
    evidence: list[str] = Field(default_factory=list)
    reasoning: str = ""
    checks: list[str] = Field(default_factory=list)
    parts: list[str] = Field(default_factory=list)

    @field_validator("confidence", mode="before")
    @classmethod
    def coerce_conf(cls, v):
        return as_conf(v)

    @field_validator("evidence", "checks", "parts", mode="before")
    @classmethod
    def coerce_lists(cls, v):
        return as_str_list(v)


class LightExplanation(Lenient):
    light: str
    meaning: str = ""


class DiagnoseOut(Lenient):
    hypotheses: list[Hypothesis] = Field(default_factory=list)
    urgency: str = "soon"
    light_explanations: list[LightExplanation] = Field(default_factory=list)
    summary: str = ""

    @field_validator("urgency", mode="before")
    @classmethod
    def coerce_urgency(cls, v):
        return as_urgency(v)

    @field_validator("hypotheses", "light_explanations", mode="before")
    @classmethod
    def coerce_lists(cls, v):
        return as_list(v)


class ClientMessage(Lenient):
    headline: str = ""
    urgency_text: str = ""
    lights: list[LightExplanation] = Field(default_factory=list)
    likely_causes: list[str] = Field(default_factory=list)
    what_to_do: list[str] = Field(default_factory=list)
    uncertainty: str = ""

    @field_validator("likely_causes", "what_to_do", mode="before")
    @classmethod
    def coerce_lists(cls, v):
        return as_str_list(v)

    @field_validator("lights", mode="before")
    @classmethod
    def coerce_lights(cls, v):
        return [{"light": x} if isinstance(x, str) else x for x in as_list(v)]


class VlmLight(Lenient):
    cls_name: str = Field(default="", alias="class")
    name: str = ""
    colour: str | None = None
    confidence: float = 0.5

    @field_validator("confidence", mode="before")
    @classmethod
    def coerce_float(cls, v):
        try:
            f = float(v)
            return f / 100 if f > 1 else f
        except (TypeError, ValueError):
            return 0.5


class VlmOut(Lenient):
    lights: list[VlmLight] = Field(default_factory=list)

    @field_validator("lights", mode="before")
    @classmethod
    def coerce_lists(cls, v):
        return as_list(v)


class ProbOut(Lenient):
    """LLM emulation of a d1 answer: {"answers": {name: probability or option}}."""
    answers: dict[str, Any] = Field(default_factory=dict)
