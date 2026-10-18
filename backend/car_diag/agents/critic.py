"""4. Critic / Safety agent.

Two layers:
  a) LiquidAI d1-3B (decision model, no text generation): calibrated yes/no "is this claim supported
     by its cited passages?" for every hypothesis + an urgency triage over the observations.
     The judge is obtained from the model manager's critic handle (in-process d1 adapter, lexical
     fallback when d1 is unavailable) — the agent never loads or releases models itself (U-04).
  b) Hard rules in plain Python that d1 can only make stricter, never weaker:
       - red light            => urgency "stop" (stop driving)
       - unsupported claim    => flagged, confidence capped
       - low confidence       => diagnosis marked "uncertain"
"""
import json

from ..config import settings
from ..models import manager
from ..state import DiagState
from .diagnostic import observations

URGENCY_ORDER = ["monitor", "soon", "stop"]
ALWAYS_STOP_LIGHTS = {"Oil", "Overheat", "Brake", "Charge"}  # stop even if photographed as amber


def _judge():
    """The critic handle from the model manager: ready d1 judge, or the lexical fallback.
    (Eviction policy for the VLM ⊕ critic pair lives in the manager, in one place.)"""
    return manager.get("critic")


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
    flags, judge = [], _judge()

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

    red = [l for l in state.get("lights") or [] if l.colour == "red" or l.code in ALWAYS_STOP_LIGHTS]
    if red:
        urgency = "stop"
        flags.append("RED/critical warning light lit (" + ", ".join(l.name for l in red) +
                     ") => STOP DRIVING, switch off the engine as soon as it is safe.")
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
            "trace": [f"critic[{judge.kind}]: urgency={urgency}, flags={len(flags)}"]}
