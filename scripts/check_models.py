"""Load local models sequentially; report timing/RAM and exercise one embedding."""

import argparse
import gc
import os
import sys
import time
from pathlib import Path


def main():
    ROOT = Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(ROOT / "scripts"))
    from garage import env_read

    p = argparse.ArgumentParser()
    p.add_argument("--profile", choices=["cpu", "gpu"], required=True)
    a = p.parse_args()
    os.environ.update(env_read(ROOT / "backend/.env"))
    os.environ.update(env_read(ROOT / "retrieval/.env"))
    os.environ["HF_HUB_OFFLINE"] = "1"
    if not os.environ.get("GA_DEVICE"):
        os.environ.pop("GA_DEVICE", None)
    sys.path[:0] = [str(ROOT / "retrieval"), str(ROOT / "backend")]
    import psutil
    import torch
    from rag_common import Embedder
    from retrieval import Reranker
    from ultralytics import YOLO
    from transformers import AutoFeatureExtractor, AutoModelForAudioClassification

    started = time.monotonic()
    e = Embedder(device="cpu" if a.profile == "cpu" else None)
    assert e.query("Voyant moteur allumé").shape == (1024,)
    print("Embedding:", e.device, flush=True)
    del e
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    if a.profile == "gpu":
        r = Reranker()
        assert (
            len(r.model.predict([("voyant batterie", "défaut de charge batterie")]))
            == 1
        )
        print("Reranker:", r.model.device, flush=True)
        del r
        gc.collect()
        torch.cuda.empty_cache()
    y = YOLO(str(ROOT / "models/best.pt"))
    print("YOLO chargé:", len(y.names), "classes", flush=True)
    del y
    gc.collect()
    AutoFeatureExtractor.from_pretrained(
        ROOT / "models/car-audio-v3-best", local_files_only=True
    )
    m = AutoModelForAudioClassification.from_pretrained(
        ROOT / "models/car-audio-v3-best", local_files_only=True
    )
    print("Audio chargé:", m.config.num_labels, "classes", flush=True)
    print(
        "Validation:",
        round(time.monotonic() - started, 1),
        "s; RSS final:",
        round(psutil.Process().memory_info().rss / 2**20),
        "MiB",
    )


if __name__ == "__main__":
    main()
