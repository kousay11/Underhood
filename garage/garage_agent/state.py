"""Shared context of the graph (the 'Shared Context' box of the architecture): vehicle profile,
perception outputs, retrieved evidence, decisions. Vision and Audio run in parallel and write
different keys; list / dict keys that several nodes append to have reducers."""
from __future__ import annotations

import operator
from typing import Annotated, Any, TypedDict


def merge_dicts(a: dict | None, b: dict | None) -> dict:
    return {**(a or {}), **(b or {})}


class GraphState(TypedDict, total=False):
    request_id: str
    workdir: str
    inputs: dict            # DiagnoseRequest dump + photo_path / audio_path
    vehicle: dict           # knowledge.vehicle_profile(...)
    language: str           # fr | en (the language the driver wrote in)
    plan: dict              # {run: [...], missing: [...], questions: [...], blocking: bool}
    vision: dict            # {status, backend, lights: [...], annotated_path, ...}
    audio: dict             # {status, top: [...], label, confident, ...}
    retrieval: dict         # {rewrite, search, dtc, light_rules, evidence}
    diagnosis: dict         # {hypotheses, urgency, light_explanations, summary}
    critic: dict            # {status, flags, edits, urgency, hypotheses, decisions}
    report: dict            # {client, work_order, pdf_path}
    llm_used: Annotated[dict, merge_dicts]
    progress: Annotated[list, operator.add]
    errors: Annotated[list, operator.add]
    timings: Annotated[dict, merge_dicts]


def step(name: str, **extra: Any) -> dict:
    """Progress entry appended by each node (the app shows the last one)."""
    return {"node": name, **extra}
