"""Run one diagnosis through the graph from the command line and print the outcome.

  python scripts/smoke_run.py --photo tests/assets/dashboard.jpg --text "voyant rouge huile allumé" \
      --make Peugeot --model 208 --year 2019 [--audio clip.m4a --context idle] [--dtc P0301] [--json]
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from garage_agent.graph import run  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--photo")
    ap.add_argument("--audio")
    ap.add_argument("--context", default="unknown")
    ap.add_argument("--text", default="")
    ap.add_argument("--make")
    ap.add_argument("--model")
    ap.add_argument("--year")
    ap.add_argument("--mileage")
    ap.add_argument("--dtc", nargs="*", default=[])
    ap.add_argument("--flashing", action="store_true")
    ap.add_argument("--lang", default="fr")
    ap.add_argument("--allow-incomplete", action="store_true")
    ap.add_argument("--json", action="store_true", help="print the full result JSON")
    a = ap.parse_args()
    req = {"text": a.text, "vehicle": {"make": a.make, "model": a.model, "year": a.year, "mileage": a.mileage},
           "dtc_codes": a.dtc, "audio_context": a.context, "lights_flashing": a.flashing,
           "ui_language": a.lang, "allow_incomplete": a.allow_incomplete}
    t0 = time.time()
    out, final = run(req, a.photo, a.audio, on_step=lambda n, s: print(f"  [{time.time() - t0:6.1f}s] {n}"))
    if a.json:
        print(json.dumps(out, ensure_ascii=False, indent=1, default=str))
        return
    print("status:", out["status"], "| workdir:", final["workdir"])
    if out["status"] == "needs_info":
        for q in out["questions"]:
            print("  ?", q["text"])
        return
    c, wo = out["client"], out["work_order"]
    print("urgency:", c["urgency"], "|", c["urgency_label"], "| confidence:", c["confidence"])
    print("headline:", c["headline"])
    print("lights:", [(x["light_id"], x["colour"], x["confidence"]) for x in out["vision"].get("lights", [])])
    print("audio:", out["audio"].get("status"), out["audio"].get("label"))
    print("filter_used:", out["retrieval"]["filter_used"], "| sources:", len(wo["sources"]))
    for h in wo["hypotheses"]:
        print(f'  #{h["rank"]} [{h["confidence"]}, support={h.get("support")}] {h["cause"][:110]}  {h["evidence"]}')
    print("checks_first:", wo["checks_first"][:5])
    print("critic:", out["critic"]["status"], out["critic"]["flags"], "| decision:", out["critic"]["decisions"]["backend"])
    print("llm_used:", out["llm_used"])
    print("errors:", out["errors"])
    print("timings:", out["timings"])


if __name__ == "__main__":
    main()
