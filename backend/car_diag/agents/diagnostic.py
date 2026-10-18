"""3. Diagnostic agent (RAG): reformulate -> retrieve over HTTP (retrieval service) -> ranked hypotheses.

Retrieval seam: the retrieval service's /search (citations) + /dtc (full OBDex records). The
structural DTC decoder in knowledge.dtc_family stays (pure function); the full OBDex record
from the service is the single DTC knowledge source in the report (ADR-0001)."""
from pydantic import BaseModel, Field

from ..knowledge import AUDIO_INFO, dtc_family
from ..llm import ask_json
from ..providers import run_provider
from ..retrieval import dtc as dtc_lookup, search as search_manuals
from ..state import DiagState, Hypothesis

SYSTEMS = ["engine", "ignition", "fuel", "lubrication", "cooling", "electrical", "brakes", "steering",
           "accessory_drive", "chassis", "tyres", "safety", "transmission", "exhaust", "general"]


class Reformulation(BaseModel):
    queries: list[str] = Field(description="3-4 short technical English search queries for repair manuals")
    systems: list[str] = Field(description=f"subset of {SYSTEMS}")


class HypothesisList(BaseModel):
    hypotheses: list[Hypothesis]


def observations(state: DiagState) -> str:
    """Single text block describing everything perceived; reused by critic and writer."""
    v = state.get("vehicle")
    lines = [f"Vehicle: {v.model_dump(exclude_none=True) if v else 'unknown'}"]
    for l in state.get("lights") or []:
        lines.append(f"Warning light: {l.name} [{l.colour}] (detector conf {l.confidence:.2f}, system {l.system})")
    a = state.get("audio")
    if a:
        ctx = state.get("audio_context") or "unspecified"
        lines.append(f"Engine sound ({ctx}): {a.label} = {AUDIO_INFO.get(a.label, (0, 0, a.label))[2]} "
                     f"(classifier conf {a.confidence:.2f}; alternatives {a.top3[1:]})")
    for c in state.get("dtc_codes") or []:
        f = dtc_family(c)
        lines.append(f"DTC {c}: family {f.get('family')} - {f.get('subsystem')}")
    if m := state.get("measurements"):
        lines.append("Measurements: " + ", ".join(f"{k} {v}" for k, v in m.items()))
    if symptoms := state.get("symptoms"):
        lines.append(f"Client says: {symptoms}")
    return "\n".join(lines)


REFORM_SYS = """You are a master mechanic preparing searches in workshop manuals.
Turn the observations into precise technical queries (component + symptom + condition,
include DTC codes and the make when known) and list the vehicle systems involved."""

HYP_SYS = """You are a master mechanic writing a PRE-diagnosis.
Use ONLY the numbered evidence passages to justify causes; cite them in source_ids (e.g. ["S1","S3"]).
If no passage supports a cause you may still list it but with source_ids [] and confidence <= 0.4.
Rank 1-4 hypotheses, most likely first. confidence is a probability 0-1 (they need not sum to 1).
Weigh perception confidences: a low-confidence classifier output is weak evidence.
For each: system, short rationale, dtc_families (e.g. "P03xx"), checks_first (cheap, quick checks first),
likely_parts, labour_hours (range string, e.g. "0.5-1 h")."""


def diagnostic_node(state: DiagState) -> dict:
    obs = observations(state)
    v = state.get("vehicle")

    # --- query reformulation
    p = run_provider(state, "llm")   # the run's LLM provider: every LLM call of the run uses it
    ref = ask_json(REFORM_SYS, obs, Reformulation, provider=p)
    a = state.get("audio")
    systems = sorted({s for s in ref.systems if s in SYSTEMS}
                     | {l.system for l in state.get("lights") or []}
                     | ({a.system} if a and a.is_abnormal else set()))

    # --- retrieve over HTTP: the retrieval service is the only retrieval seam (ADR-0001).
    # `systems` no longer drives a vector filter — the corpus has no such axis; only the
    # one clean mapping goes through doc_types (lit warning lights -> warning_light).
    doc_types = ["warning_light"] if state.get("lights") else None
    try:
        evidence = search_manuals(ref.queries, v.make if v else None, v.model if v else None,
                                  v.year if v else None, symptoms=state.get("symptoms"),
                                  doc_types=doc_types)
        err = []
    except Exception as e:
        evidence, err = [], [f"retrieval failed: {e}"]

    ev_txt = "\n\n".join(f"[{e.id}] ({e.source})\n{e.text}" for e in evidence) \
        or "(no evidence retrieved)"
    hyps = ask_json(HYP_SYS, f"OBSERVATIONS\n{obs}\n\nEVIDENCE\n{ev_txt}", HypothesisList, provider=p).hypotheses

    # --- full OBDex records for the mentioned DTC codes (single DTC knowledge source):
    # the small structural decoder stays, the service record replaces the bare family labels
    dtc_records = []
    for c in state.get("dtc_codes") or []:
        rec = dict(dtc_family(c))
        try:
            obd = dtc_lookup(c)
            if obd.get("found"):
                rec.update(obd)
        except Exception as e:
            err.append(f"OBDex lookup failed for {c}: {e}")
        dtc_records.append(rec)

    valid_ids = {e.id for e in evidence}
    for h in hyps:                                   # drop hallucinated citations
        h.source_ids = [i for i in h.source_ids if i in valid_ids]
    hyps.sort(key=lambda h: -h.confidence)

    return {"queries": ref.queries, "evidence": evidence, "hypotheses": hyps, "dtc_records": dtc_records,
            "errors": err,
            "trace": [f"diagnostic: {len(evidence)} cited passages, systems={systems}, "
                      f"top={hyps[0].cause if hyps else None}"]}
