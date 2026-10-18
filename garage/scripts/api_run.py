"""Submit one diagnosis to a running backend over HTTP (like the app does), wait, print the result.

  python scripts/api_run.py --url http://127.0.0.1:8000 --photo tests/assets/dashboard.jpg \
      --audio tests/assets/engine_idle.m4a --context idle --text "Le voyant rouge d'huile est allumé" \
      --make Peugeot --model 208 --year 2019 [--dtc P0301] [--lang fr]
"""
import argparse
import json
import mimetypes
import time
from pathlib import Path

import httpx


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8000")
    ap.add_argument("--photo")
    ap.add_argument("--audio")
    ap.add_argument("--context", default="unknown")
    ap.add_argument("--text", default="")
    ap.add_argument("--make")
    ap.add_argument("--model")
    ap.add_argument("--year")
    ap.add_argument("--mileage")
    ap.add_argument("--dtc", nargs="*", default=[])
    ap.add_argument("--lang", default="fr")
    ap.add_argument("--key", default="")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    payload = {"text": a.text, "vehicle": {"make": a.make, "model": a.model, "year": a.year, "mileage": a.mileage},
               "dtc_codes": a.dtc, "audio_context": a.context, "ui_language": a.lang}
    files = {}
    for field, path in (("photo", a.photo), ("audio", a.audio)):
        if path:
            files[field] = (Path(path).name, open(path, "rb"), mimetypes.guess_type(path)[0] or "application/octet-stream")
    h = {"X-API-Key": a.key} if a.key else {}
    t0 = time.time()
    job = httpx.post(a.url + "/api/diagnoses", data={"payload": json.dumps(payload)}, files=files, headers=h, timeout=120).json()
    print("job", job["id"])
    while True:
        j = httpx.get(f'{a.url}/api/diagnoses/{job["id"]}', headers=h, timeout=30).json()
        if j["status"] in ("done", "needs_info", "error"):
            break
        time.sleep(2)
    print(f'status {j["status"]} after {time.time() - t0:.0f}s', j.get("error") or "")
    r = j.get("result") or {}
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=1))
        return
    if j["status"] == "needs_info":
        print([q["text"] for q in r.get("questions", [])])
        return
    c, wo = r.get("client") or {}, r.get("work_order") or {}
    print("language", r.get("language"), "-> reply", c.get("language"), "| vehicle",
          {k: (r.get("vehicle") or {}).get(k) for k in ("make", "model", "year", "mileage")})
    print("urgency", c.get("urgency"), "|", c.get("headline"))
    print("urgency_text", c.get("urgency_text"))
    print("client lights", [l["light"] for l in c.get("lights", [])])
    print("causes", c.get("likely_causes"))
    print("todo", c.get("what_to_do"))
    print("uncertainty", c.get("uncertainty"))
    print("client checks", c.get("checks"))
    print("audio", {k: (r.get("audio") or {}).get(k) for k in ("status", "label", "p", "flags")})
    for hy in wo.get("hypotheses", []):
        print(f'  H{hy["rank"]} [{hy["confidence"]}, support={hy.get("support")}] {hy["cause"][:130]} {hy["evidence"]}')
    print("checks_first", wo.get("checks_first", [])[:6])
    cr = r.get("critic") or {}
    print("critic", cr.get("status"), cr.get("flags"), "| decision", (cr.get("decisions") or {}).get("backend"))
    print("edits", cr.get("edits"))
    print("llm_used", r.get("llm_used"))
    print("errors", r.get("errors"))
    print("timings", r.get("timings"))


if __name__ == "__main__":
    main()
