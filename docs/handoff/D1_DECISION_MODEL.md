# How d1 works in Garage Augmenté

**d1 is a judge, not a writer.** It never produces text and never talks to the LLM. It receives a situation and a
few typed questions, and answers each one with a probability. Our own code then applies those numbers with fixed
rules.

Code: `backend/garage_agent/decision.py` (client), `agents/critic.py` (checks 1–3), `agents/writer.py` (check 4).

---

## 1. What d1 receives and returns

Every call sends a **state** (a small JSON object describing the case) and one or more **named, typed questions**:

| Question type | Answer | Example |
|---|---|---|
| `noul` (yes / no) | P(yes) | `{"type": "noul", "noul": 0.83}` |
| `choice` (one of several options) | chosen option, its confidence, a probability per option | `{"type": "choice", "choice": "stop", "confidence": 0.99, "probabilities": {"stop": 0.99, "soon": 0.01, "monitor": 0.0}}` |
| `score` (a level on a scale) | expected level + probabilities | available, not used in this app |

Where it runs (`DECISION_BACKEND` in `backend/.env`):

| Backend | What it is | Images? |
|---|---|---|
| `openrouter` | hosted `liquid/d1`, OpenRouter's System One endpoint (`POST {base}/systemone`); **used on the test PC** | no |
| `http` | our `decision_server.py` wrapping the local **LiquidAI/d1-3B** (GPU PC) | yes |
| `local` | d1-3B loaded inside the backend process | yes |
| `llm` | the chat LLM imitates d1's answer format (emulation) | if the LLM sees images |
| `off` | no model: hard rules only | — |

---

## 2. The four checks

All the Critic's questions (checks 1–3) go out as **one parallel batch**, so d1 adds only a few seconds.

### Check 1 · Is each hypothesis supported by its evidence? (Critic, once per hypothesis, up to 6)

- **State sent:** vehicle, the driver's message, the hypothesis (cause + reasoning), and the **full text** of every
  piece of evidence it cites: manual excerpts (S), warning-light rules (L), photo detections (V), engine sound (A),
  fault codes (D).
- **Question:** `supported` (yes / no): *"Do the evidence passages support this hypothesis as a likely cause of the
  reported car problem? Answer yes only if the evidence actually points to it."*
- **What the code does with P(yes):**
  - caps the hypothesis's confidence: **P ≥ 0.75** may stay "high", **P ≥ 0.45** at most "medium", below that "low";
  - below **0.35** (`CRITIC_SUPPORT_MIN`) the hypothesis gets the note *"weakly supported by its evidence"*;
  - P is the tie-breaker when hypotheses are ranked (after confidence and danger);
  - P is shown as the **"support d1"** bar in the app's mechanic tab and in the PDF work order.

### Check 2 · How urgent is it? (Critic, once)

- **State sent:** vehicle, message, every warning light with its colour, the engine-sound label, the hypotheses.
- **Question:** `urgency` (choice): **stop** (risk of engine damage or loss of control) / **soon** (have it checked
  within days) / **monitor** (no immediate risk).
- **What the code does:** d1 can only **raise** urgency, **by one level at most**, and only if its confidence is
  **≥ 0.7**. It can never lower it: the hard rules (red light ⇒ stop, flashing engine light ⇒ stop, and so on) set a
  floor that no model can go under.

### Check 3 · Is the detected light really lit on the photo? (Critic, once per detected light)

- **State sent:** the dashboard photo itself.
- **Question:** `lit` (yes / no): *"Is the <light> lit on this car dashboard photo?"*
- **What the code does:** if P < **0.3** (`CRITIC_VISION_CONFIRM_MIN`), the mechanic sees the flag
  `light_not_confirmed:<light>`. Nothing is removed (a missed light is more dangerous than a doubtful one).
- **Skipped on the test PC:** OpenRouter's d1 does not accept images, so this check only runs with the local model
  (`http` or `local`).

### Check 4 · Is the driver's message faithful and safe? (Writer, once, after the LLM wrote it)

- **State sent:** `FACTS` (verified urgency, lights, top hypotheses with their confidence, engine sound, driver's
  message) and `MESSAGE` (the LLM's headline, urgency sentence, likely causes, what to do).
- **Questions (two yes / no):**
  - `faithful`: *"Does the MESSAGE state only causes and facts that appear in the FACTS (no new causes, no new parts,
    no new lights)?"*
  - `safe`: *"Is the MESSAGE's advice consistent with the urgency in the FACTS (it never suggests driving on or
    restarting the car when the urgency is stop)?"*
- **What the code does:** if either is **< 0.5**, the message's causes and advice are replaced with the rule-based
  wording; if it was unsafe, the urgency sentence is also deleted. The result's `client.checks` records the scores.

---

## 3. What goes back to the LLM: nothing directly

There is no conversation and no retry loop between d1 and the LLM. The flow runs one way:

```
Diagnostic LLM ──► ranked hypotheses citing evidence ids (S1, L2, V1, A1, D1…)
        │
Critic  ├─ hard rules (code)                     remove hypotheses with no valid evidence, invented codes…
        ├─ d1 checks 1–3 (one batch)             support P, urgency choice, photo confirmation
        └─ code applies the numbers              caps confidence, raises urgency (one level max), ranks, flags
        │
Writer LLM ◄── FACTS, already corrected          sees the capped confidence and the final urgency,
        │                                         never d1's raw probabilities
        ▼
d1 check 4 ──► faithful? safe?                   code keeps the message or swaps in the safe wording
                                                  (the LLM is not asked to try again)
```

So the LLM feels d1's effect **indirectly**, through the corrected FACTS it is given, but never sees d1's answers.

**Why this design:** safety decisions stay in code you can read, the models cannot override the hard rules, and
there are no extra LLM round-trips (a loop would add 10–20 s per diagnosis).

---

## 4. Real numbers

### Run `750828134e67` · Peugeot 208 2019, red oil and battery lights, photo + engine recording

| Check | d1 answer | Effect |
|---|---|---|
| 1 · oil pressure hypothesis | P(supported) **0.96** | "high" allowed |
| 1 · charging hypothesis | **0.84** | "high" allowed |
| 1 · tyre pressure hypothesis | **0.65** | capped at "medium" |
| 1 · ABS hypothesis | **0.47** | capped at "medium" (just above 0.45) |
| 2 · urgency | **stop, confidence 0.99** | already "stop" from the red-light rule: no change |
| 4 · driver message | **faithful 0.96, safe 1.0** | the LLM's message kept as written |

### Run `cff6dc60e97d` · Renault Clio 2018, lights ticked in the app only (no photo, no text)

| Check | d1 answer |
|---|---|
| 1 · charging hypothesis | **0.55** (medium) |
| 1 · engine-check hypothesis | **0.56** (medium) |
| 2 · urgency | **stop, confidence 0.73** |
| 4 · driver message | **faithful 0.99, safe 1.0** |

Less sure than the Peugeot run, as expected: no photo, no description and no manual text to lean on.

Every result keeps d1's answers in `result.critic.decisions` (`backend/runs/<id>/result.json`).

---

## 5. If d1 is unreachable

`decision.ask_batch` tries `DECISION_BACKEND` first (here `openrouter`), then `DECISION_FALLBACK` (here `llm`, the
chat model imitating d1's answer format). If both fail, d1 is skipped: only the hard rules apply and the result
carries the flag `decision_model_unavailable`.

| Setting (`backend/.env`) | Default | Meaning |
|---|---|---|
| `DECISION_BACKEND` | `http` | `http` / `openrouter` / `local` / `llm` / `off` |
| `DECISION_FALLBACK` | `llm` | backend tried when the first one fails |
| `DECISION_MODEL` | `LiquidAI/d1-3B` | `liquid/d1` on OpenRouter |
| `CRITIC_SUPPORT_MIN` | `0.35` | below this P(supported) a hypothesis is marked "weakly supported" |
| `CRITIC_VISION_CONFIRM_MIN` | `0.3` | below this P(lit) a detected light is flagged "not confirmed" |

---

## 6. Possible extension: a real feedback loop

Hypotheses that d1 finds weakly supported (P < 0.35) could be sent back to the Diagnostic LLM once, with d1's
scores, for one revision before the Writer runs. It costs one extra LLM call (about 10–20 s per diagnosis). Not
implemented today.
