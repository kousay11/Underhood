"""5 · Writer Agent: a plain message for the client and a work order for the mechanic.

Two registers from one structured record: the client wording comes from the LLM (template fallback),
in the user's language; the work order is assembled deterministically from the Critic's output and
rendered to PDF with the annotated photo embedded and the engine recording attached."""
from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path

from .. import decision, knowledge, llm
from ..config import settings
from ..prompts import LANG_NAMES, WRITER_SYSTEM
from ..report_pdf import render_work_order
from ..schemas import ClientMessage
from ..state import step
from ..texts import colour_name, reply_language, t


def _uncertainty(critic, lang):
    base = t({"high": "unc_high", "medium": "unc_medium"}.get(critic["overall_confidence"], "unc_low"), lang)
    extra = []
    flags = " ".join(critic.get("flags", []))
    if "vehicle_filter_relaxed" in flags:
        extra.append(t("unc_no_exact_manual", lang))
    if "manual_search_unavailable" in flags:
        extra.append(t("unc_search_down", lang))
    return base + (" (" + "; ".join(extra) + ")" if extra else "")


def _light_name(l, lang):
    return l["name"] if lang == "fr" else l.get("name_en") or l["name"]


def fallback_client(state, lang):
    c, ev = state["critic"], state["retrieval"]["evidence"]
    hyps = c["hypotheses"]
    head = t("headline_one", lang, cause=hyps[0]["cause"].rstrip(". ")) if hyps else t("headline_none", lang)
    lights = []
    for l in ev["L"]:
        msg = {"stop": t("stop_message", lang), "soon": t("soon_message", lang)}.get(l["urgency"], t("monitor_message", lang))
        why = knowledge.rule_text(l.get("rule"), "why", lang) if lang in ("fr", "en") else ""
        lights.append({"light": f'{_light_name(l, lang)} ({colour_name(l["colour"], lang)})', "meaning": why or msg})
    todo = []
    ids = {l["light_id"] for l in ev["L"]} | {state.get("audio", {}).get("system", "")}
    if "oil_pressure" in ids or "lubrication" in ids:
        todo.append(t("todo_oil", lang))
    if "coolant_temperature" in ids:
        todo.append(t("todo_coolant", lang))
    todo.append(t("todo_mechanic", lang))
    return {"headline": head, "urgency_text": "", "lights": lights,
            "likely_causes": [h["cause"] for h in hyps[:3]], "what_to_do": todo, "uncertainty": ""}


def _checks_first(c, ev, lang):
    out = []
    for h in c["hypotheses"][:3]:
        out += h.get("checks", [])
    for l in ev["L"]:
        out += knowledge.rule_text(l.get("rule"), "checks", lang) or []
    for a in ev["A"]:
        if not a.get("normal"):
            out += a.get("checks_fr" if lang == "fr" else "checks_en", [])
    seen, res = set(), []
    for x in out:
        k = x.strip().lower()
        if k and k not in seen:
            seen.add(k)
            res.append(x.strip())
    return res[:10]


def build_work_order(state):
    lang = settings.mechanic_language
    c, ret, v = state["critic"], state["retrieval"], state["vehicle"]
    ev = ret["evidence"]
    vis, aud, inp = state.get("vision", {}), state.get("audio", {}), state["inputs"]
    hours, cost = [], []
    for d in ev["D"]:
        rep = d.get("repair") or {}
        if rep.get("estimated_hours"):
            hours.append(rep["estimated_hours"])
        if rep.get("estimated_cost_eur"):
            cost.append(rep["estimated_cost_eur"])
    parts = []
    for h in c["hypotheses"][:3]:
        parts += [p for p in h.get("parts", []) if p not in parts]
    cited = {e for h in c["hypotheses"] for e in h["evidence"]}
    sources = [{"ref": s["ref"], "title": s["header"], "make": s["citation"].get("make"),
                "model": s["citation"].get("model"), "page": s["citation"].get("page"),
                "url": s["citation"].get("source_url"), "file": s["citation"].get("file"),
                "filter_level": s.get("filter_level"), "cited": s["ref"] in cited} for s in ev["S"]]
    unc = _uncertainty(c, lang)
    return {
        "id": state["request_id"], "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "language": lang,
        "vehicle": {k: v.get(k) for k in ("make", "model", "year", "mileage", "fuel")},
        "reported": {"message": inp.get("text", ""), "dtc_codes": ret.get("dtc_codes", []),
                     "audio_context": inp.get("audio_context"), "lights_flashing": inp.get("lights_flashing")},
        "urgency": {"level": c["urgency"], "label": t("urgency_" + c["urgency"], lang), "reasons": c["urgency_reasons"]},
        "perception": {
            "lights": [{"ref": x["ref"], "light_id": x["light_id"], "name": x["name_fr"] if lang == "fr" else x["name_en"],
                        "colour": x["colour"], "colour_source": x["colour_source"], "confidence": x["confidence"]}
                       for x in ev["V"]],
            "lights_from_message": [{"ref": l["ref"], "name": l["name"], "colour": l["colour"]} for l in ev["L"]
                                    if l["source"] == "message"],
            "audio": {k: aud.get(k) for k in ("status", "label", "p", "top", "context", "flags", "reason")}
                     | {"meaning": aud.get("meaning_fr" if lang == "fr" else "meaning_en")},
        },
        "hypotheses": [{k: h.get(k) for k in ("rank", "cause", "system", "confidence", "support", "evidence",
                                              "reasoning", "checks", "parts", "notes")} for h in c["hypotheses"]],
        "dtc": [{"code": d["code"], "found": d.get("found"), "title": d.get("title"), "family": d.get("family"),
                 "related_codes": d.get("related_codes", [])[:8], "repair": d.get("repair"),
                 "ref": d["ref"]} for d in ev["D"]],
        "checks_first": _checks_first(c, ev, lang),
        "parts_and_labour": {"parts": parts[:10],
                             "labour_hours": [min(h[0] for h in hours), max(h[1] for h in hours)] if hours else None,
                             "cost_eur": [min(x[0] for x in cost), max(x[1] for x in cost)] if cost else None,
                             "basis": "OBDex generic estimates per fault code (not vehicle-specific)" if hours else None},
        "sources": sources,
        "attachments": {"photo": Path(vis["annotated_path"]).name if vis.get("annotated_path") else None,
                        "audio": Path(inp["audio_path"]).name if inp.get("audio_path") else None},
        "critic": {"status": c["status"], "flags": c["flags"], "edits": c["edits"],
                   "decision_backend": c["decisions"]["backend"]},
        "uncertainty": unc,
        "disclaimer": t("disclaimer", lang),
    }


_DRIVE = re.compile(r"\b(d[ée]marr|red[ée]marr|roul|condui|reprend|continu|drive|driving|restart|start|keep going)", re.I)
_NEG = re.compile(r"\b(ne|pas|jamais|n['’]|don['’]?t|do not|never|not|avoid|[ée]vit)", re.I)
_DOUBT = re.compile(r"faux (positif|signal|t[ée]moin|voyant|contact)|fausse alerte|false (positive|alarm|signal|warning)|"
                    r"spurious|ignorer le (voyant|t[ée]moin)|ignore the (light|warning)", re.I)


def _guard_client(client, facts, urgency, lang, state):
    """Deterministic + decision-model checks on the LLM's client wording. Returns (client, notes)."""
    notes = []
    if urgency == "stop":                    # never suggest driving or restarting when the verdict is stop
        def unsafe(x):
            return bool(_DRIVE.search(x)) and not _NEG.search(x)
        kept = [x for x in client.get("what_to_do", []) if not unsafe(x)]
        if len(kept) < len(client.get("what_to_do", [])) or unsafe(client.get("urgency_text", "")):
            notes.append("removed driving / restarting advice contradicting stop")
        client["what_to_do"] = kept
        if unsafe(client.get("urgency_text", "")):
            client["urgency_text"] = ""
        # never tell the driver a warning light may be a false alarm (detection doubt is for the mechanic)
        causes = [x for x in client.get("likely_causes", []) if not _DOUBT.search(x)]
        if len(causes) < len(client.get("likely_causes", [])) or _DOUBT.search(client.get("uncertainty", "")):
            notes.append("removed 'false alarm' wording under stop")
        client["likely_causes"] = causes
        if _DOUBT.search(client.get("uncertainty", "")):
            client["uncertainty"] = _uncertainty(state["critic"], lang)
    msg = {k: client.get(k) for k in ("headline", "urgency_text", "likely_causes", "what_to_do")}
    q = {"faithful": {"type": "noul", "instructions": "Does the MESSAGE state only causes and facts that appear in the "
                      "FACTS (no new causes, no new parts, no new lights)?"},
         "safe": {"type": "noul", "instructions": "Is the MESSAGE's advice consistent with the urgency in the FACTS "
                  "(it never suggests driving on or restarting the car when the urgency is stop)?"}}
    answers, backend, _ = decision.ask_batch([({"FACTS": facts, "MESSAGE": msg}, q, None)])
    if answers:
        pf, ps = decision.p_yes(answers[0].get("faithful")), decision.p_yes(answers[0].get("safe"))
        notes.append(f"client message check ({backend}): faithful={pf if pf is None else round(pf, 2)}, "
                     f"safe={ps if ps is None else round(ps, 2)}")
        if (pf is not None and pf < 0.5) or (ps is not None and ps < 0.5):
            fb = fallback_client(state, lang)
            client.update(likely_causes=fb["likely_causes"], what_to_do=fb["what_to_do"])
            if ps is not None and ps < 0.5:
                client["urgency_text"] = ""
            notes.append("client causes / advice replaced by the verified wording")
    if not client.get("what_to_do"):
        client["what_to_do"] = fallback_client(state, lang)["what_to_do"]
    return client, notes


def writer_node(state):
    t0 = time.time()
    c = state["critic"]
    lang = reply_language(state.get("language"), state["inputs"].get("ui_language"))
    ev = state["retrieval"]["evidence"]
    facts = {"urgency": c["urgency"], "urgency_reasons": c["urgency_reasons"],
             "overall_confidence": c["overall_confidence"],
             "lights": [{"name": _light_name(l, lang), "colour": l["colour"], "urgency": l["urgency"],
                         "why": (l.get("rule") or {}).get("why")} for l in ev["L"]],
             "hypotheses": [{"cause": h["cause"], "confidence": h["confidence"]} for h in c["hypotheses"][:3]],
             "engine_sound": state.get("audio", {}).get("meaning_en"),
             "driver_message": state["inputs"].get("text", "")}
    data, err = llm.chat_json("writer", WRITER_SYSTEM.format(lang=LANG_NAMES.get(lang, "French")),
                              json.dumps(facts, ensure_ascii=False), ClientMessage)
    errors = [err] if err and llm.available("writer") else []
    llm_written = bool(data and data.get("headline"))
    client = data if llm_written else fallback_client(state, lang)
    checks = []
    if llm_written:
        client, checks = _guard_client(client, facts, c["urgency"], lang, state)
    client["checks"] = checks
    # the safety wording is never left to the model
    client["urgency"] = c["urgency"]
    client["urgency_label"] = t("urgency_" + c["urgency"], lang)
    client["safety_message"] = t(c["urgency"] + "_message", lang)
    client["uncertainty"] = client.get("uncertainty") or _uncertainty(c, lang)
    client["disclaimer"] = t("disclaimer", lang)
    client["language"] = lang
    client["confidence"] = c["overall_confidence"]

    work_order = build_work_order(state)
    wd = Path(state["workdir"])
    (wd / "work_order.json").write_text(json.dumps(work_order, ensure_ascii=False, indent=1), encoding="utf-8")
    pdf_path, pdf_err = None, None
    try:
        pdf_path = render_work_order(work_order, wd / "work_order.pdf",
                                     photo=state.get("vision", {}).get("annotated_path"),
                                     audio=state["inputs"].get("audio_path"))
    except Exception as e:
        pdf_err = f"pdf: {type(e).__name__}: {str(e)[:200]}"
    report = {"client": client, "work_order": work_order, "pdf_path": pdf_path}
    return {"report": report, "errors": errors + ([pdf_err] if pdf_err else []),
            "llm_used": {"writer": llm_written},
            "timings": {"writer": round(time.time() - t0, 2)},
            "progress": [step("writer", pdf=bool(pdf_path))]}
