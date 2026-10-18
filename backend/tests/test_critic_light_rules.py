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

    # a light OUTSIDE the offline set: the corpus stop rule is what forces "stop",
    # and its 'why' lands in the CRITICAL flag
    patch(monkeypatch, light_resp={"light": {"id": "mystery_fault", "urgency": "stop",
                                             "why": "Critical fault, stop the engine."},
                                   "colour_rule": {"urgency": "soon"}})
    out = critic_mod.critic_node(_state([_light("Master", "Master warning light", "amber",
                                                system="general")]))
    assert out["urgency"] == "stop"                     # light rule outranks the colour rule
    assert any("Master warning light" in f and "CRITICAL" in f and "stop the engine" in f
               for f in out["safety_flags"])            # the corpus 'why' lands in the flags


def test_offline_critical_floor_beats_corpus_soon(monkeypatch):
    """Regression (real corpus answer for an amber Brake): "Braking System Issue" matches no
    corpus light alias, so /light only offers the amber colour rule ("soon"). The offline
    ALWAYS_STOP rule must still force stop — escalation only, never relaxed by the corpus."""
    import car_diag.agents.critic as critic_mod

    calls = []
    patch(monkeypatch, light_resp={"colour_rule": {"urgency": "soon"}}, calls=calls)
    out = critic_mod.critic_node(_state([_light("Brake", "Braking System Issue", "amber",
                                                system="brakes")]))
    assert out["urgency"] == "stop"
    assert any("RED/critical" in f and "Braking System Issue" in f for f in out["safety_flags"])
    assert calls == [("Braking System Issue", "amber")]


def test_light_call_failure_keeps_processed_flags(monkeypatch):
    """A /light failure mid-loop must not drop the CRITICAL flags of already-processed lights."""
    import car_diag.agents.critic as critic_mod

    seq = iter([
        {"light": {"urgency": "stop", "why": "first light is critical"},
         "colour_rule": {"urgency": "soon"}},
        RuntimeError("service went away"),
    ])

    def flaky(name=None, colour=None):
        r = next(seq)
        if isinstance(r, Exception):
            raise r
        return r

    m = ModelManager({"critic": HandleAdapter("critic", FakeJudge(), heavy=True)})
    monkeypatch.setattr(critic_mod, "manager", m)
    monkeypatch.setattr(critic_mod, "light_lookup", flaky)

    out = critic_mod.critic_node(_state([
        _light("Master", "Mystery light A", "amber", system="general"),
        _light("Master", "Mystery light B", "amber", system="general"),
    ]))
    assert out["urgency"] == "stop"                          # the first light's stop floor is kept
    assert any("Mystery light A" in f for f in out["safety_flags"])
    assert not any("Mystery light B" in f for f in out["safety_flags"])
    assert any("light rules unavailable" in e for e in out["errors"])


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
