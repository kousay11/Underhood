"""U-04 follow-up: the critic applies the corpus light rules (retrieval service /light,
single knowledge source for light semantics) as an urgency floor, and degrades to the
offline hard-rule floor when the service is unreachable. Fakes only."""
from car_diag.models import ModelManager
from car_diag.state import DiagState, Evidence, Hypothesis, Vehicle, WarningLight
from conftest import HandleAdapter


class FakeJudge:
    kind = "d1"

    def __init__(self):
        self.requests = []

    def batch(self, reqs):
        self.requests.append(reqs)
        # supported hypothesis + a calm "monitor" decision: the light rules do the escalating
        return [{"supported": {"noul": 0.8}}] * (len(reqs) - 1) + \
               [{"urgency": {"choice": "monitor", "probabilities": {}}}]


def _state(lights) -> DiagState:
    return {
        "vehicle": Vehicle(make="Peugeot", model="208", year=2019),
        "lights": lights,
        "evidence": [Evidence(id="S1", text="voyant moteur allumé", source="manual (p.3)")],
        "hypotheses": [Hypothesis(cause="engine fault", system="engine", confidence=0.8,
                                  rationale="voyant moteur", source_ids=["S1"])],
    }


def _light(code, name, colour, system="engine"):
    return WarningLight(code=code, name=name, colour=colour, confidence=0.9, system=system)


def patch(monkeypatch, light_resp=None, light_exc=None, calls=None):
    """Patch the critic's manager (fake judge) and its /light seam (fake corpus)."""
    import car_diag.agents.critic as critic_mod

    m = ModelManager({"critic": HandleAdapter("critic", FakeJudge(), heavy=True)})
    monkeypatch.setattr(critic_mod, "manager", m)

    def fake_light(name=None, colour=None):
        if calls is not None:
            calls.append((name, colour))
        if light_exc is not None:
            raise light_exc
        return light_resp

    monkeypatch.setattr(critic_mod, "light_lookup", fake_light)
    return m


def test_corpus_rule_escalates_urgency(monkeypatch):
    import car_diag.agents.critic as critic_mod

    calls = []
    patch(monkeypatch, light_resp={"light": {"id": "engine_check", "urgency": "soon",
                                             "why": "Engine management fault; read the DTC codes."},
                                   "colour_rule": {"urgency": "soon"}}, calls=calls)
    out = critic_mod.critic_node(_state([_light("CheckEng", "Check Engine", "amber")]))
    assert out["urgency"] == "soon"                     # d1 said "monitor", the corpus raised it
    assert calls == [("Check Engine", "amber")]
    assert not any("CRITICAL" in f for f in out["safety_flags"])


def test_corpus_light_rule_stops(monkeypatch):
    import car_diag.agents.critic as critic_mod

    patch(monkeypatch, light_resp={"light": {"id": "oil_pressure", "urgency": "stop",
                                             "why": "Loss of lubrication destroys the engine within minutes."},
                                   "colour_rule": {"urgency": "soon"}})
    out = critic_mod.critic_node(_state([_light("Oil", "Low Engine Oil Warning Light", "amber",
                                                system="lubrication")]))
    assert out["urgency"] == "stop"                     # light rule outranks the colour rule
    assert any("Low Engine Oil" in f and "CRITICAL" in f and "lubrication" in f
               for f in out["safety_flags"])            # the corpus 'why' lands in the flags


def test_colour_rule_alone_escalates(monkeypatch):
    import car_diag.agents.critic as critic_mod

    patch(monkeypatch, light_resp={"colour_rule": {"urgency": "soon"}})   # no light match
    out = critic_mod.critic_node(_state([_light("Master", "Master warning light", "amber",
                                                system="general")]))
    assert out["urgency"] == "soon"
    assert not out["safety_flags"]


def test_colour_and_light_take_the_max(monkeypatch):
    import car_diag.agents.critic as critic_mod

    # seat-belt style: light rule says "info" but the red colour rule says stop -> stop
    patch(monkeypatch, light_resp={"light": {"urgency": "info"}, "colour_rule": {"urgency": "stop"}})
    out = critic_mod.critic_node(_state([_light("Master", "Seat belt reminder", "red", system="safety")]))
    assert out["urgency"] == "stop"                     # never relaxed by a weaker light rule


def test_info_maps_to_no_urgency(monkeypatch):
    import car_diag.agents.critic as critic_mod

    # unknown measured colour -> no colour rule; an "info" light rule must not escalate
    patch(monkeypatch, light_resp={"light": {"urgency": "info"}})
    out = critic_mod.critic_node(_state([_light("Tire", "Low Tire Pressure Warning Light", "unknown",
                                                system="tyres")]))
    assert out["urgency"] == "monitor"
    assert out["safety_flags"] == []


def test_service_down_falls_back_to_offline_floor(monkeypatch):
    import car_diag.agents.critic as critic_mod

    calls = []
    patch(monkeypatch, light_exc=RuntimeError("retrieval service /light -> HTTP 500"), calls=calls)
    out = critic_mod.critic_node(_state([_light("Oil", "Low Engine Oil Warning Light", "red",
                                                system="lubrication")]))
    assert out["urgency"] == "stop"                     # the offline red/critical rule still wins
    assert any("RED/critical warning light" in f for f in out["safety_flags"])
    assert any("light rules unavailable" in e for e in out["errors"])


def test_no_lights_no_light_calls(monkeypatch):
    import car_diag.agents.critic as critic_mod

    calls = []
    patch(monkeypatch, light_resp={}, calls=calls)
    out = critic_mod.critic_node(_state([]))
    assert calls == []
    assert out["urgency"] == "monitor"
