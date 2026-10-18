"""One-shot: regenerate web/src/data/brands.ts from knowledge/vehicle_catalog.csv.

The wizard's brand grid shows the first alias of each model family (e.g. "Clio", not
"Clio | Clio 3 Phase 1 | ...")."""
import csv
import json
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
try:
    rows = list(csv.DictReader(open(ROOT / "knowledge" / "vehicle_catalog.csv")))
except FileNotFoundError:
    raise SystemExit("knowledge/vehicle_catalog.csv not found — run from a full repo checkout")
brands = OrderedDict()
for r in rows:
    b = brands.setdefault(r["make"], {"name": r["make"], "key": r["make_key"], "models": []})
    b["models"].append(r["model_names"].split("|")[0].strip())
for b in brands.values():
    seen = set()
    b["models"] = sorted({m for m in b["models"] if not (m in seen or seen.add(m))}, key=str.lower)

lines = [
    "// GENERATED from knowledge/vehicle_catalog.csv — regenerate with: python3 web/scripts/gen_brands.py",
    "export interface Brand { name: string; key: string; models: string[]; }",
    "export const BRANDS: Brand[] = [",
]
for b in brands.values():
    lines.append("  { name: %s, key: %s, models: %s }," % (
        json.dumps(b["name"]), json.dumps(b["key"]), json.dumps(b["models"], ensure_ascii=False)))
lines.append("];")
out = ROOT / "web" / "src" / "data" / "brands.ts"
out.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"{len(brands)} brands -> {out}")
