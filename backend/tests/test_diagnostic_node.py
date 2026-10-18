"""Slice A: the diagnostic agent retrieves exclusively over the retrieval service's HTTP
contract — systems no longer drive a vector filter, the vehicle filters via the service,
evidence carries citations, and a retrieval failure degrades gracefully."""
from car_diag.agents.diagnostic import (HypothesisList, Reformulation, diagnostic_node)
from car_diag.state import DiagState, Hypothesis, Vehicle, WarningLight


def mock_llm(monkeypatch, hypotheses=None):
    import car_diag.agents.diagnostic as d

    def ask_json(system, user, schema, **kw):
        if schema is Reformulation:
            return Reformulation(queries=["oil low warning light peugeot 208",
                                          "low oil pressure check engine light"],
                                 systems=["engine"])
        return HypothesisList(hypotheses=hypotheses if hypotheses is not None else [
            Hypothesis(cause="low oil level", system="engine", confidence=0.8,
                       rationale="manual links the lit light to low oil", source_ids=["S1"],
                       dtc_families=[], checks_first=["check oil level"], likely_parts=[],
                       labour_hours=None)])
    monkeypatch.setattr(d, "ask_json", ask_json)


def base_state(lights=None, symptoms="voyant moteur et huile basse", dtc_codes=None) -> DiagState:
    return {"vehicle": Vehicle(make="Peugeot", model="208", year=2019),
            "lights": lights or [], "symptoms": symptoms, "dtc_codes": dtc_codes or []}


def test_observations_include_measurements():
    """U-05: the wizard's measurements (engine off / running battery voltage) flow into the
    observations block the diagnostic agent and critic see."""
    from car_diag.agents.diagnostic import observations
    txt = observations({"vehicle": Vehicle(make="peugeot", model="208"),
                        "measurements": {"engine_off_v": "12.1 V", "running_v": "13.8 V"}})
    assert "Measurements: engine_off_v 12.1 V, running_v 13.8 V" in txt


def test_node_retrieves_over_http_with_vehicle_and_symptoms(fake_http, monkeypatch):
    mock_llm(monkeypatch)
    out = diagnostic_node(base_state())
    (method, path, body) = fake_http.calls[0]
    assert (method, path) == ("POST", "/search")
    assert body["query"] == "voyant moteur et huile basse"      # client symptoms ground the search
    assert body["queries"][0] == "oil low warning light peugeot 208"
    assert (body["make"], body["model"], body["year"]) == ("Peugeot", "208", 2019)
    assert body["doc_types"] is None                            # no lights -> no doc_type filter
    ev = out["evidence"]
    assert len(ev) == 2 and ev[0].citation["page"] == 17        # citations come back into state
    assert "S1" in out["hypotheses"][0].source_ids


def test_node_passes_warning_light_doc_type_when_lights_present(fake_http, monkeypatch):
    mock_llm(monkeypatch)
    lights = [WarningLight(code="Oil", name="Low Engine Oil Warning Light", colour="red",
                           confidence=0.9, system="lubrication")]
    diagnostic_node(base_state(lights=lights))
    body = fake_http.calls[0][2]
    assert body["doc_types"] == ["warning_light"]               # the one clean system -> doc_type map


def test_node_drops_hallucinated_citations(fake_http, monkeypatch):
    mock_llm(monkeypatch, hypotheses=[
        Hypothesis(cause="low oil level", system="engine", confidence=0.8, rationale="r",
                   source_ids=["S1", "S9"]),
        Hypothesis(cause="nothing cited", system="general", confidence=0.3, rationale="r",
                   source_ids=["S42"])])
    out = diagnostic_node(base_state())
    assert out["hypotheses"][0].source_ids == ["S1"]            # S9 does not exist
    assert out["hypotheses"][1].source_ids == []


def test_node_survives_retrieval_failure(fake_http, monkeypatch):
    mock_llm(monkeypatch)
    fake_http.fail = True
    out = diagnostic_node(base_state())
    assert out["evidence"] == []
    assert any("retrieval failed" in e for e in out["errors"])
    assert out["hypotheses"][0].source_ids == []                # citations dropped, run continues


def test_node_fetches_full_obdex_records_for_mentioned_dtcs(fake_http, monkeypatch):
    mock_llm(monkeypatch)
    out = diagnostic_node(base_state(dtc_codes=["P0301"]))
    (method, path, _) = fake_http.calls[1]
    assert (method, path) == ("GET", "/dtc/P0301")
    rec = out["dtc_records"][0]
    # small structural decoder kept, full OBDex record merged in
    assert rec["code"] == "P0301" and rec["family"] == "P03xx"
    assert rec["title"] == "Cylinder 1 Misfire Detected"
    assert rec["common_causes"][0]["likelihood"] == "high"
    assert rec["repair"]["estimated_cost_eur"] == [40, 800]


def test_node_tolerates_obdex_lookup_failure(fake_http, monkeypatch):
    mock_llm(monkeypatch)
    fake_http.fail = True
    out = diagnostic_node(base_state(dtc_codes=["P0301"]))
    rec = out["dtc_records"][0]                                   # falls back to the family decode
    assert rec["code"] == "P0301" and rec["family"] == "P03xx"
    assert rec.get("title") is None
    assert any("OBDex" in e for e in out["errors"])
