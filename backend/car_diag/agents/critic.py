"""4. Critic / Safety agent.

Two layers:
  a) LiquidAI d1-3B (decision model, no text generation): calibrated yes/no "is this claim supported
     by its cited passages?" for every hypothesis + an urgency triage over the observations.
  b) Hard rules in plain Python that d1 can only make stricter, never weaker:
       - red light            => urgency "stop" (stop driving)
       - unsupported claim    => flagged, confidence capped
       - low confidence       => diagnosis marked "uncertain"
"""
import json
import re
from functools import lru_cache

from ..config import settings
from ..state import DiagState
from .diagnostic import observations

URGENCY_ORDER = ["monitor", "soon", "stop"]
ALWAYS_STOP_LIGHTS = {"Oil", "Overheat", "Brake", "Charge"}  # stop even if photographed as amber


class D1Judge:
    def __init__(self, name: str, device: str = "auto"):
        import torch
        from transformers import AutoModel
        if device == "auto":
            device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
        dtype = torch.float32 if device == "cpu" else torch.bfloat16
        self.model = AutoModel.from_pretrained(name, trust_remote_code=True, dtype=dtype).to(device).eval()

    def batch(self, requests):
        """requests: [(state, {name: question})] -> list of answer dicts."""
        return [r["answers"] for r in self.model.system_one_batch(requests)]


@lru_cache
def _judge():
    try:
        return D1Judge(settings.critic_model, settings.critic_device)
    except Exception as e:                      # keeps the pipeline usable on machines without it
        print(f"[critic] d1 unavailable ({e}); using lexical fallback")
        return None


def _lexical_support(claim: str, passages: list[str]) -> float:
    """Fallback: share of the claim's content words found in the cited passages."""
    words = {w for w in re.findall(r"[a-zA-Z]{4,}", claim.lower())}
    if not words or not passages:
        return 0.0
    ev = " ".join(passages).lower()
    return sum(w in ev for w in words) / len(words)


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

    # ---- a) d1 decisions (one packed batch: one support question per hypothesis + urgency)
    reqs = []
    for h in hyps:
        st = {"observations": obs, "claimed_cause": h.cause, "rationale": h.rationale,
              "evidence": [ev[i].text for i in h.source_ids if i in ev]}
        reqs.append((json.dumps(st, ensure_ascii=False), {"supported": SUPPORT_Q}))
    reqs.append((obs, {"urgency": URGENCY_Q}))

    if judge:
        answers = judge.batch(reqs)
        support = [a["supported"]["noul"] for a in answers[:-1]]
        urg_ans = answers[-1]["urgency"]
        urgency, urg_p = urg_ans["choice"], urg_ans.get("probabilities", {})
    else:
        support = [_lexical_support(h.cause + " " + h.rationale, [ev[i].text for i in h.source_ids if i in ev])
                   for h in hyps]
        urgency, urg_p = "soon", {}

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
            "trace": [f"critic[{'d1' if judge else 'lexical'}]: urgency={urgency}, flags={len(flags)}"]}
