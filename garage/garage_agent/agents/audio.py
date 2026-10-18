"""2b · Audio Agent: classifies abnormal engine noise with a confidence score.
Uses the fine-tuned AST when its folder exists; otherwise reports "unavailable" and the graph goes on."""
from __future__ import annotations

import time
from pathlib import Path

from .. import knowledge
from ..config import settings
from ..perception import audio_ast
from ..state import step


def audio_node(state):
    t0 = time.time()
    plan, inp = state["plan"], state["inputs"]
    if "audio" not in plan["run"]:
        return {"audio": {"status": "not_provided"}, "progress": [step("audio", status="skipped")]}
    context = inp.get("audio_context", "unknown")
    base = {"context": context, "file": inp.get("audio_path"), "model": "AST fine-tuned (car-audio-v3-best)"}
    try:        # visuals for the app (waveform + spectrogram), independent of the classifier
        prev = audio_ast.preview(inp["audio_path"], Path(state["workdir"]) / "spectrogram.png")
        base.update(envelope=prev["envelope"], duration=prev["duration"], has_spectrogram=True)
    except Exception:
        base.update(envelope=[], has_spectrogram=False)
    if not audio_ast.available():
        res = dict(base, status="unavailable",
                   reason=f"audio model not installed (expected folder {settings.audio_model_dir})")
        return {"audio": res, "progress": [step("audio", status="unavailable")],
                "timings": {"audio": round(time.time() - t0, 2)}}
    try:
        out = audio_ast.classify(inp["audio_path"])
    except Exception as e:
        return {"audio": dict(base, status="error", error=f"{type(e).__name__}: {str(e)[:200]}"),
                "errors": [f"audio: {e}"], "progress": [step("audio", status="error")],
                "timings": {"audio": round(time.time() - t0, 2)}}

    top = out["top"][0]
    info = knowledge.audio_labels().get(top["label"], {})
    confident = top["p"] >= settings.audio_min_conf
    flags = []
    if out["rms_db"] < -50:
        flags.append("very_quiet_recording")
        confident = False
    if context in ("idle", "startup", "braking") and info.get("context") and info["context"] != context:
        flags.append("label_does_not_match_recording_context")
    res = dict(base, status="confident" if confident else "uncertain", label=top["label"], p=top["p"],
               top=out["top"], normal=info.get("normal"), system=info.get("system"),
               meaning_fr=info.get("fr"), meaning_en=info.get("en"), light_ids=info.get("light_ids", []),
               checks_fr=info.get("checks_fr", []), checks_en=info.get("checks_en", []),
               urgency=info.get("urgency"), flags=flags, duration=out["duration"], rms_db=out["rms_db"],
               threshold=settings.audio_min_conf)
    return {"audio": res, "timings": {"audio": round(time.time() - t0, 2)},
            "progress": [step("audio", status=res["status"], label=top["label"], p=top["p"])]}
