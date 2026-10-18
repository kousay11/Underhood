"""4. Critic / Safety agent.

Two layers:
  a) LiquidAI d1-3B (decision model, no text generation): calibrated yes/no "is this claim supported
     by its cited passages?" for every hypothesis + an urgency triage over the observations.
     The judge is obtained from the model manager's critic handle (in-process d1 adapter, lexical
     fallback when d1 is unavailable) — the agent never loads or releases models itself (U-04).
  b) Hard rules that d1 can only make stricter, never weaker:
       - corpus light rules   => per-light urgency floor from the retrieval service's /light
                                 (knowledge/warning_light_rules.json, single knowledge source for
                                 light semantics); offline red/critical hard rule when the service
                                 is unreachable
       - unsupported claim    => flagged, confidence capped
       - low confidence       => diagnosis marked "uncertain"
"""
import json

from ..config import settings
from ..models import manager
from ..retrieval import light as light_lookup
from ..state import DiagState
from .diagnostic import observations

URGENCY_ORDER = ["monitor", "soon", "stop"]
ALWAYS_STOP_LIGHTS = {"Oil", "Overheat", "Brake", "Charge"}  # offline floor: stop even if amber
CORPUS_URGENCY = {"info": "monitor", "soon": "soon", "stop": "stop"}  # /light scale -> critic scale


def _sev(u: str) -> int:
    """Severity rank in URGENCY_ORDER (higher = more urgent); unknown -> 0."""
    return URGENCY_ORDER.index(u) if u in URGENCY_ORDER else 0


def _rule_sev(rule) -> int:
    """Severity of one /light rule entry (a corpus light rule or colour rule); unknown -> 0."""
    u = (rule or {}).get("urgency")
    return _sev(CORPUS_URGENCY.get(u, "monitor") if isinstance(u, str) else "monitor")


SUPPORT_Q = {"type": "noul",
             "instructions": "Do the evidence passages support the claimed cause for these observations?",
             "criteria": {"true": "The passages explicitly link these symptoms/lights/codes to this cause",
                          "false": "The passages do not mention this cause, or contradict it"}}
URGENCY_Q = {"type": "choice",
             "instructions": "How urgently should the driver act, given these car observations?",
             "criteria": {"stop": "Stop driving now: risk of engine damage, brake or safety failure",
                          "soon": "Drive gently to a garage within days",
                          "monitor": "No immediate risk; watch and check at next service"}}


def critic_node(state: DiagState) -> dict:
    hyps = [h.model_copy() for h in state.get("hypotheses") or []]
    ev = {e.id: e for e in state.get("evidence") or []}
    obs = observations(state)
    # The critic handle from the model manager: ready d1 judge, or the lexical fallback
    # (eviction policy for the VLM ⊕ critic pair lives in the manager, in one place).
    flags, judge = [], manager.get("critic")

    # ---- a) d1 decisions (one packed batch: one support question per hypothesis + urgency).
    # The handle speaks .batch() whether it is the d1 judge or the lexical fallback.
    reqs = []
    for h in hyps:
        st = {"observations": obs, "claimed_cause": h.cause, "rationale": h.rationale,
              "evidence": [ev[i].text for i in h.source_ids if i in ev]}
        reqs.append((json.dumps(st, ensure_ascii=False), {"supported": SUPPORT_Q}))
    reqs.append((obs, {"urgency": URGENCY_Q}))

    answers = judge.batch(reqs)
    support = [a["supported"]["noul"] for a in answers[:-1]]
    urg_ans = answers[-1]["urgency"]
    urgency, urg_p = urg_ans["choice"], urg_ans.get("probabilities", {})

    # ---- b) hard rules
    for h, p in zip(hyps, support):
        h.support_score = round(float(p), 3)
        h.supported = bool(h.source_ids) and p >= settings.support_min
        if not h.supported:
            h.confidence = min(h.confidence, 0.35)
            flags.append(f"Unsupported claim (no matching source): '{h.cause}'")
    hyps.sort(key=lambda h: -h.confidence)

    # ---- light urgency floor (escalation only, never relaxes):
    # 1) the offline hard rule ALWAYS applies — safety never depends on the service:
    #    a red light or a critical light -> stop.
    # 2) the corpus light rules via the retrieval service's /light (single knowledge
    #    source for light semantics, knowledge/warning_light_rules.json) can only raise
    #    the floor further; CRITICAL flags carry the corpus 'why'. (Some YOLO names match
    #    no corpus alias — e.g. "Braking System Issue" vs the "brake" alias — which is
    #    why the offline floor is unconditional and not replaced by the corpus.)
    lights = state.get("lights") or []
    err, floor = [], "monitor"
    red = [l for l in lights if l.colour == "red" or l.code in ALWAYS_STOP_LIGHTS]
    if red:
        floor = "stop"
        flags.append("RED/critical warning light lit (" + ", ".join(l.name for l in red) +
                     ") => STOP DRIVING, switch off the engine as soon as it is safe.")
    try:
        for l in lights:
            r = light_lookup(name=l.name, colour=None if l.colour == "unknown" else l.colour)
            sev = max(_rule_sev(r.get("light")), _rule_sev(r.get("colour_rule")))
            if sev > _sev(floor):
                floor = URGENCY_ORDER[sev]
            if sev == _sev("stop") and not (l.colour == "red" or l.code in ALWAYS_STOP_LIGHTS):
                why = (r.get("light") or {}).get("why")
                flags.append(f"CRITICAL warning light: {l.name} ({l.colour})"
                             + (f" - {why}" if why else "")
                             + " => STOP DRIVING, switch off the engine as soon as it is safe.")
    except Exception as e:
        err.append(f"light rules unavailable: {e}")      # the offline floor above already applies
    if _sev(floor) > _sev(urgency):
        urgency = floor
    if urg_p.get("stop", 0) >= 0.35 and urgency != "stop":          # calibrated prob: err on the safe side
        urgency = "soon" if urgency == "monitor" else urgency

    a = state.get("audio")
    weak = []
    if not hyps or hyps[0].confidence < settings.low_conf:
        weak.append("no hypothesis reaches the confidence threshold")
    if a and a.confidence < settings.audio_min_conf:
        weak.append(f"sound classifier unsure ({a.label} {a.confidence:.0%})")
    if any(l.confidence < 0.4 for l in state.get("lights") or []):
        weak.append("some warning lights detected with low confidence")
    if state.get("errors"):
        weak.append("some inputs could not be analysed")
    if weak:
        uncertainty = "UNCERTAIN: " + "; ".join(weak) + ". A physical inspection is required."
        if urgency == "monitor":
            urgency = "soon"            # never tell an uncertain driver everything is fine
    else:
        uncertainty = (f"Probable: top hypothesis at {hyps[0].confidence:.0%}, supported by "
                       f"{len(hyps[0].source_ids)} source(s). Still to be confirmed by a mechanic.")

    return {"hypotheses": hyps, "urgency": urgency, "safety_flags": flags, "uncertainty": uncertainty,
            "errors": err,
            "trace": [f"critic[{judge.kind}]: urgency={urgency}, flags={len(flags)}"
                      + (f", light_floor={floor}" if lights else "")]}
