"""Shared graph state + the structured objects agents exchange."""
import operator
from typing import Annotated, Literal, Optional, TypedDict
from pydantic import BaseModel, Field

Urgency = Literal["stop", "soon", "monitor"]   # certainty is tracked separately in `uncertainty`


class Vehicle(BaseModel):
    make: Optional[str] = None
    model: Optional[str] = None
    year: Optional[int] = None
    mileage_km: Optional[int] = None


class WarningLight(BaseModel):
    code: str                      # short id, e.g. "Oil"
    name: str                      # full class name
    colour: Literal["red", "amber", "unknown"]
    confidence: float
    bbox: Optional[list[float]] = None
    system: str                    # engine / brakes / electrical / ...


class AudioResult(BaseModel):
    label: str
    confidence: float
    top3: list[tuple[str, float]]
    is_abnormal: bool
    system: str


class Evidence(BaseModel):
    id: str                        # "S1", "S2"... referenced by hypotheses
    text: str
    source: str                    # manual + section + page, e.g. "Peugeot 208 (2019-2020) · X > Y (p.17)"
    score: float = 0.0
    header: str = ""               # retrieval-service header (make model (years) · section path)
    doc_type: list[str] = []       # corpus doc types (warning_light / maintenance / breakdown)
    citation: dict = {}            # retrieval-service citation payload (page, file, source_url, ...)


class Hypothesis(BaseModel):
    cause: str
    system: str
    confidence: float = Field(ge=0, le=1)
    rationale: str
    source_ids: list[str] = []
    dtc_families: list[str] = []
    checks_first: list[str] = []
    likely_parts: list[str] = []
    labour_hours: Optional[str] = None
    supported: Optional[bool] = None          # set by critic
    support_score: Optional[float] = None     # set by critic


class DiagState(TypedDict, total=False):
    # ---- raw client inputs
    image_path: Optional[str]
    audio_path: Optional[str]
    audio_context: Optional[str]              # idle | start-up | braking
    symptoms: Optional[str]
    vehicle_text: Optional[str]
    dtc_codes: list[str]
    measurements: Optional[dict]              # e.g. {"engine_off_v": "12.1 V", "running_v": "13.8 V"}
    model_overrides: Optional[dict]           # the run's effective providers ({llm_*, vlm_*}: model/base_url/api_key), resolved once at the service boundary (U-06)
    language: str                             # language of the client message, e.g. "fr"

    # ---- 1. intake
    vehicle: Vehicle
    missing: list[str]
    route: list[str]

    # ---- 2. perception
    lights: list[WarningLight]
    audio: Optional[AudioResult]

    # ---- 3. diagnostic
    queries: list[str]
    evidence: list[Evidence]
    hypotheses: list[Hypothesis]
    dtc_records: list[dict]                 # full OBDex records (merged with the family decode)

    # ---- 4. critic
    urgency: Urgency
    safety_flags: list[str]
    uncertainty: str

    # ---- 5. writer
    report: dict
    report_id: str
    pdf_path: str

    # ---- logs (parallel branches append here, so they need a reducer)
    trace: Annotated[list[str], operator.add]
    errors: Annotated[list[str], operator.add]
