"""Zip the repo for another PC: code, docs, model weights, test assets (no corpus, no live database).

  python scripts/package_app.py [--out ../underhood_handoff.zip] [--no-audio-model]

Excluded: virtualenvs, node_modules, run outputs, logs, caches and every .env / .env.local (secrets).
The script refuses to build the zip if an included text file contains something that looks like an API key.
"""
import argparse
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]          # repo root
EXCLUDE_DIRS = {".venv", "node_modules", "runs", "__pycache__", ".expo", ".pytest_cache", "dist", "web-build",
                "android", "ios", ".git", "outputs", ".playwright-mcp", ".ruff_cache", ".claude"}
# copyrighted corpus + live database + raw training data travel separately (see knowledge/HANDOFF.md)
EXCLUDE_TOP = {"knowledge", "qdrant/storage", "qdrant/snapshots", "training/audio/data"}
EXCLUDE_FILES = {".env", ".env.local"}
EXCLUDE_SUFFIX = {".log", ".pyc"}
TEXT_SUFFIX = {".py", ".md", ".txt", ".json", ".ts", ".tsx", ".js", ".csv", ".example", ".yml", ".yaml", ".toml", ""}
SECRET = re.compile(r"sk-or-v1-[0-9a-f]{20,}|sk-[A-Za-z0-9]{32,}|hf_[A-Za-z0-9]{30,}")


def files(include_audio):
    for p in sorted(ROOT.rglob("*")):
        rel = p.relative_to(ROOT)
        if p.is_dir() or any(part in EXCLUDE_DIRS for part in rel.parts):
            continue
        if any(rel.as_posix() == t or rel.as_posix().startswith(t + "/") for t in EXCLUDE_TOP):
            continue
        if p.name in EXCLUDE_FILES or p.suffix in EXCLUDE_SUFFIX:
            continue
        if not include_audio and "car-audio-v3-best" in rel.parts:
            continue
        yield p, rel


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT.parent / "underhood_handoff.zip"))
    ap.add_argument("--no-audio-model", action="store_true")
    a = ap.parse_args()
    chosen = list(files(not a.no_audio_model))
    leaks = []
    for p, rel in chosen:
        if p.suffix in TEXT_SUFFIX and p.stat().st_size < 5_000_000:
            if SECRET.search(p.read_text(encoding="utf-8", errors="ignore")):
                leaks.append(str(rel))
    if leaks:
        raise SystemExit(f"refusing to package: possible API key in {leaks}")
    total = 0
    with zipfile.ZipFile(a.out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for p, rel in chosen:
            z.write(p, Path("underhood") / rel)
            total += p.stat().st_size
    print(f"{len(chosen)} files, {total / 1e6:.0f} MB uncompressed -> {a.out} ({Path(a.out).stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
