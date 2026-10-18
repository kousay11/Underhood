"""Tests that need no LLM server, no retrieval API and no decision model (all faked or offline).

  cd backend && python -m pytest -q
"""
import json
from pathlib import Path

import pytest

from garage_agent import knowledge, llm
from garage_agent.agents.diagnostic import light_urgency
from garage_agent.config import settings
from garage_agent.rag_client import RagClient

ASSETS = Path(__file__).parent / "assets"


@pytest.fixture(autouse=True)
def offline(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "runs_dir", str(tmp_path / "runs"))
    monkeypatch.setattr(settings, "rag_base_url", "http://127.0.0.1:9")       # nothing listens there
    monkeypatch.setattr(settings, "decision_backend", "off")
    monkeypatch.setattr(settings, "audio_model_dir", str(tmp_path / "no_audio_model"))
    monkeypatch.setattr(settings, "llm_base_url", "")                        # no real LLM unless a test fakes one
    for role in ("INTAKE", "REWRITE", "DIAGNOSE", "WRITER", "CRITIC"):
        monkeypatch.delenv(f"{role}_LLM_BASE_URL", raising=False)
    llm.set_override(None)
    yield
    llm.set_override(None)


# ------------------------------------------------------------------ knowledge and rules
def test_vehicle_resolution():
    p = knowledge.vehicle_profile("peugot", "208 GT Line", 2019)
    assert p["make_key"] == "peugeot" and p["model_key"] == "208" and p["model_in_catalog"]
    assert knowledge.resolve_make("VW") == "volkswagen"
    assert knowledge.resolve_model("fiat", "Qubo") == knowledge.resolve_model("fiat", "Fiorino")


def test_lights_in_text():
    found = knowledge.lights_in_text("le voyant rouge d'huile est allumé")
    assert [f["light_id"] for f in found] == ["oil_pressure"] and found[0]["colour"] == "red"
    found = knowledge.lights_in_text("the amber tyre pressure light came on")
    assert [f["light_id"] for f in found] == ["tyre_pressure"] and found[0]["colour"] == "amber"
    assert knowledge.lights_in_text("le moteur fait du bruit") == []          # no light word -> nothing


def test_language_detection():
    assert knowledge.detect_language("le voyant moteur est allumé") == "fr"
    assert knowledge.detect_language("the engine light is on") == "en"
    assert knowledge.detect_language("P0301") == "fr"                       # nothing to go on: default
    assert knowledge.detect_language("P0301", default="en") == "en"


def test_dtc_family_and_lookup():
    assert knowledge.dtc_family("P0301")["subsystem"].startswith("Ignition")
    assert knowledge.dtc_family("P1234")["scope"] == "manufacturer-specific"
    rec = knowledge.lookup_dtc("P0301")
    assert rec["found"] and rec["common_causes"]
    assert knowledge.extract_dtcs("codes p0420 et P0301, pas X1234") == ["P0301", "P0420"]


@pytest.mark.parametrize("light,colour,flashing,expected", [
    ("oil_pressure", "red", False, "stop"),
    ("abs", "amber", False, "soon"),
    ("airbag", "red", False, "stop"),            # red => stop
    ("seat_belt", "red", False, "monitor"),      # informational light stays informational
    ("engine_check", "amber", True, "stop"),     # flashing engine light => stop
    ("engine_check", "amber", False, "soon"),
])
def test_light_urgency(light, colour, flashing, expected):
    assert light_urgency(knowledge.light_by_id(light), colour, flashing)[0] == expected


def test_extract_json_repairs():
    assert llm.extract_json('<think>hmm</think>```json\n{"a": 1,}\n```') == {"a": 1}
    assert llm.extract_json('Voici: {"a": {"b": "}"}} merci') == {"a": {"b": "}"}}
    with pytest.raises(ValueError):
        llm.extract_json("no json here")


# ------------------------------------------------------------------ graph
def _run(**req):
    from garage_agent.graph import run
    photo = req.pop("photo", None)
    audio = req.pop("audio", None)
    out, final = run(req, photo, audio)
    return out, final


def test_needs_info_when_vehicle_missing():
    out, _ = _run(text="le voyant moteur est allumé")
    assert out["status"] == "needs_info"
    assert {q["field"] for q in out["questions"]} >= {"make", "model"}


def test_offline_run_is_complete_and_safe():
    out, final = _run(text="Le voyant rouge d'huile s'est allumé", vehicle={"make": "Peugeot", "model": "208", "year": 2019},
                      photo=str(ASSETS / "dashboard.jpg"))
    assert out["status"] == "done"
    assert out["client"]["urgency"] == "stop"                       # red oil light named + red light on photo
    assert out["client"]["disclaimer"] and out["client"]["uncertainty"]
    assert out["work_order"]["hypotheses"] and out["work_order"]["checks_first"]
    assert Path(final["workdir"], "work_order.pdf").exists()
    assert "manual_search_unavailable" in out["critic"]["flags"]


def test_lights_ticked_in_the_app_are_enough_input():
    # no text, no photo: the driver only ticked two lights in the app's grid (plus one unknown id, ignored)
    out, final = _run(vehicle={"make": "Renault", "model": "Clio", "year": 2018},
                      lights_selected=["charging_battery", "ABS", "not_a_light"])
    assert out["status"] == "done"
    assert final["plan"]["lights_selected"] == ["charging_battery", "abs"]
    ev = {L["light_id"]: L for L in final["retrieval"]["evidence"]["L"]}
    assert set(ev) == {"charging_battery", "abs"}
    assert ev["charging_battery"]["colour"] == "red" and ev["charging_battery"]["colour_source"] == "selected"
    assert out["client"]["urgency"] == "stop"                       # red charging light
    assert any(h["system"] == "charging_battery" for h in out["work_order"]["hypotheses"])


SEARCH = {"filter_used": "make", "vehicle": {"make_key": "peugeot"}, "rerank_applied": False,
          "results": [{"score": 0.5, "rerank_score": None, "filter_level": "make", "header": "Peugeot 308 (2014) · Témoins",
                       "text": "Témoin de pression d'huile : arrêtez-vous et vérifiez le niveau d'huile.",
                       "doc_type": ["warning_light"], "citation": {"make": "Peugeot", "model": "308", "page": 42,
                                                                     "source_url": "https://example.invalid/308.pdf"}}]}


def fake_llm(role, system, user, images):
    if role == "intake":
        return json.dumps({"make": None, "model": None, "language_of_user": "fr", "lights_mentioned": ["huile"]})
    if role == "rewrite":
        return '```json\n{"queries": ["témoin de pression d\'huile allumé"], "doc_types": ["warning_light"], ' \
               '"dtc_codes": ["P0420"], "lights": [{"name": "oil pressure", "colour": "red"}], "language_of_user": "fr"}\n```'
    if role == "diagnose":
        return json.dumps({"hypotheses": [
            {"cause": "Niveau d'huile bas (code P0420)", "system": "lubrication", "confidence": "high",
             "evidence": ["S1", "L1", "X9"], "checks": ["niveau d'huile"], "parts": ["huile 5W30"]},
            {"cause": "Pompe à huile usée", "confidence": "medium", "evidence": []}],
            "urgency": "monitor", "summary": "test"})
    if role == "critic":                                    # emulated d1 answers
        q = json.loads(user)["QUESTIONS"]
        return json.dumps({"answers": {n: (0.9 if v["type"] == "noul" else {"stop": 0.2, "soon": 0.7, "monitor": 0.1})
                                       for n, v in q.items()}})
    if role == "writer":
        return json.dumps({"headline": "Rien de grave", "urgency_text": "Vous pouvez rouler", "likely_causes": ["huile"],
                           "what_to_do": ["vérifier l'huile"], "uncertainty": ""})
    raise AssertionError(role)


def test_critic_enforces_rules_over_llm(monkeypatch):
    llm.set_override(fake_llm)
    monkeypatch.setattr(settings, "decision_backend", "llm")
    monkeypatch.setattr(RagClient, "search", lambda self, *a, **k: SEARCH)
    out, final = _run(text="Le voyant d'huile rouge s'est allumé, plus de pression", vehicle={"make": "Peugeot", "model": "208", "year": 2019})
    assert out["status"] == "done"
    c, wo = out["critic"], out["work_order"]
    assert c["urgency"] == "stop"                                   # LLM said "monitor": rule floor wins
    assert out["client"]["urgency_label"].startswith("ARRÊT")       # writer cannot soften it
    assert out["client"]["urgency_text"] == ""                      # "Vous pouvez rouler" removed under stop
    hyps = wo["hypotheses"]
    assert len(hyps) == 1                                           # evidence-less hypothesis removed
    assert "X9" not in hyps[0]["evidence"]                          # unknown evidence id dropped
    assert "P0420" not in hyps[0]["cause"]                          # code the user never gave
    assert "invented_dtc_removed:P0420" in c["flags"]
    assert final["retrieval"]["dtc_codes"] == []                    # rewrite's code not used either
    assert hyps[0]["confidence"] == "low"                           # manual only matched on make
    assert c["status"] == "uncertain"
    assert c["decisions"]["backend"] == "llm" and hyps[0]["support"] == 0.9
    assert out["llm_used"]["diagnose"] and out["llm_used"]["writer"]


def test_stop_advice_filter_keeps_negations():
    from garage_agent.agents.writer import _DRIVE, _NEG

    def unsafe(x):
        return bool(_DRIVE.search(x)) and not _NEG.search(x)
    assert unsafe("Essayez de redémarrer le véhicule")
    assert unsafe("Vous pouvez rouler jusqu'au garage")
    assert not unsafe("Ne roulez pas avant vérification")
    assert not unsafe("Do not drive the car")
    assert not unsafe("Vérifiez le niveau d'huile")
    from garage_agent.agents.writer import _DOUBT
    assert _DOUBT.search("Faux positif du témoin de pression d'huile") and _DOUBT.search("it may be a false alarm")
    assert not _DOUBT.search("Perte de pression d'huile")


def test_vehicle_from_text_without_llm():
    g = knowledge.guess_vehicle_from_text
    assert g("le voyant rouge d'huile est allumé sur ma 208 de 2019") == {"make": "Peugeot", "model": "208", "year": 2019}
    assert g("hyundai i10 2020 150000 km")["mileage"] == 150000
    assert g("ma Peugeot 3008 de 2017")["model"] == "3008"            # 4-digit model only with the make named
    assert "model" not in g("en 2008 le moteur chauffe")               # 2008 alone is a year
    assert g("the car stalls at idle") == {}


def sloppy_llm(role, system, user, images):
    """A small model's typical mistakes: an unsupported language, a copied example value, an invented light,
    a copied schema placeholder."""
    if role == "intake":
        return json.dumps({"make": "Peugeot", "model": "208", "year": 2019, "mileage": 85000, "language_of_user": "ar"})
    if role == "rewrite":
        return json.dumps({"queries": ["témoin pression d'huile"], "doc_types": ["warning_light"], "dtc_codes": [],
                           "lights": [{"name": "brake", "colour": "red"}, {"name": "oil pressure", "colour": "red"}]})
    if role == "diagnose":
        return json.dumps({"hypotheses": [{"cause": "lubrication | cooling", "confidence": "high", "evidence": ["L1"]}],
                           "urgency": "soon"})
    if role == "writer":
        return json.dumps({"headline": "Voyant d'huile allumé", "likely_causes": ["manque d'huile"]})
    raise AssertionError(role)


def test_guards_against_small_model_mistakes():
    llm.set_override(sloppy_llm)
    out, final = _run(text="le voyant rouge d'huile est allumé, ma 208 de 2019")
    assert out["status"] == "done"
    assert final["language"] == "fr" and out["client"]["language"] == "fr"          # "ar" is not accepted
    assert final["vehicle"]["mileage"] is None                                       # 85000 is not in the message
    assert final["retrieval"]["ungrounded_lights_dropped"] == ["brake"]
    assert {l["light_id"] for l in final["retrieval"]["evidence"]["L"]} == {"oil_pressure"}
    assert "all model hypotheses rejected: replaced by rule-based hypotheses" in out["critic"]["edits"]
    assert out["work_order"]["hypotheses"] and out["client"]["urgency"] == "stop"


REAL_AST = Path(__file__).resolve().parent.parent / "models" / "audio" / "car-audio-v3-best"


@pytest.mark.skipif(not (REAL_AST / "config.json").exists(), reason="real audio model not installed")
def test_real_audio_model_labels_match_knowledge(monkeypatch):
    monkeypatch.setattr(settings, "audio_model_dir", str(REAL_AST))
    from garage_agent.perception import audio_ast
    r = audio_ast.classify(ASSETS / "engine_idle.m4a")
    assert set(r["labels"]) == set(knowledge.audio_labels())
    assert abs(sum(x["p"] for x in r["top"]) - 1) < 1 and r["top"][0]["p"] >= r["top"][1]["p"]


def test_audio_preview_for_the_app(tmp_path):
    from garage_agent.perception import audio_ast
    out = audio_ast.preview(ASSETS / "engine_idle.m4a", tmp_path / "spec.png")
    assert len(out["envelope"]) == 96 and max(out["envelope"]) == 1.0 and 9.5 < out["duration"] < 10.5
    assert (tmp_path / "spec.png").stat().st_size > 10_000


def test_audio_unavailable_does_not_block():
    out, _ = _run(text="bruit au ralenti", vehicle={"make": "Kia", "model": "Picanto", "year": 2020},
                  audio=str(ASSETS / "engine_idle.m4a"), audio_context="idle")
    assert out["status"] == "done" and out["audio"]["status"] == "unavailable"
    assert len(out["audio"]["envelope"]) == 96 and out["audio"]["has_spectrogram"]     # visuals even without the model


@pytest.mark.skipif(not (ASSETS / "dummy_ast" / "config.json").exists(), reason="run scripts/make_dummy_audio_model.py")
def test_audio_with_dummy_model(monkeypatch):
    monkeypatch.setattr(settings, "audio_model_dir", str(ASSETS / "dummy_ast"))
    out, _ = _run(text="bruit au ralenti", vehicle={"make": "Kia", "model": "Picanto", "year": 2020},
                  audio=str(ASSETS / "engine_idle.m4a"), audio_context="idle")
    a = out["audio"]
    assert a["status"] in ("confident", "uncertain") and len(a["top"]) == 3 and 9.5 < a["duration"] < 10.5
