"""The LangGraph workflow:

    START -> intake --(missing required info)--> ask_user -> END
                    \\-> vision  \\
                     \\-> audio  --> diagnostic -> critic -> writer -> END     (vision || audio in parallel)
"""
from __future__ import annotations

import json
import uuid
from pathlib import Path

from langgraph.graph import END, START, StateGraph

from .agents.audio import audio_node
from .agents.critic import critic_node
from .agents.diagnostic import diagnostic_node
from .agents.intake import ask_user_node, intake_node, route_after_intake
from .agents.vision import vision_node
from .agents.writer import writer_node
from .config import settings
from .schemas import DiagnoseRequest
from .state import GraphState

NODES = ["intake", "vision", "audio", "diagnostic", "critic", "writer"]


def build_graph():
    g = StateGraph(GraphState)
    g.add_node("intake", intake_node)
    g.add_node("ask_user", ask_user_node)
    g.add_node("vision", vision_node)
    g.add_node("audio", audio_node)
    g.add_node("diagnostic", diagnostic_node)
    g.add_node("critic", critic_node)
    g.add_node("writer", writer_node)
    g.add_edge(START, "intake")
    g.add_conditional_edges("intake", route_after_intake, ["ask_user", "vision", "audio"])
    g.add_edge("ask_user", END)
    g.add_edge(["vision", "audio"], "diagnostic")       # waits for both branches
    g.add_edge("diagnostic", "critic")
    g.add_edge("critic", "writer")
    g.add_edge("writer", END)
    return g.compile()


_graph = None


def graph():
    global _graph
    if _graph is None:
        _graph = build_graph()
    return _graph


def new_state(request: dict, photo_path=None, audio_path=None, request_id=None, workdir=None):
    rid = request_id or uuid.uuid4().hex[:12]
    wd = Path(workdir or Path(settings.runs_dir) / rid)
    wd.mkdir(parents=True, exist_ok=True)
    req = DiagnoseRequest.model_validate(request).model_dump()
    return {"request_id": rid, "workdir": str(wd),
            "inputs": dict(req, photo_path=photo_path, audio_path=audio_path),
            "progress": [], "errors": [], "timings": {}, "llm_used": {}}


def summarise(state: dict) -> dict:
    """What the API returns: needs_info (questions) or done (client + work order + details)."""
    plan = state.get("plan", {})
    base = {"id": state["request_id"], "vehicle": state.get("vehicle"), "language": state.get("language"),
            "errors": [e for e in state.get("errors", []) if e], "timings": state.get("timings", {}),
            "llm_used": state.get("llm_used", {}), "notes": plan.get("notes", [])}
    if plan.get("blocking"):
        return dict(base, status="needs_info", questions=plan.get("questions", []), missing=plan.get("missing", []))
    rep, critic, ret = state.get("report", {}), state.get("critic", {}), state.get("retrieval", {})
    ev = ret.get("evidence", {})
    return dict(base, status="done", questions=plan.get("questions", []),
                client=rep.get("client"), work_order=rep.get("work_order"),
                has_pdf=bool(rep.get("pdf_path")),
                vision={k: v for k, v in state.get("vision", {}).items() if k not in ("photo_path", "annotated_path")}
                | {"has_annotated": bool(state.get("vision", {}).get("annotated_path"))},
                audio={k: v for k, v in state.get("audio", {}).items() if k != "file"},
                retrieval={"rewrite": ret.get("rewrite"), "filter_used": ret.get("filter_used"),
                           "rerank_applied": ret.get("rerank_applied"), "search_error": ret.get("search_error"),
                           "evidence": {"S": [{k: s.get(k) for k in ("ref", "header", "citation", "filter_level",
                                                                      "rerank_score")} | {"excerpt": s["text"][:400]}
                                              for s in ev.get("S", [])],
                                        "D": [{k: d.get(k) for k in ("ref", "code", "title", "found", "family")}
                                              for d in ev.get("D", [])]}},
                critic={k: critic.get(k) for k in ("status", "overall_confidence", "urgency", "flags", "edits", "decisions")})


def run(request: dict, photo_path=None, audio_path=None, request_id=None, on_step=None):
    """Run the whole graph synchronously. `on_step(node_name, state_so_far)` is called after each node."""
    state = new_state(request, photo_path, audio_path, request_id)
    final = dict(state)
    for update in graph().stream(state, stream_mode="updates"):
        for node, delta in update.items():
            if not delta:
                continue
            for k, v in delta.items():
                if k in ("progress", "errors"):
                    final[k] = final.get(k, []) + v
                elif k in ("timings", "llm_used"):
                    final[k] = {**final.get(k, {}), **v}
                else:
                    final[k] = v
            if on_step:
                on_step(node, final)
    out = summarise(final)
    Path(final["workdir"], "result.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=str),
                                                     encoding="utf-8")
    return out, final
