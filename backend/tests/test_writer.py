"""Slice B: the report (JSON + PDF) embeds full OBDex records for mentioned DTC codes and
carries the page-level evidence citations end-to-end."""
import re
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

from car_diag.agents import writer
from car_diag.state import DiagState, Evidence, Hypothesis, Vehicle

OBDEX = {"code": "P0301", "family": "P03xx", "found": True, "category": "powertrain",
         "title": "Cylinder 1 Misfire Detected", "description": "Misfires on cylinder 1.",
         "common_causes": [{"cause": "Ignition coil failed", "likelihood": "high"},
                           {"cause": "Spark plug worn", "likelihood": "medium"}],
         "symptoms": ["Check engine light on", "Rough idle"],
         "repair": {"difficulty": "easy", "diy_possible": True,
                    "estimated_cost_eur": [40, 800], "estimated_hours": [0.3, 4]},
         "source": "OBDex (CC0), SAE J2012 generic codes"}


def mock_llm(monkeypatch):
    from car_diag.agents.writer import ClientMessage
    monkeypatch.setattr(writer, "ask_json", lambda *a, **k: ClientMessage(
        lights_explained=["the oil light is on"], urgency_sentence="have it checked soon",
        likely_causes=["low oil level"], what_to_do_now=["check the oil level"]))


def base_state(tmp_path, monkeypatch, dtc_records=None, dtc_codes=None) -> DiagState:
    monkeypatch.setattr(writer, "settings", SimpleNamespace(output_dir=str(tmp_path)))
    ev = [Evidence(id="S1", text="niveau d'huile insuffisant",
                   source="Peugeot 208 (2019-2020) · Instruments > Témoins (p.17)",
                   score=0.7, header="Peugeot 208 (2019-2020) · Instruments > Témoins",
                   doc_type=["warning_light"],
                   citation={"doc_id": "x", "make": "Peugeot", "model": "208", "page": 17,
                             "file": "eGuide.pdf", "source_url": "https://x", "doc_format": "eGuide"})]
    hyps = [Hypothesis(cause="low oil level", system="engine", confidence=0.8, rationale="r",
                       source_ids=["S1"], checks_first=["check oil"])]
    st: DiagState = {"vehicle": Vehicle(make="Peugeot", model="208", year=2019), "urgency": "stop",
                     "evidence": ev, "hypotheses": hyps,
                     "dtc_codes": dtc_codes or [], "safety_flags": [], "uncertainty": "u",
                     "missing": [], "errors": [], "image_path": None, "audio_path": None,
                     "audio": None, "audio_context": None, "language": "en"}
    if dtc_records is not None:
        st["dtc_records"] = dtc_records
    return st


def test_writer_stores_pdf_under_its_report_id(tmp_path, monkeypatch):
    """U-05: the writer names the files by report id (the service serves /diag/reports/{id}.pdf); the
    report event carries only the id, the UI fetches the bytes on demand."""
    mock_llm(monkeypatch)
    out = writer.writer_node(base_state(tmp_path, monkeypatch))
    assert re.fullmatch(r"[a-f0-9]{16}", out["report_id"])
    pdf = Path(out["pdf_path"])
    assert pdf.name == f"{out['report_id']}.pdf" and pdf.is_file()
    assert (pdf.parent / f"{out['report_id']}.json").is_file()      # the JSON twin stays next to it


def test_report_embeds_full_obdex_records(tmp_path, monkeypatch):
    mock_llm(monkeypatch)
    out = writer.writer_node(base_state(tmp_path, monkeypatch, dtc_records=[OBDEX], dtc_codes=["P0301"]))
    dtc = out["report"]["mechanic"]["dtc"]
    assert dtc[0]["title"] == "Cylinder 1 Misfire Detected"      # full record, not a bare family label
    assert dtc[0]["common_causes"][0] == {"cause": "Ignition coil failed", "likelihood": "high"}
    assert dtc[0]["symptoms"] == ["Check engine light on", "Rough idle"]
    assert dtc[0]["repair"]["estimated_cost_eur"] == [40, 800]
    assert dtc[0]["family"] == "P03xx"                          # the small structural decoder stays
    assert Path(out["pdf_path"]).exists()


def test_report_falls_back_to_family_decode_without_records(tmp_path, monkeypatch):
    mock_llm(monkeypatch)
    out = writer.writer_node(base_state(tmp_path, monkeypatch, dtc_codes=["P0301"]))
    dtc = out["report"]["mechanic"]["dtc"]
    assert dtc[0]["code"] == "P0301" and dtc[0]["family"] == "P03xx"
    assert dtc[0].get("title") is None


def test_report_carry_citations_end_to_end(tmp_path, monkeypatch):
    mock_llm(monkeypatch)
    m = writer.writer_node(base_state(tmp_path, monkeypatch))["report"]["mechanic"]
    ev = m["evidence"][0]
    assert ev["citation"]["page"] == 17 and ev["citation"]["file"] == "eGuide.pdf"
    assert ev["source"].endswith("(p.17)")
    assert m["hypotheses"][0]["sources"] == ["S1: Peugeot 208 (2019-2020) · Instruments > Témoins (p.17)"]


def test_dtc_pdf_lines_full_record():
    lines = writer.dtc_pdf_lines({k: v for k, v in OBDEX.items()})
    assert lines[0].startswith("P0301 - Cylinder 1 Misfire Detected") and "powertrain" in lines[0]
    assert lines[1] == "Common causes: Ignition coil failed (high); Spark plug worn (medium)"
    assert lines[2] == "Symptoms: Check engine light on; Rough idle"
    assert lines[3] == "Repair: easy, 0.3-4 h, 40-800 EUR (DIY possible)"


def test_dtc_pdf_lines_unknown_code_keeps_family_decode():
    lines = writer.dtc_pdf_lines({"code": "P0399", "valid": True, "family": "P03xx",
                                  "subsystem": "ignition system or misfire", "found": False})
    assert lines == ["P0399: family P03xx - ignition system or misfire"]


def test_pdf_renders_obdex_and_citations(tmp_path, monkeypatch):
    mock_llm(monkeypatch)
    out = writer.writer_node(base_state(tmp_path, monkeypatch, dtc_records=[OBDEX], dtc_codes=["P0301"]))
    pdf = Path(out["pdf_path"])
    assert pdf.stat().st_size > 1024
    if shutil.which("pdftotext") is None:      # poppler-utils is optional: the size check above still guards the render
        return
    text = subprocess.run(["pdftotext", str(pdf), "-"], capture_output=True, text=True).stdout
    assert "Cylinder 1 Misfire Detected" in text          # full OBDex record in the PDF
    assert "Common causes" in text and "Repair:" in text
    assert "(p.17)" in text                                # page-level citation in the PDF
