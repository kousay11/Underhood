"""Slice A: the retrieval seam speaks the :8010 HTTP contract and Evidence carries the
citation payload (manual source, page, section path, doc types)."""
import pytest

import car_diag.retrieval as rt


def test_search_posts_the_service_contract(fake_http):
    ev = rt.search(["oil low warning light peugeot", "low oil pressure check engine"],
                   make="Peugeot", model="208", year=2019, symptoms="voyant moteur et huile basse",
                   doc_types=["warning_light"])
    (method, path, body) = fake_http.calls[0]
    assert (method, path) == ("POST", "/search")
    assert body["query"] == "voyant moteur et huile basse"
    assert body["queries"] == ["oil low warning light peugeot", "low oil pressure check engine"]
    assert (body["make"], body["model"], body["year"]) == ("Peugeot", "208", 2019)
    assert body["doc_types"] == ["warning_light"]
    assert fake_http.base_url and "8010" in fake_http.base_url


def test_search_without_symptoms_uses_first_query(fake_http):
    rt.search(["first query", "second query"], make=None, model=None, year=None)
    body = fake_http.calls[0][2]
    assert body["query"] == "first query"
    assert body["doc_types"] is None
    assert body["make"] is None


def test_search_maps_results_to_evidence_with_citations(fake_http):
    ev = rt.search(["q"], make="Peugeot", model="208", year=2019)
    assert [e.id for e in ev] == ["S1", "S2"]
    e1 = ev[0]
    assert e1.text.startswith("Témoins lumineux")
    assert e1.source == "Peugeot 208 (2019-2020) · Instruments de bord > Témoins lumineux (p.17)"
    assert e1.citation["page"] == 17
    assert e1.citation["file"] == "Peugeot_208.p2_eGuide_fr_fr.pdf"
    assert e1.doc_type == ["warning_light"]
    assert e1.score == pytest.approx(0.7)
    # result without a rerank score falls back to the fusion score; no page -> bare header
    assert ev[1].source == "Peugeot 208 (2019-2020) · Maintenance > Vidange"
    assert ev[1].score == pytest.approx(0.5)
    assert ev[1].citation.get("page") is None


def test_search_http_error_raises(fake_http):
    fake_http.fail = True
    with pytest.raises(RuntimeError, match="/search"):
        rt.search(["q"])


def test_dtc_returns_full_obdex_record(fake_http):
    rec = rt.dtc("P0301")
    assert (fake_http.calls[0][0], fake_http.calls[0][1]) == ("GET", "/dtc/P0301")
    assert rec["found"] is True
    assert rec["title"] == "Cylinder 1 Misfire Detected"
    assert rec["common_causes"][0]["likelihood"] == "high"
    assert rec["repair"]["estimated_cost_eur"] == [40, 800]


def test_light_passes_name_and_colour(fake_http):
    fake_http.light = {"colour_rule": {"colour": "red", "action": "stop"}}
    assert rt.light(name="Check Engine", colour="amber")["colour_rule"]["colour"] == "red"
    (method, path, params) = fake_http.calls[0]
    assert (method, path) == ("GET", "/light")
    assert params == {"name": "Check Engine", "colour": "amber"}
