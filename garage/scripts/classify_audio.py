"""Classify engine recordings with the installed AST model (no LLM, no graph).

  python scripts/classify_audio.py clip1.m4a clip2.wav ...   [--model-dir models/audio/car-audio-v3-best]
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from garage_agent.config import settings  # noqa: E402
from garage_agent.perception import audio_ast  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--model-dir")
    a = ap.parse_args()
    if a.model_dir:
        settings.audio_model_dir = str(Path(a.model_dir).resolve())
    print("model:", settings.audio_model_dir, "| available:", audio_ast.available())
    t0 = time.time()
    audio_ast._load()
    print(f"loaded in {time.time() - t0:.1f}s")
    for f in a.files:
        t0 = time.time()
        r = audio_ast.classify(f)
        top = ", ".join(f'{x["label"]} {x["p"]:.3f}' for x in r["top"])
        print(f'{Path(f).name}: {top} | {r["duration"]}s, {r["rms_db"]} dB, {r["windows"]} window(s), {time.time() - t0:.2f}s')


if __name__ == "__main__":
    main()
