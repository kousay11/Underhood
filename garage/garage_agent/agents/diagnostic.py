"""3 · Diagnostic Agent (RAG): combines perception outputs and symptoms with retrieved evidence.

query reformulation (handoff prompt) -> retrieve + rerank (retrieval API, filtered by make / model /
year) -> fault-code and light-rule lookups -> ranked hypotheses that cite their evidence ids:
S = manual excerpts, D = fault codes (OBDex), L = light rules, V = detected lights, A = engine sound."""
from __future__ import annotations

import json
import re
import time

from .. import knowledge, llm
from ..config import env, settings
from ..prompts import DIAGNOSE_SYSTEM, LANG_NAMES, rewrite_system
from ..rag_client import RagClient
from ..schemas import DiagnoseOut, RewriteOut
from ..state import step

EVIDENCE_CHARS = int(env("DIAG_EVIDENCE_CHARS", 1200))


# ------------------------------------------------------------------ query rewrite
def _rewrite_input(state):
    v, vis, aud = state["vehicle"], state.get("vision", {}), state.get("audio", {})
    veh = " ".join(str(x) for x in (v.get("make"), v.get("model"), v.get("year")) if x)
    lights = [f'{d["name_en"]} {d["colour"]} {d["confidence"]:.2f}' for d in vis.get("lights", [])]
    sound = (f'{aud["label"]} ({aud["p"]:.2f}, {aud["status"]})' if aud.get("label") else aud.get("status", "none"))
    ticked = [knowledge.light_name(l, "en") for l in state["plan"].get("lights_selected", [])]
    return {"message": state["inputs"].get("text", ""), "vehicle": veh, "vision_lights": lights,
            "lights_selected_by_driver": ticked,
            "audio": sound, "dtc_codes": state["plan"]["dtc_codes"],
            "lights_flashing": bool(state["inputs"].get("lights_flashing"))}


def _fallback_rewrite(state):
    vis, aud, text = state.get("vision", {}), state.get("audio", {}), state["inputs"].get("text", "")
    queries, types = [], set()
    for d in vis.get("lights", []):
        queries.append(f'{d["name_fr"]} allumé')
        types.add("warning_light")
    for lid in state["plan"].get("lights_selected", []):
        queries.append(f'{knowledge.light_name(lid, "fr")} allumé')
        types.add("warning_light")
    if aud.get("label") and not aud.get("normal"):
        queries.append(aud["meaning_fr"])
        types.add("breakdown")
    if text:
        queries.insert(0, text)
    f = knowledge.fold(text)
    if any(w in f for w in ("demarre", "start", "panne", "cale", "stall", "surchauffe", "overheat", "crev", "puncture")):
        types.add("breakdown")
    if any(w in f for w in ("huile", "oil", "pneu", "tyre", "tire", "pression", "vidange", "liquide", "fluid")):
        types.add("maintenance")
    if any(w in f for w in ("voyant", "temoin", "light")):
        types.add("warning_light")
    return {"queries": queries[:3] or ["voyant allumé tableau de bord"], "doc_types": sorted(types),
            "dtc_codes": [], "lights": [], "language_of_user": state.get("language", "fr")}


# ------------------------------------------------------------------ lights and their urgency
REASONS = {"red": {"fr": "témoin rouge allumé", "en": "red warning light on"},
           "flashing": {"fr": "témoin moteur clignotant : ratés graves possibles, risque pour le catalyseur",
                        "en": "flashing engine light: severe misfire possible, catalytic converter at risk"},
           "info": {"fr": "témoin d'information", "en": "informational light"},
           "amber": {"fr": "témoin orange", "en": "amber light"},
           "unknown": {"fr": "témoin non identifié", "en": "unidentified light"}}


def light_urgency(rule, colour, flashing=False):
    """Hard rule: red => stop (unless the light is informational), flashing engine light => stop,
    otherwise the light's own rule, otherwise the colour's. Returns (urgency, reason code)."""
    colour = knowledge.normalise_colour(colour)
    cr = knowledge.colour_rule(colour) if colour else None
    if rule:
        if rule.get("urgency") == "info":
            return "monitor", "info"
        if flashing and rule.get("flashing"):
            return rule["flashing"]["urgency"], "flashing"
        if colour == "red":
            return "stop", "red"
        return rule.get("urgency", "soon"), "rule"
    if cr:
        return knowledge.max_urgency(cr["urgency"]), "red" if colour == "red" else "amber" if colour == "amber" else "info"
    return "soon", "unknown"


def reason_text(code, rule, lang):
    if code == "rule":
        return knowledge.rule_text(rule, "why", lang)
    return REASONS.get(code, REASONS["unknown"]).get(lang) or REASONS[code]["en"]


def _light(light_id, name, name_en, colour, colour_source, source, confidence, rule, flashing):
    u, code = light_urgency(rule, colour, flashing and light_id == "engine_check")
    return {"light_id": light_id, "name": name, "name_en": name_en, "colour": colour, "colour_source": colour_source,
            "source": source, "confidence": confidence, "rule": rule, "urgency": u, "urgency_code": code,
            "urgency_reason": reason_text(code, rule, settings.mechanic_language)}


def _collect_lights(state, rewrite, rag, dropped):
    out, seen = [], set()
    flashing = bool(state["inputs"].get("lights_flashing"))
    for d in state.get("vision", {}).get("lights", []):
        rule = knowledge.light_by_id(d["light_id"])
        out.append(_light(d["light_id"], d["name_fr"], d["name_en"], d["colour"], d["colour_source"], "photo",
                          d["confidence"], rule, flashing))
        seen.add(d["light_id"])
    for lid in state["plan"].get("lights_selected", []):    # ticked by the driver in the app's light grid
        if lid in seen:
            continue
        seen.add(lid)
        rule = knowledge.light_by_id(lid)
        out.append(_light(lid, knowledge.light_name(lid, "fr"), knowledge.light_name(lid, "en"),
                          knowledge.normalise_colour(rule["usual_colour"]), "selected", "message", None, rule, flashing))
    for m in state["plan"].get("lights_text", []):          # named in the message (deterministic match)
        if m["light_id"] in seen:
            continue
        seen.add(m["light_id"])
        rule = knowledge.light_by_id(m["light_id"])
        colour = m["colour"] or knowledge.normalise_colour(rule["usual_colour"])
        out.append(_light(m["light_id"], knowledge.light_name(m["light_id"], "fr"), knowledge.light_name(m["light_id"], "en"),
                          colour, "text" if m["colour"] else "usual", "message", None, rule, flashing))
    texts = [(l["name"], l.get("colour"), l.get("flashing")) for l in rewrite.get("lights", [])]
    texts += [(n, None, False) for n in state["plan"].get("lights_mentioned", [])]
    message = knowledge.fold(state["inputs"].get("text", ""))
    for name, colour, fl in texts:
        rule = rag.light(name, colour).get("light")
        lid = rule["id"] if rule else knowledge.key(name)
        if lid in seen:
            continue
        # a light proposed by an LLM must be grounded in the driver's words (small models invent lights)
        local = knowledge.light_by_id(lid)
        words = (local or {}).get("keywords", []) + (local or {}).get("names", []) + [name]
        if not any(re.search(r"(?<![a-z0-9])" + re.escape(knowledge.fold(w)) + r"(?![a-z0-9])", message) for w in words):
            dropped.append(name)
            continue
        seen.add(lid)
        rule = knowledge.light_by_id(lid) or rule          # local copy carries the French wording
        explicit = knowledge.normalise_colour(colour)
        colour = explicit or (knowledge.normalise_colour(rule["usual_colour"]) if rule else None)
        out.append(_light(lid, knowledge.light_name(lid, "fr", name), knowledge.light_name(lid, "en", name), colour,
                          "text" if explicit else "usual", "message", None, rule, bool(fl or flashing)))
    return out


# ------------------------------------------------------------------ deterministic diagnosis (fallback)
_LEVEL = {"high": 2, "medium": 1, "low": 0}
COLOUR_FR = {"red": "rouge", "amber": "orange", "green": "vert", "blue": "bleu", "white": "blanc"}


def fallback_diagnosis(ev, mech_lang="fr"):
    hyps = []
    s_refs = [s["ref"] for s in ev["S"]]
    for L in ev["L"]:
        if L["urgency"] == "monitor":
            continue
        rule = L.get("rule") or {}
        v = [x["ref"] for x in ev["V"] if x["light_id"] == L["light_id"]]
        related = [s["ref"] for s in ev["S"] if "warning_light" in (s.get("doc_type") or [])][:2] or s_refs[:1]
        name = L["name"] if mech_lang == "fr" else L.get("name_en") or L["name"]
        colour = COLOUR_FR.get(L["colour"], L["colour"]) if mech_lang == "fr" else L["colour"]
        # the driver named the light and its colour, or ticked it in the app
        reported = L["source"] == "message" and L["colour_source"] in ("text", "selected")
        seen_by = []
        for x in ev["V"]:
            if x["light_id"] == L["light_id"]:
                seen_by.append(("détecté sur la photo" if mech_lang == "fr" else "detected on the photo") + f' ({x["confidence"]:.2f})')
        if L["source"] == "message":
            seen_by.append("signalé par le client" if mech_lang == "fr" else "reported by the client")
        if related:
            seen_by.append(("manuel" if mech_lang == "fr" else "manual") + " " + ", ".join(related))
        hyps.append({"cause": f'{name} ({colour or "?"}) : {knowledge.rule_text(rule, "why", mech_lang) or L["urgency_reason"]}',
                     "system": L["light_id"], "confidence": "medium" if v or reported else "low",
                     "evidence": v + [L["ref"]] + related, "reasoning": "; ".join(seen_by),
                     "checks": knowledge.rule_text(rule, "checks", mech_lang) or [], "parts": [],
                     "urgency": L["urgency"]})
    for D in ev["D"]:
        if not D.get("found"):
            continue
        for c in D.get("common_causes", [])[:2]:
            hyps.append({"cause": f'{D["code"]} — {c["cause"]}', "system": D.get("category") or "",
                         "confidence": "medium" if c.get("likelihood") == "high" else "low",
                         "evidence": [D["ref"]], "reasoning": D.get("title", ""),
                         "checks": [c["cause"]], "parts": []})
    A = ev["A"][0] if ev["A"] else None
    if A and not A.get("normal"):
        hyps.append({"cause": A["meaning_fr"] if mech_lang == "fr" else A["meaning_en"], "system": A.get("system", ""),
                     "confidence": "medium" if A["status"] == "confident" else "low", "evidence": [A["ref"]],
                     "reasoning": f'son classé {A["label"]} ({A["p"]:.2f})',
                     "checks": A["checks_fr"] if mech_lang == "fr" else A["checks_en"], "parts": []})
    # agreement between the sound and a detected light raises confidence
    if A and not A.get("normal"):
        lit = {L["light_id"] for L in ev["L"] if L["source"] == "photo"}
        for h in hyps:
            if h["system"] in lit and set(A.get("light_ids", [])) & {h["system"]}:
                h["confidence"] = "high"
                h["evidence"].append(A["ref"])
    hyps.sort(key=lambda h: (-_LEVEL[h["confidence"]], -knowledge.URGENCY_RANK.get(h.get("urgency", "soon"), 1)))
    urgency = knowledge.max_urgency(*[L["urgency"] for L in ev["L"]], A.get("urgency") if A else None)
    return {"hypotheses": hyps[:4], "urgency": urgency,
            "light_explanations": [{"light": L["name"], "meaning": (L.get("rule") or {}).get("why", "")}
                                   for L in ev["L"]], "summary": ""}


# ------------------------------------------------------------------ node
def _evidence_prompt(state, ev):
    v = state["vehicle"]
    pack = {
        "vehicle": {k: v.get(k) for k in ("make", "model", "year", "mileage", "fuel")},
        "driver_message": state["inputs"].get("text", ""),
        "V_detected_lights": [{k: x[k] for k in ("ref", "light_id", "name_en", "colour", "confidence")} for x in ev["V"]],
        "A_engine_sound": [{k: x.get(k) for k in ("ref", "label", "p", "status", "meaning_en", "context")} for x in ev["A"]],
        "D_fault_codes": [{k: x.get(k) for k in ("ref", "code", "title", "description", "common_causes", "symptoms")}
                          for x in ev["D"]],
        "L_light_rules": [{"ref": x["ref"], "light": x["name_en"], "colour": x["colour"], "urgency": x["urgency"],
                           "why": (x.get("rule") or {}).get("why"), "checks": (x.get("rule") or {}).get("checks")}
                          for x in ev["L"]],
        "S_manual_excerpts": [{"ref": s["ref"], "source": s["header"], "text": s["text"][:EVIDENCE_CHARS]}
                              for s in ev["S"]],
    }
    return json.dumps(pack, ensure_ascii=False)


def diagnostic_node(state):
    t0 = time.time()
    rag = RagClient()
    errors, used = [], {"rewrite": False, "diagnose": False}
    v, plan = state["vehicle"], state["plan"]
    mech_lang = settings.mechanic_language

    # 1. query reformulation
    rw, err = llm.chat_json("rewrite", rewrite_system(), json.dumps(_rewrite_input(state), ensure_ascii=False),
                            RewriteOut)
    if rw and rw["queries"]:
        used["rewrite"] = True
    else:
        if err and llm.available("rewrite"):
            errors.append(err)
        rw = _fallback_rewrite(state)
    if state.get("vision", {}).get("lights") and "warning_light" not in rw["doc_types"]:
        rw["doc_types"].append("warning_light")
    # never invent codes: keep only codes the user typed or wrote
    allowed = set(plan["dtc_codes"])
    dtc_codes = sorted(allowed | (set(c.upper() for c in rw.get("dtc_codes", [])) & allowed))

    # 2. retrieve + rerank, filtered by make / model / year (the API relaxes the filter if empty)
    query = state["inputs"].get("text") or "; ".join(rw["queries"])
    search = rag.search(query, rw["queries"], v.get("make"), v.get("model_input") or v.get("model"),
                        v.get("year"), rw["doc_types"])
    if search.get("error"):
        errors.append("retrieval: " + search["error"])

    # 3. structured lookups
    lang = "en"
    D = []
    for i, code in enumerate(dtc_codes, 1):
        rec = rag.dtc(code, lang)
        D.append(dict(rec, ref=f"D{i}"))
    dropped_lights = []
    lights = _collect_lights(state, rw, rag, dropped_lights)
    L = [dict(l, ref=f"L{i}") for i, l in enumerate(lights, 1)]
    V = [dict(d, ref=f"V{i}") for i, d in enumerate(state.get("vision", {}).get("lights", []), 1)]
    aud = state.get("audio", {})
    A = [dict(aud, ref="A1")] if aud.get("label") else []
    S = []
    for i, r in enumerate(search.get("results", []), 1):
        S.append({"ref": f"S{i}", "header": r.get("header") or "", "text": r.get("text") or "",
                  "citation": r.get("citation") or {}, "filter_level": r.get("filter_level"),
                  "rerank_score": r.get("rerank_score"), "score": r.get("score"), "doc_type": r.get("doc_type"),
                  "color": r.get("color")})
    ev = {"S": S, "D": D, "L": L, "V": V, "A": A}

    # 4. hypotheses
    diag = None
    if S or D or L or A:
        sys = DIAGNOSE_SYSTEM.format(mech_lang=LANG_NAMES.get(mech_lang, "French"))
        diag, err = llm.chat_json("diagnose", sys, _evidence_prompt(state, ev), DiagnoseOut)
        if diag:
            used["diagnose"] = True
        elif err and llm.available("diagnose"):
            errors.append(err)
    if not diag or not diag["hypotheses"]:
        fb = fallback_diagnosis(ev, mech_lang)
        if diag and not diag["hypotheses"]:
            fb["summary"] = diag.get("summary", "")
        diag = dict(fb, fallback=True)
        used["diagnose"] = False

    retrieval = {"rewrite": rw, "query": query, "filter_used": search.get("filter_used"),
                 "vehicle_filter": search.get("vehicle"), "rerank_applied": search.get("rerank_applied"),
                 "expansion_terms": search.get("expansion_terms"), "search_ms": search.get("ms"),
                 "search_error": search.get("error"), "dtc_codes": dtc_codes, "evidence": ev,
                 "ungrounded_lights_dropped": dropped_lights}
    return {"retrieval": retrieval, "diagnosis": diag, "errors": errors, "llm_used": used,
            "timings": {"diagnostic": round(time.time() - t0, 2)},
            "progress": [step("diagnostic", evidence=len(S), hypotheses=len(diag["hypotheses"]),
                              filter_used=search.get("filter_used"))]}
