"""U-05 AC3: the stream contract, tested with a scripted graph (nodes replaced by fakes that
emit fixed state updates): SSE event order, the interrupt/resume round-trip, and the final
report event shape. This is the contract the UI (U-07) is built against — no weights, no
network, no LLM in this file."""
import json
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

import server as service
from car_diag import providers
from car_diag.graph import default_checkpointer
from car_diag.state import (
    AudioResult,
    DiagState,
    Evidence,
    Hypothesis,
    Vehicle,
    WarningLight,
)


def sse_events(resp) -> list[tuple[str, dict]]:
    """SSE body -> [(event, data-dict)]."""
    events, event, data = [], None, []
    for line in resp.text.splitlines():
        if line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            data.append(line[6:])
        elif line == "" and event:
            events.append((event, json.loads("\n".join(data))))
            event, data = None, []
    return events


class Counters:
    def __init__(self):
        self.vision = 0
        self.audio = 0


def build_scripted_graph(counters: Counters, out_dir: Path, interrupt_on_empty: bool = True,
                         fail_at: str | None = None):
    """A small graph with the real node names and the real fan-out/join shape, scripted nodes."""
    def intake_node(state: DiagState) -> dict:
        if interrupt_on_empty and not state.get("symptoms") and not state.get("vehicle_text"):
            answer = interrupt({"question": "To start I still need: a symptom description",
                                "missing": ["symptoms"]})
            if isinstance(answer, dict) and answer:
                merged: DiagState = {**state}
                for k in ("symptoms", "vehicle_text", "dtc_codes"):
                    if k in answer:
                        merged[k] = answer[k]
                state = merged
        return {"route": [], "missing": [], "trace": ["intake: scripted"]}

    def vision_node(state: DiagState) -> dict:
        counters.vision += 1
        return {"lights": [], "trace": ["vision: scripted"]}

    def audio_node(state: DiagState) -> dict:
        counters.audio += 1
        return {"audio": None, "trace": ["audio: scripted"]}

    def diagnostic_node(state: DiagState) -> dict:
        if fail_at == "diagnostic":
            raise RuntimeError("scripted failure")
        return {"hypotheses": [Hypothesis(cause="low oil", system="engine", confidence=0.7,
                                          rationale="r")],
                "evidence": [], "trace": ["diagnostic: scripted"]}

    def critic_node(state: DiagState) -> dict:
        return {"urgency": "soon", "safety_flags": [], "uncertainty": "medium",
                "trace": ["critic: scripted"]}

    def writer_node(state: DiagState) -> dict:
        rid = "a" * 16
        pdf = out_dir / f"{rid}.pdf"
        pdf.write_bytes(b"%PDF-1.4 scripted")
        report = {"generated_at": "scripted", "vehicle": {}, "urgency": "soon",
                  "client": {"lights_explained": [], "urgency_sentence": "check soon",
                             "likely_causes": ["low oil"], "what_to_do_now": ["check the oil"],
                             "urgency": "SOON - see a garage within days"},
                  "mechanic": {"hypotheses": []},
                  "uncertainty": "medium", "disclaimer": "Pre-diagnosis."}
        return {"report": report, "report_id": rid, "pdf_path": str(pdf)}

    g = StateGraph(DiagState)
    for name, fn in [("intake", intake_node), ("vision", vision_node), ("audio", audio_node),
                     ("diagnostic", diagnostic_node), ("critic", critic_node), ("writer", writer_node)]:
        g.add_node(name, fn)
    g.add_edge(START, "intake")
    g.add_conditional_edges("intake", lambda s: ["vision", "audio"], ["vision", "audio"])
    g.add_edge(["vision", "audio"], "diagnostic")
    g.add_edge("diagnostic", "critic")
    g.add_edge("critic", "writer")
    g.add_edge("writer", END)
    return g.compile(checkpointer=default_checkpointer())


def make_client(tmp_path, monkeypatch, counters: Counters, interrupt_on_empty=True,
                fail_at: str | None = None):
    monkeypatch.setattr(service, "settings", SimpleNamespace(output_dir=str(tmp_path)))
    # deterministic provider seam: no live llama-swap discovery, no real .env, tmp defaults file
    monkeypatch.setattr(providers, "local_model_ids", lambda: ["qwen3.5-9b-thinking"])
    monkeypatch.setattr(providers, "settings", SimpleNamespace(
        llm_base_url="http://localhost:8080/v1", llm_api_key="k-llm", llm_model="qwen3.5-9b-thinking",
        llm_temperature=0.1, vlm_base_url="http://localhost:8080/v1", vlm_model="qwen3.5-9b-thinking",
        local_models_url="http://localhost:8080/v1", local_models_api_key="k-local",
        vision_models="qwen3.5-9b-thinking",
        model_defaults_file=str(tmp_path / "defaults.json")))
    g = build_scripted_graph(counters, Path(tmp_path), interrupt_on_empty, fail_at)
    return TestClient(service.build_app(g)), counters


# ------------------------------------------------------------------ /diag/run
def test_run_streams_ordered_node_events_then_report(tmp_path, monkeypatch):
    client, counters = make_client(tmp_path, monkeypatch, Counters())
    r = client.post("/diag/run", data={"text": "niveau d'huile bas", "vehicle_text": "peugeot 208"})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    ev = sse_events(r)
    nodes = [d["node"] for e, d in ev if e == "node"]
    # vision and audio run in parallel (fan-out) — their relative order is a race
    assert nodes[0] == "intake" and sorted(nodes[1:3]) == ["audio", "vision"]
    assert nodes[3:] == ["diagnostic", "critic", "writer"]
    assert counters.vision == 1 and counters.audio == 1
    last = ev[-1]
    assert last[0] == "report"
    rep = last[1]
    assert rep["report_id"] == "a" * 16
    assert rep["urgency"] == "soon" and rep["safety_flags"] == [] and rep["uncertainty"] == "medium"
    assert rep["client"]["likely_causes"] == ["low oil"]
    assert rep["mechanic"]["hypotheses"] == [] and rep["disclaimer"] == "Pre-diagnosis."


def test_node_events_carry_the_node_state_updates(tmp_path, monkeypatch):
    client, _ = make_client(tmp_path, monkeypatch, Counters())
    ev = sse_events(client.post("/diag/run", data={"text": "bruit au freinage"}))
    by_node = {d["node"]: d["state"] for e, d in ev if e == "node"}
    assert by_node["diagnostic"]["hypotheses"][0]["cause"] == "low oil"
    assert by_node["critic"]["urgency"] == "soon"
    assert by_node["intake"]["trace"] == ["intake: scripted"]


# ------------------------------------------------------------------ /diag/health
class FakeManager:
    def health(self):
        return {"ok": True, "resident": ["critic (cpu)"],
                "models": {"critic": {"heavy": True, "device": "cpu"}}}


def test_health_reports_liveness_and_resident_models():
    client = TestClient(service.build_app(None, model_manager=FakeManager()))
    r = client.get("/diag/health")
    assert r.status_code == 200
    assert r.json() == {"ok": True, "resident": ["critic (cpu)"],
                        "models": {"critic": {"heavy": True, "device": "cpu"}}}


# ------------------------------------------------------------------ error path
def test_failing_node_emits_error_event_not_report(tmp_path, monkeypatch):
    """The `error` SSE event is the contract for a mid-run failure: one error event with the
    run id, no report event, the stream ends cleanly (no crash, no hang)."""
    client, counters = make_client(tmp_path, monkeypatch, Counters(), fail_at="diagnostic")
    r = client.post("/diag/run", data={"text": "bruit"})
    assert r.status_code == 200
    ev = sse_events(r)
    names = [e for e, _ in ev]
    assert "report" not in names
    assert names[-1] == "error"
    assert ev[-1][1]["error"] == "scripted failure"
    assert len(ev[-1][1]["run_id"]) == 16
    # perception already ran before the failure; diagnostic and after never ran
    assert counters.vision == 1 and counters.audio == 1


def test_checkpointer_serde_round_trips_state_types_typed():
    """The serde allowlist is what makes resume safe: every state type must come back TYPED
    through the checkpointer's serde. An unlisted type is silently demoted to a plain dict on
    the JSON path (warning only), and attribute access on it (h.supported, l.colour, ...) dies
    at runtime in critic/writer — so a new state.py pydantic type without an allowlist entry
    must fail HERE, not in production."""
    state = {
        "vehicle": Vehicle(make="Peugeot", model="208", year=2019),
        "lights": [WarningLight(code="Oil", name="Oil Pressure", colour="red",
                                confidence=0.9, system="engine")],
        "audio": AudioResult(label="dead_battery", confidence=0.26,
                             top3=[("dead_battery", 0.26)], is_abnormal=False, system="electrical"),
        "evidence": [Evidence(id="S1", text="oil level", source="manual (p.17)", score=0.9,
                              citation={"page": 17})],
        "hypotheses": [Hypothesis(cause="low oil", system="engine", confidence=0.7,
                                  rationale="r", supported=True, support_score=0.71)],
    }
    cp = default_checkpointer()
    back = cp.serde.loads_typed(cp.serde.dumps_typed(state))
    assert isinstance(back["vehicle"], Vehicle)
    assert isinstance(back["lights"][0], WarningLight)
    assert isinstance(back["audio"], AudioResult)
    assert isinstance(back["evidence"][0], Evidence)
    assert isinstance(back["hypotheses"][0], Hypothesis)
    assert back["hypotheses"][0].support_score == 0.71   # fields survived, not just the class


# ------------------------------------------------------------------ trust boundary
def test_rejected_upload_extension_is_not_written(tmp_path, monkeypatch):
    """The service validates the extension before writing (trust boundary): a bad extension
    never lands on disk under uploads/."""
    client, _ = make_client(tmp_path, monkeypatch, Counters())
    client.post("/diag/run", data={"text": "bruit"},
                files={"image": ("evil.exe", b"MZ", "application/octet-stream")})
    written = [p.name for d in tmp_path.glob("uploads/*") for p in d.iterdir()]
    assert "evil.exe" not in written


def test_measurements_must_be_a_json_object(tmp_path, monkeypatch):
    client, _ = make_client(tmp_path, monkeypatch, Counters())
    assert client.post("/diag/run", data={"text": "x", "measurements": "{not json"}).status_code == 400
    assert client.post("/diag/run", data={"text": "x", "measurements": "[1, 2]"}).status_code == 400


# ------------------------------------------------------------------ interrupt / resume (AC2)
def test_interrupt_emits_question_and_missing_without_running_perception(tmp_path, monkeypatch):
    client, counters = make_client(tmp_path, monkeypatch, Counters())
    r = client.post("/diag/run", data={})
    assert r.status_code == 200
    ev = sse_events(r)
    # an interrupted node never returns: no `node` event, the stream ends with `interrupt`
    assert [e for e, _ in ev] == ["interrupt"]
    intr = ev[-1][1]
    assert intr["question"] == "To start I still need: a symptom description"
    assert intr["missing"] == ["symptoms"]
    assert len(intr["run_id"]) == 16
    assert counters.vision == 0 and counters.audio == 0   # nothing ran before the interrupt


def test_resume_continues_the_same_run_without_rerunning_perception(tmp_path, monkeypatch):
    client, counters = make_client(tmp_path, monkeypatch, Counters())
    run_id = sse_events(client.post("/diag/run", data={}))[-1][1]["run_id"]
    r = client.post("/diag/resume", data={"run_id": run_id, "vehicle_text": "peugeot 208",
                                          "symptoms": "bruit au freinage"})
    assert r.status_code == 200
    ev = sse_events(r)
    nodes = [d["node"] for e, d in ev if e == "node"]
    assert nodes[0] == "intake" and nodes[3:] == ["diagnostic", "critic", "writer"]
    assert ev[-1][0] == "report" and ev[-1][1]["report_id"] == "a" * 16
    # the checkpointer resumed the paused thread: perception ran exactly once for the whole run
    assert counters.vision == 1 and counters.audio == 1


def test_resume_of_unknown_or_completed_run_404s(tmp_path, monkeypatch):
    client, counters = make_client(tmp_path, monkeypatch, Counters())
    assert client.post("/diag/resume", data={"run_id": "f" * 16, "symptoms": "x"}).status_code == 404
    run_id = sse_events(client.post("/diag/run", data={}))[-1][1]["run_id"]
    client.post("/diag/resume", data={"run_id": run_id, "symptoms": "bruit"})   # completes the run
    r = client.post("/diag/resume", data={"run_id": run_id, "symptoms": "x"})
    assert r.status_code == 404    # the run finished (report emitted) — nothing to resume


# ------------------------------------------------------------------ /diag/reports/{id}.pdf
def test_report_pdf_downloadable_by_id(tmp_path, monkeypatch):
    client, _ = make_client(tmp_path, monkeypatch, Counters())
    client.post("/diag/run", data={"text": "voyant moteur", "vehicle_text": "peugeot"})
    r = client.get(f"/diag/reports/{'a' * 16}.pdf")
    assert r.status_code == 200
    assert r.content == b"%PDF-1.4 scripted"
    assert "application/pdf" in r.headers["content-type"]


def test_report_pdf_rejects_bad_ids(tmp_path, monkeypatch):
    client, _ = make_client(tmp_path, monkeypatch, Counters())
    assert client.get("/diag/reports/not-a-hex-id.pdf").status_code == 400
    assert client.get("/diag/reports/evil/../..etc.pdf").status_code == 400
    assert client.get(f"/diag/reports/{'b' * 16}.pdf").status_code == 404        # valid id, no file
