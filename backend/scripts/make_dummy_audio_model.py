"""Test fixtures for the Audio Agent while the real fine-tuned AST is not available:

1. a tiny, randomly initialised AST classifier with the SAME 9 labels and the same folder layout as
   `trainer.save_model(dir)` + `fe.save_pretrained(dir)` (config.json, model.safetensors,
   preprocessor_config.json) -> tests/assets/dummy_ast/   (its predictions are meaningless)
2. a 10 s synthetic engine-like recording encoded as AAC in .m4a (what phones record)
   -> tests/assets/engine_idle.m4a

Run the backend with AUDIO_MODEL_DIR=tests/assets/dummy_ast to exercise the whole audio path.
The real model: copy the training notebook's `car-audio-v3-best` folder to the repo-root models/car-audio-v3-best/.
"""
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent.parent / "tests" / "assets"
LABELS = sorted(["normal_brakes", "worn_out_brakes", "low_oil", "normal_engine_idle", "power_steering",
                 "serpentine_belt", "bad_ignition", "dead_battery", "normal_engine_startup"])


def dummy_model(out=HERE / "dummy_ast"):
    from transformers import ASTConfig, ASTFeatureExtractor, ASTForAudioClassification
    cfg = ASTConfig(hidden_size=32, num_hidden_layers=1, num_attention_heads=2, intermediate_size=64,
                    num_mel_bins=128, max_length=1024, num_labels=len(LABELS),
                    id2label=dict(enumerate(LABELS)), label2id={n: i for i, n in enumerate(LABELS)})
    model = ASTForAudioClassification(cfg)
    fe = ASTFeatureExtractor(sampling_rate=16000, num_mel_bins=128, max_length=1024)
    out.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out)
    fe.save_pretrained(out)
    print("dummy AST ->", out)


def engine_clip(out=HERE / "engine_idle.m4a", seconds=10, sr=44100):
    import av
    t = np.arange(int(seconds * sr)) / sr
    f0 = 26.0                                      # ~780 rpm 4-cylinder firing frequency
    w = sum(np.sin(2 * np.pi * f0 * k * t) / k for k in range(1, 8))
    w += 0.3 * np.sign(np.sin(2 * np.pi * 13 * t)) * (np.random.default_rng(0).random(len(t)) < 0.02)  # ticks
    w += 0.05 * np.random.default_rng(1).standard_normal(len(t))
    w = (0.3 * w / np.abs(w).max()).astype(np.float32)
    out.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(out), "w", format="mp4") as c:
        s = c.add_stream("aac", rate=sr)
        s.layout = "mono"
        frame_size = 1024
        for i in range(0, len(w), frame_size):
            chunk = w[i:i + frame_size]
            fr = av.AudioFrame.from_ndarray(chunk.reshape(1, -1), format="flt", layout="mono")
            fr.sample_rate = sr
            for p in s.encode(fr):
                c.mux(p)
        for p in s.encode(None):
            c.mux(p)
    print("engine clip ->", out, out.stat().st_size, "bytes")


if __name__ == "__main__":
    dummy_model()
    engine_clip()
