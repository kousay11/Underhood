"""5. Writer agent: client message (plain words) + mechanic work order -> JSON -> PDF."""
import json
import time
import uuid
from pathlib import Path

from pydantic import BaseModel

from ..config import settings
from ..knowledge import dtc_family
from ..llm import ask_json
from ..providers import run_provider
from ..state import DiagState

DISCLAIMER = "Pre-diagnosis, not a repair decision."
URGENCY_TEXT = {"stop": "STOP - do not drive", "soon": "SOON - see a garage within days",
                "monitor": "MONITOR - check at next service"}


class ClientMessage(BaseModel):
    lights_explained: list[str]       # one plain sentence per lit light
    urgency_sentence: str
    likely_causes: list[str]          # plain words, no jargon
    what_to_do_now: list[str]


CLIENT_SYS = """You write to a car owner with no technical knowledge, in the language code given.
Short, calm, concrete sentences. No part numbers or jargon. Do not invent causes: only rephrase
the hypotheses given. Respect the urgency EXACTLY as given (never soften a STOP).
If the diagnosis is uncertain, say so plainly."""


def writer_node(state: DiagState) -> dict:
    hyps, ev = state.get("hypotheses") or [], {e.id: e for e in state.get("evidence") or []}
    urgency = state.get("urgency", "soon")

    # ---- register 1: client (LLM rephrases, facts come from the critic's output)
    brief = {"language": state.get("language", "en"), "urgency": URGENCY_TEXT[urgency],
             "lights": [f"{l.name} ({l.colour})" for l in state.get("lights") or []],
             "hypotheses": [{"cause": h.cause, "confidence": h.confidence} for h in hyps[:3]],
             "uncertainty": state.get("uncertainty"), "safety_flags": state.get("safety_flags")}
    client = ask_json(CLIENT_SYS, json.dumps(brief, ensure_ascii=False), ClientMessage,
                      provider=run_provider(state, "llm"))

    # ---- register 2: mechanic (assembled deterministically: no rewriting of verified facts)
    checks = []
    for h in hyps:
        for c in h.checks_first:
            if c not in checks:
                checks.append(c)
    a, v = state.get("audio"), state.get("vehicle")
    report = {
        "generated_at": time.strftime("%Y-%m-%d %H:%M"),
        "vehicle": v.model_dump() if v else {},
        "urgency": urgency,
        "client": {**client.model_dump(), "urgency": URGENCY_TEXT[urgency]},
        "mechanic": {
            "hypotheses": [{"rank": i + 1, "cause": h.cause, "system": h.system,
                            "confidence": round(h.confidence, 2), "supported_by_sources": h.supported,
                            "support_score": h.support_score, "rationale": h.rationale,
                            "sources": [f"{i_}: {ev[i_].source}" for i_ in h.source_ids if i_ in ev],
                            "dtc_families": h.dtc_families, "likely_parts": h.likely_parts,
                            "labour": h.labour_hours} for i, h in enumerate(hyps)],
            "dtc": state.get("dtc_records") or [dtc_family(c) for c in state.get("dtc_codes") or []],
            "evidence": [e.model_dump() for e in state.get("evidence") or []],
            "checks_first": checks[:8],
            "perception": {
                "lights": [l.model_dump() for l in state.get("lights") or []],
                "audio": a.model_dump() if a else None,
                "audio_context": state.get("audio_context"),
            },
            "attachments": {"photo": state.get("image_path"), "audio": state.get("audio_path")},
            "safety_flags": state.get("safety_flags", []),
            "missing_inputs": state.get("missing", []),
            "processing_errors": state.get("errors", []),
        },
        "uncertainty": state.get("uncertainty"),
        "disclaimer": DISCLAIMER,
    }

    out = Path(settings.output_dir) / uuid.uuid4().hex[:16]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.with_suffix(".json").write_text(json.dumps(report, indent=2, ensure_ascii=False, default=str))
    pdf = render_pdf(report, str(out.with_suffix(".pdf")))
    return {"report": report, "report_id": out.name, "pdf_path": pdf, "trace": [f"writer: {pdf}"]}


# ------------------------------------------------------------------ PDF
def dtc_pdf_lines(r: dict) -> list[str]:
    """One DTC record (OBDex, merged with the family decode) -> work-order PDF lines."""
    if r.get("found"):
        head = f"{r['code']} - {r.get('title') or '?'}"
        if r.get("category"):
            head += f" [{r['category']}]"
    else:
        head = f"{r['code']}: family {r.get('family', '?')} - {r.get('subsystem', 'invalid')}"
    lines = [head]
    if r.get("common_causes"):
        lines.append("Common causes: " + "; ".join(
            f"{c.get('cause', '?')} ({c.get('likelihood', '?')})" for c in r["common_causes"]))
    if r.get("symptoms"):
        lines.append("Symptoms: " + "; ".join(r["symptoms"]))
    rep = r.get("repair") or {}
    if rep:
        s = "Repair: " + str(rep.get("difficulty", "?"))
        if rep.get("estimated_hours"):
            s += f", {rep['estimated_hours'][0]}-{rep['estimated_hours'][1]} h"
        if rep.get("estimated_cost_eur"):
            s += f", {rep['estimated_cost_eur'][0]}-{rep['estimated_cost_eur'][1]} EUR"
        if rep.get("diy_possible"):
            s += " (DIY possible)"
        lines.append(s)
    return lines


def render_pdf(r: dict, path: str) -> str:
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.platypus import (Image, ListFlowable, PageBreak, Paragraph, SimpleDocTemplate,
                                    Spacer, Table, TableStyle)
    from xml.sax.saxutils import escape as esc

    ss = getSampleStyleSheet()
    col = {"stop": colors.HexColor("#c62828"), "soon": colors.HexColor("#ef8f00"),
           "monitor": colors.HexColor("#2e7d32")}[r["urgency"]]
    P = lambda t, st="BodyText": Paragraph(esc(str(t)), ss[st])
    bullets = lambda items: ListFlowable([P(i) for i in items], bulletType="bullet") if items else P("-")
    v = r["vehicle"]
    vline = " ".join(str(v[k]) for k in ("make", "model", "year") if v.get(k)) + \
        (f" - {v['mileage_km']} km" if v.get("mileage_km") else "")

    banner = Table([[Paragraph(f"<b>{esc(r['client']['urgency'])}</b>", ss["Heading2"])]], colWidths=[17 * cm])
    banner.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), col),
                                ("TEXTCOLOR", (0, 0), (-1, -1), colors.white)]))
    c, m = r["client"], r["mechanic"]
    story = [P("Car pre-diagnosis - client summary", "Title"), P(vline or "Vehicle: not specified"),
             Spacer(1, 6), banner, Spacer(1, 8),
             P("Your warning lights", "Heading3"), bullets(c["lights_explained"]),
             P("Likely causes", "Heading3"), bullets(c["likely_causes"]),
             P("What to do now", "Heading3"), bullets(c["what_to_do_now"]),
             Spacer(1, 8), P(r["uncertainty"]), P(r["disclaimer"], "Heading4"),
             PageBreak(),
             P("Work order - mechanic", "Title"), P(f"{vline} | urgency: {r['urgency'].upper()} | "
                                                   f"{r['generated_at']}")]
    for f in m["safety_flags"]:
        story.append(P("SAFETY: " + f))
    rows: list = [["#", "Hypothesis", "System", "Conf.", "Sourced", "Parts / labour"]]
    for h in m["hypotheses"]:
        rows.append([h["rank"], P(h["cause"]), h["system"], f"{h['confidence']:.0%}",
                     "yes" if h["supported_by_sources"] else "NO",
                     P(", ".join(h["likely_parts"]) + (f" ({h['labour']})" if h["labour"] else ""))])
    t = Table(rows, colWidths=[0.7 * cm, 6 * cm, 2.4 * cm, 1.4 * cm, 1.5 * cm, 5 * cm], repeatRows=1)
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                           ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eeeeee")),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story += [Spacer(1, 6), t, P("Checks to do first", "Heading3"), bullets(m["checks_first"])]
    for h in m["hypotheses"]:
        story += [P(f"#{h['rank']} {h['cause']}", "Heading4"), P(h["rationale"]),
                  P("DTC families: " + (", ".join(h["dtc_families"]) or "-")),
                  P("Sources: " + ("; ".join(h["sources"]) or "none"))]
    if m["dtc"]:
        story.append(P("DTC codes read", "Heading3"))
        for d in m["dtc"]:                                  # full OBDex record per code (causes, symptoms, repair)
            for i, line in enumerate(dtc_pdf_lines(d)):
                story.append(P(line, "Heading4" if i == 0 else "BodyText"))
        src = next((d.get("source") for d in m["dtc"] if d.get("source")), None)
        if src:
            story.append(P("DTC knowledge: " + src, "Italic"))
    p = m["perception"]
    story += [P("Perception results", "Heading3"),
              bullets([f"{l['name']} - {l['colour']} - {l['confidence']:.0%}" for l in p["lights"]]
                      + ([f"Sound ({p['audio_context'] or 'n/a'}): {p['audio']['label']} "
                          f"{p['audio']['confidence']:.0%}, alternatives {p['audio']['top3'][1:]}"]
                         if p["audio"] else []))]
    att = m["attachments"]
    if att["photo"]:
        try:
            story += [Spacer(1, 6), Image(att["photo"], width=9 * cm, height=6 * cm, kind="proportional")]
        except Exception:
            pass
    story += [P(f"Attached audio: {att['audio'] or 'none'}"),
              P("Missing inputs: " + (", ".join(m["missing_inputs"]) or "none")),
              Spacer(1, 6), P(r["uncertainty"]), P(r["disclaimer"], "Heading4")]
    SimpleDocTemplate(path, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.5 * cm).build(story)
    return path
