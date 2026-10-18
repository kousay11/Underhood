"""4 · Critic / Safety Agent: verifies claims against sources and enforces hard safety rules.

Hard rules (code, always applied, whatever the models say):
  - red warning light => stop driving; flashing engine light => stop
  - a hypothesis must cite existing evidence, otherwise it is removed
  - fault codes the user did not give are never kept
  - uncertain engine sound => hypotheses resting on it stay "low"
  - manual found only after relaxing the vehicle filter => lower confidence
  - nothing above "low" => overall status "uncertain"
Model checks (LiquidAI/d1-3B through decision.py): is each hypothesis supported by its evidence,
how urgent is the situation (may only RAISE urgency), and are the detected lights really lit (photo)."""
from __future__ import annotations

import re
import time

from .. import decision, knowledge
from ..config import settings
from ..state import step

LEVELS = ["low", "medium", "high"]
STRICT = "make+model+year"


def _down(level, n=1):
    return LEVELS[max(0, LEVELS.index(level) - n)]


def _cap(level, cap):
    return LEVELS[min(LEVELS.index(level), LEVELS.index(cap))]


def _evidence_text(ev, ref):
    kind = ref[0]
    item = next((x for x in ev.get(kind, []) if x["ref"] == ref), None)
    if item is None:
        return None
    if kind == "S":
        return f'[{ref}] {item["header"]}: {item["text"][:700]}'
    if kind == "D":
        causes = ", ".join(c["cause"] for c in item.get("common_causes", [])[:4])
        return f'[{ref}] {item["code"]} {item.get("title", "")}. Common causes: {causes}'
    if kind == "L":
        return f'[{ref}] {item["name_en"]} ({item["colour"]}): {(item.get("rule") or {}).get("why", "")}'
    if kind == "V":
        return f'[{ref}] Detected on the photo: {item["name_en"]}, {item["colour"]}, confidence {item["confidence"]:.2f}'
    if kind == "A":
        return f'[{ref}] Engine sound classified as {item["label"]} (p={item["p"]:.2f}, {item["status"]}): {item.get("meaning_en")}'
    return None


def _support_question():
    return {"type": "noul", "instructions": "Do the evidence passages support this hypothesis as a likely cause "
            "of the reported car problem? Answer yes only if the evidence actually points to it."}


def _urgency_question():
    return {"type": "choice", "instructions": "How urgently must the driver act, given this information?",
            "criteria": {"stop": "Stop driving now: risk of engine damage or loss of control",
                         "soon": "Drive carefully and have the car checked within days",
                         "monitor": "No immediate risk; keep an eye on it"}}


def critic_node(state):
    t0 = time.time()
    diag, ret = state["diagnosis"], state["retrieval"]
    ev = ret["evidence"]
    flags, edits = [], []
    ids = {x["ref"] for k in ev for x in ev[k]}
    allowed_codes = set(ret.get("dtc_codes", []))
    audio = state.get("audio", {})
    audio_uncertain = audio.get("label") and (audio.get("status") != "confident" or audio.get("flags"))

    # ---- 1. evidence and fault-code checks
    hyps = []
    for h in diag.get("hypotheses", []):
        h = dict(h)
        valid = [e for e in h.get("evidence", []) if e in ids]
        if len(valid) < len(h.get("evidence", [])):
            edits.append(f'removed unknown evidence ids from "{h["cause"][:60]}"')
        h["evidence"] = list(dict.fromkeys(valid))
        if not h["evidence"]:
            edits.append(f'removed unsupported hypothesis "{h["cause"][:60]}"')
            continue
        if re.search(r"[<>|]|^\s*\.{3}\s*$", h.get("cause", "")) or len(h.get("cause", "").strip()) < 4:
            edits.append(f'removed malformed hypothesis "{h["cause"][:60]}"')     # copied schema placeholder
            continue
        for fld in ("cause", "reasoning"):
            for code in set(knowledge.extract_dtcs(h.get(fld, ""))) - allowed_codes:
                h[fld] = re.sub(code, "[code non fourni]", h[fld], flags=re.I)
                flags.append(f"invented_dtc_removed:{code}")
        h["llm_confidence"] = h.get("confidence", "low")
        hyps.append(h)
    from .diagnostic import fallback_diagnosis
    if not hyps and diag.get("hypotheses") and not diag.get("fallback"):
        # every LLM hypothesis failed the checks
        hyps = [dict(h, llm_confidence=h["confidence"]) for h in fallback_diagnosis(ev, settings.mechanic_language)["hypotheses"]]
        edits.append("all model hypotheses rejected: replaced by rule-based hypotheses")

    # completeness: a lit stop / soon light (photo or driver's words) is never left unexplained
    def light_of(ref):
        item = next((x for k in ("L", "V") for x in ev[k] if x["ref"] == ref), None)
        return item["light_id"] if item else None
    covered = {light_of(e) for h in hyps for e in h["evidence"] if e[0] in "LV"}
    rule_hyps = {h["system"]: h for h in fallback_diagnosis(ev, settings.mechanic_language)["hypotheses"]}
    for L in sorted(ev["L"], key=lambda l: -knowledge.URGENCY_RANK.get(l["urgency"], 1)):
        if L["urgency"] in ("stop", "soon") and L["light_id"] not in covered and L["light_id"] in rule_hyps:
            hyps.append(dict(rule_hyps[L["light_id"]], llm_confidence=rule_hyps[L["light_id"]]["confidence"]))
            covered.add(L["light_id"])
            edits.append(f'added rule-based hypothesis for the uncovered {L["urgency"]} light {L["light_id"]}')

    # ---- 2. confidence caps from the evidence quality
    s_level = {s["ref"]: s.get("filter_level") for s in ev["S"]}
    for h in hyps:
        kinds = {e[0] for e in h["evidence"]}
        if kinds <= {"A", "L"} and "A" in kinds and audio_uncertain:
            h["confidence"] = "low"
            h.setdefault("notes", []).append("engine sound uncertain")
        s_refs = [e for e in h["evidence"] if e[0] == "S"]
        if s_refs and kinds <= {"S", "L"}:
            levels = {s_level.get(e) for e in s_refs}
            if STRICT not in levels:
                n = 1 if levels & {"make+model"} else 2
                h["confidence"] = _down(h["confidence"], n)
                h.setdefault("notes", []).append("manual excerpts not specific to this vehicle/year")
    if ret.get("filter_used") and ret["filter_used"] != STRICT:
        flags.append(f'vehicle_filter_relaxed:{ret["filter_used"]}')
    if ret.get("search_error"):
        flags.append("manual_search_unavailable")
    if state["vehicle"].get("make_key") and not state["vehicle"].get("model_in_catalog"):
        flags.append("manual_not_available_for_model")

    # ---- 3. d1-3B decisions
    vehicle = " ".join(str(x) for x in (state["vehicle"].get(k) for k in ("make", "model", "year")) if x)
    requests, kinds = [], []
    for h in hyps[:6]:
        st = {"vehicle": vehicle, "driver_message": state["inputs"].get("text", ""),
              "hypothesis": f'{h["cause"]}. {h.get("reasoning", "")}',
              "evidence": [t for t in (_evidence_text(ev, e) for e in h["evidence"]) if t]}
        requests.append((st, {"supported": _support_question()}, None))
        kinds.append(("support", h))
    overall = {"vehicle": vehicle, "driver_message": state["inputs"].get("text", ""),
               "lights": [f'{l["name_en"]} ({l["colour"]})' for l in ev["L"]],
               "engine_sound": audio.get("label"), "hypotheses": [h["cause"] for h in hyps[:4]]}
    requests.append((overall, {"urgency": _urgency_question()}, None))
    kinds.append(("urgency", None))
    photo = state.get("vision", {}).get("photo_path")
    if photo and decision.supports_images():
        for v in ev["V"]:
            q = {"lit": {"type": "noul", "instructions": f'Is the {v["name_en"]} lit on this car dashboard photo?'}}
            requests.append((None, q, [photo]))
            kinds.append(("vision", v))
    answers, backend, backend_errors = decision.ask_batch(requests)
    decisions = {"backend": backend, "errors": backend_errors, "support": [], "urgency": None, "vision": []}
    if backend == "off":
        flags.append("decision_model_unavailable")
    d1_urgency = None
    if answers:
        for (kind, obj), ans in zip(kinds, answers):
            if kind == "support":
                p = decision.p_yes(ans.get("supported"))
                obj["support"] = round(p, 3) if p is not None else None
                decisions["support"].append({"cause": obj["cause"][:80], "p_yes": obj["support"]})
                if p is not None:
                    lvl = "high" if p >= 0.75 else "medium" if p >= 0.45 else "low"
                    if p < settings.support_min:
                        obj.setdefault("notes", []).append("weakly supported by its evidence")
                    obj["confidence"] = _cap(obj["confidence"], lvl)
            elif kind == "urgency":
                a = ans.get("urgency") or {}
                decisions["urgency"] = {"choice": a.get("choice"), "confidence": a.get("confidence")}
                if a.get("choice") and (a.get("confidence") or 0) >= 0.7:
                    d1_urgency = a["choice"]
            elif kind == "vision":
                p = decision.p_yes(ans.get("lit"))
                decisions["vision"].append({"light_id": obj["light_id"], "p_lit": p})
                if p is not None and p < settings.vision_confirm_min:
                    flags.append(f'light_not_confirmed:{obj["light_id"]}')

    # ---- 4. urgency: hard-rule floor, then the models may only raise it (one level at most for d1)
    floor_reasons = [f'{l["name"]}: {l["urgency_reason"]}' for l in ev["L"] if l["urgency"] == "stop"]
    floor = knowledge.max_urgency(*[l["urgency"] for l in ev["L"]],
                                  audio.get("urgency") if audio.get("status") == "confident" and not audio.get("normal") else None)
    urgency = knowledge.max_urgency(floor, diag.get("urgency"))
    if d1_urgency and knowledge.URGENCY_RANK[d1_urgency] > knowledge.URGENCY_RANK[urgency]:
        urgency = LEVELS_U[min(knowledge.URGENCY_RANK[urgency] + 1, 2)]
        edits.append(f"urgency raised by the decision model to {urgency}")
    if urgency != diag.get("urgency"):
        edits.append(f'urgency set to {urgency} (diagnosis said {diag.get("urgency")})')

    # rank: confidence, then danger (urgency of the lights a hypothesis rests on), then model support
    l_urg = {l["ref"]: l["urgency"] for l in ev["L"]}
    v_urg = {v["ref"]: next((l["urgency"] for l in ev["L"] if l["light_id"] == v["light_id"]), "soon") for v in ev["V"]}
    for h in hyps:
        h["urgency"] = knowledge.max_urgency(*[l_urg.get(e) or v_urg.get(e) for e in h["evidence"]]) \
            if any(e[0] in "LV" for e in h["evidence"]) else h.get("urgency")
    hyps.sort(key=lambda h: (-LEVELS.index(h["confidence"]), -knowledge.URGENCY_RANK.get(h.get("urgency") or "soon", 1),
                             -(h.get("support") or 0)))
    for i, h in enumerate(hyps, 1):
        h["rank"] = i
    if any(h["confidence"] != h["llm_confidence"] for h in hyps):
        edits.append("confidence adjusted on some hypotheses")
    best = hyps[0]["confidence"] if hyps else "low"
    status = "uncertain" if best == "low" else ("corrected" if edits or flags else "verified")
    critic = {"status": status, "overall_confidence": best, "urgency": urgency, "urgency_floor": floor,
              "urgency_reasons": floor_reasons, "hypotheses": hyps, "flags": sorted(set(flags)), "edits": edits,
              "decisions": decisions}
    return {"critic": critic, "timings": {"critic": round(time.time() - t0, 2)},
            "llm_used": {"critic": backend == "llm"},
            "progress": [step("critic", status=status, urgency=urgency, decision_backend=backend)]}


LEVELS_U = ["monitor", "soon", "stop"]
