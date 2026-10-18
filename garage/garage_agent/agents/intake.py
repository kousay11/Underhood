"""1 · Intake / Router Agent: checks which inputs are present, extracts the vehicle profile,
asks for missing information and decides which branches run."""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

from .. import knowledge, llm
from ..prompts import INTAKE_SYSTEM
from ..schemas import IntakeExtraction
from ..state import step
from ..texts import t


def _photo_ok(path):
    if not path or not Path(path).exists():
        return False, None
    try:
        from PIL import Image
        with Image.open(path) as im:
            im.verify()
        return True, None
    except Exception as e:
        return False, f"photo unreadable ({type(e).__name__})"


def _audio_ok(path):
    if not path or not Path(path).exists():
        return False, None
    if Path(path).stat().st_size < 1000:
        return False, "audio file too small"
    return True, None


def intake_node(state):
    t0 = time.time()
    inp = state["inputs"]
    text = (inp.get("text") or "").strip()
    veh = dict(inp.get("vehicle") or {})
    ui = inp.get("ui_language", "fr")
    errors, notes, used = [], [], False

    # fault codes: the field and anything typed in the message; malformed ones are reported, not used
    typed = [c.upper() for c in inp.get("dtc_codes") or []]
    invalid = [c for c in typed if not knowledge.DTC_RE.fullmatch(c)]
    dtcs = sorted(set(c for c in typed if c not in invalid) | set(knowledge.extract_dtcs(text)))
    if invalid:
        notes.append({"type": "invalid_dtc", "codes": invalid})

    # warning lights ticked in the app's light grid (known ids only)
    selected = [l for l in dict.fromkeys(inp.get("lights_selected") or []) if knowledge.light_by_id(l)]

    language = knowledge.detect_language(text, default=ui) if text else ui
    lights_mentioned, symptoms = [], ""

    # LLM extraction only when the form left vehicle fields empty and the message may contain them
    if text and (not veh.get("make") or not veh.get("model") or not veh.get("year")):
        data, err = llm.chat_json("intake", INTAKE_SYSTEM, json.dumps({"message": text}, ensure_ascii=False),
                                  IntakeExtraction)
        if data:
            used = True
            digits = re.sub(r"[ .,]", "", text)
            for k in ("make", "model", "year", "mileage"):
                v = data.get(k)
                if not v or veh.get(k) or str(v).strip().lower() in ("null", "none", "<make or null>", "<model or null>"):
                    continue
                if k in ("year", "mileage") and str(v) not in digits:
                    continue                    # numbers must be written in the message (small models copy examples)
                veh[k] = v
            if data.get("language_of_user") in ("fr", "en"):      # the app supports French and English only
                language = data["language_of_user"]
            lights_mentioned, symptoms = data.get("lights_mentioned", []), data.get("symptoms_summary", "")
        elif llm.available("intake"):
            errors.append(err)
    if text:                                   # deterministic catalog match fills what is still missing
        for k, v in knowledge.guess_vehicle_from_text(text).items():
            if not veh.get(k):
                veh[k] = v

    profile = knowledge.vehicle_profile(veh.get("make"), veh.get("model"), veh.get("year"),
                                        veh.get("mileage"), veh.get("fuel"))

    photo_ok, perr = _photo_ok(inp.get("photo_path"))
    audio_ok, aerr = _audio_ok(inp.get("audio_path"))
    errors += [e for e in (perr, aerr) if e]

    missing, questions = [], []
    for field, q in (("make", "q_make"), ("model", "q_model"), ("year", "q_year"), ("mileage", "q_mileage")):
        if not profile.get(field):
            missing.append(field)
            questions.append({"field": field, "text": t(q, ui), "required": field in ("make", "model")})
    nothing = not (text or photo_ok or audio_ok or dtcs or selected)
    if nothing:
        questions.insert(0, {"field": "input", "text": t("q_anything", ui), "required": True})
    blocking = nothing or (bool({"make", "model"} & set(missing)) and not inp.get("allow_incomplete"))

    if profile["make_key"] and profile["model_key"] and not profile["model_in_catalog"]:
        notes.append({"type": "no_manual", "text": t("note_no_manual", ui)})
    if profile["year_covered"] is False:
        notes.append({"type": "year_outside_manuals", "text": t("note_year", ui), "years": profile["manual_years"]})

    run = (["vision"] if photo_ok else []) + (["audio"] if audio_ok else []) + ["rag"]
    plan = {"run": run, "missing": missing, "questions": questions, "blocking": blocking, "notes": notes,
            "dtc_codes": dtcs, "lights_selected": selected, "lights_mentioned": lights_mentioned, "lights_text": knowledge.lights_in_text(text),
            "symptoms_summary": symptoms,
            "has_photo": photo_ok, "has_audio": audio_ok}
    return {"vehicle": profile, "language": language, "plan": plan, "errors": errors,
            "llm_used": {"intake": used}, "timings": {"intake": round(time.time() - t0, 2)},
            "progress": [step("intake", blocking=blocking, run=run)]}


def route_after_intake(state):
    if state["plan"]["blocking"]:
        return "ask_user"
    return ["vision", "audio"]


def ask_user_node(state):
    """Graph exit when required information is missing: the app shows plan.questions."""
    return {"progress": [step("ask_user", questions=len(state["plan"]["questions"]))]}
