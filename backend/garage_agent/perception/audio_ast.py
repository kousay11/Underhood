"""Engine-sound classifier: the fine-tuned Audio Spectrogram Transformer (AST) saved by the training
notebook with `trainer.save_model(dir)` + `fe.save_pretrained(dir)` (folder car-audio-v3-best:
config.json with id2label, model.safetensors, preprocessor_config.json).

While the folder is missing, `available()` is False and the Audio Agent reports "unavailable"."""
from __future__ import annotations

import threading
from pathlib import Path

import numpy as np

from ..config import settings
from ..device import mark_resident, pick_device

SR = 16000
_lock = threading.Lock()
_bundle = None


def available():
    d = Path(settings.audio_model_dir)
    return (d / "config.json").exists() and (any(d.glob("*.safetensors")) or any(d.glob("pytorch_model*.bin")))


def _load():
    global _bundle
    with _lock:
        if _bundle is None:
            from transformers import AutoFeatureExtractor, AutoModelForAudioClassification
            d = settings.audio_model_dir
            fe = AutoFeatureExtractor.from_pretrained(d)
            model = AutoModelForAudioClassification.from_pretrained(d).eval()
            dev = pick_device(settings.backend_device, settings.perception_min_free_mb)
            _bundle = (fe, model.to(dev), dev)
            mark_resident("audio AST " + Path(d).name, dev, str(next(model.parameters()).dtype).replace("torch.", ""))
        return _bundle


def decode(path, sr=SR):
    """Any phone recording (m4a / aac / 3gp / webm / wav / mp3) -> mono float32 at `sr`."""
    try:
        import av
        chunks = []
        with av.open(str(path)) as container:
            stream = container.streams.audio[0]
            resampler = av.AudioResampler(format="flt", layout="mono", rate=sr)
            for frame in container.decode(stream):
                for f in resampler.resample(frame):
                    chunks.append(f.to_ndarray().reshape(-1))
            for f in resampler.resample(None):
                chunks.append(f.to_ndarray().reshape(-1))
        if chunks:
            return np.concatenate(chunks).astype(np.float32)
    except Exception:
        pass
    import soundfile as sf     # fallback for plain wav / flac / ogg
    w, native = sf.read(str(path), dtype="float32", always_2d=True)
    w = w.mean(1)
    if native != sr:
        n = int(len(w) * sr / native)
        w = np.interp(np.linspace(0, len(w) - 1, n), np.arange(len(w)), w).astype(np.float32)
    return w


_INFERNO = np.array([[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66],
                     [245, 125, 21], [250, 193, 39], [252, 255, 164]], dtype=np.float32)


def _colormap(v):
    """0..1 -> RGB with an inferno-like ramp."""
    x = np.clip(v, 0, 1) * (len(_INFERNO) - 1)
    i = np.floor(x).astype(int)
    j = np.minimum(i + 1, len(_INFERNO) - 1)
    f = (x - i)[..., None]
    return (_INFERNO[i] * (1 - f) + _INFERNO[j] * f).astype(np.uint8)


def preview(path, png_path=None, points=96, max_seconds=12.0):
    """App visuals for a recording, no model needed: a normalised amplitude envelope (`points` values 0..1) and,
    if `png_path` is given, a log-frequency spectrogram image (what the sound looks like to the classifier)."""
    from PIL import Image
    w = decode(path, SR)[: int(max_seconds * SR)]
    if len(w) < SR // 4:
        raise ValueError("recording too short")
    chunks = np.array_split(np.abs(w), points)
    env = np.array([float(np.sqrt(np.mean(c ** 2))) if len(c) else 0.0 for c in chunks])
    env = env / (env.max() or 1.0)
    out = {"envelope": [round(float(x), 3) for x in env], "duration": round(len(w) / SR, 2)}
    if png_path:
        n_fft, hop = 512, 160                                     # 32 ms window, 10 ms hop (the AST frame rate)
        win = np.hanning(n_fft).astype(np.float32)
        frames = 1 + max(0, (len(w) - n_fft) // hop)
        idx = np.arange(n_fft)[None, :] + hop * np.arange(frames)[:, None]
        spec = np.abs(np.fft.rfft(w[idx] * win, axis=1)) ** 2   # (frames, 257)
        freqs = np.fft.rfftfreq(n_fft, 1 / SR)
        edges = np.geomspace(60, SR / 2, 129)                     # 128 log-spaced bands, mel-like
        cols = []
        for lo, hi in zip(edges[:-1], edges[1:]):
            m = (freqs >= lo) & (freqs < hi)
            if m.sum() >= 2:                                      # wide band: average its bins
                cols.append(spec[:, m].mean(1))
            else:                                                 # narrower than a bin: interpolate at its centre
                pos = np.sqrt(lo * hi) / (SR / n_fft)
                i = min(int(pos), spec.shape[1] - 2)
                f = pos - i
                cols.append(spec[:, i] * (1 - f) + spec[:, i + 1] * f)
        bands = np.stack(cols, 1)
        db = 10 * np.log10(bands + 1e-10)
        db = np.clip((db - (db.max() - 80)) / 80, 0, 1)           # 80 dB dynamic range
        img = _colormap(db.T[::-1])                               # low frequencies at the bottom
        Image.fromarray(img).resize((min(1024, max(256, frames)), 192), Image.BICUBIC).save(png_path)
        out["spectrogram"] = str(png_path)
    return out


def classify(path, top_k=3):
    """{"top": [{"label", "p"}], "duration", "rms_db", "windows"}; probabilities averaged over
    10.24 s windows (at most 3) when the clip is longer than the model's input."""
    import torch
    fe, model, device = _load()
    w = decode(path, fe.sampling_rate)
    dur = len(w) / fe.sampling_rate
    if dur < 1.0:
        raise ValueError(f"recording too short ({dur:.1f} s)")
    rms_db = float(20 * np.log10(np.sqrt(np.mean(w ** 2)) + 1e-9))
    win = int(settings.audio_max_seconds * fe.sampling_rate)
    windows = [w[i:i + win] for i in range(0, max(1, len(w) - win // 2), win)][:3] or [w]
    feats = fe(windows, sampling_rate=fe.sampling_rate, return_tensors="pt")
    key = fe.model_input_names[0]
    with torch.no_grad():
        logits = model(**{key: feats[key].to(device)}).logits
    probs = torch.softmax(logits.float(), -1).mean(0).cpu().numpy()
    id2label = model.config.id2label
    order = np.argsort(-probs)[:top_k]
    return {"top": [{"label": id2label[int(i)], "p": round(float(probs[i]), 4)} for i in order],
            "duration": round(dur, 2), "rms_db": round(rms_db, 1), "windows": len(windows),
            "labels": [id2label[i] for i in sorted(id2label)]}
