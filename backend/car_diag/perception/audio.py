"""Engine-noise classification with your fine-tuned AST (car-audio-v3-best)."""
from functools import lru_cache

import librosa
import numpy as np
import torch
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification

from ..config import settings
from ..knowledge import AUDIO_INFO
from ..state import AudioResult

WIN_S, HOP_S = 10.0, 5.0      # AST sees ~10.24 s; longer clips are scored in windows and averaged


@lru_cache
def _model():
    fe = AutoFeatureExtractor.from_pretrained(settings.audio_model_dir)
    model = AutoModelForAudioClassification.from_pretrained(settings.audio_model_dir).eval()
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    return fe, model.to(dev), dev


@torch.inference_mode()
def classify(audio_path: str) -> AudioResult:
    fe, model, dev = _model()
    sr = fe.sampling_rate
    wave, _ = librosa.load(audio_path, sr=sr, mono=True)          # same mono/resample as training
    if len(wave) < sr:                                             # < 1 s: pad
        wave = np.pad(wave, (0, sr - len(wave)))
    win, hop = int(WIN_S * sr), int(HOP_S * sr)
    chunks = [wave[i:i + win] for i in range(0, max(1, len(wave) - win + hop), hop)] or [wave]
    x = fe(chunks, sampling_rate=sr, return_tensors="pt")[fe.model_input_names[0]].to(dev)
    probs = torch.softmax(model(x).logits.float(), -1).mean(0).cpu().numpy()

    id2label = model.config.id2label
    order = np.argsort(-probs)
    top3 = [(id2label[int(i)], round(float(probs[i]), 3)) for i in order[:3]]
    label, conf = top3[0]
    abnormal, system, _ = AUDIO_INFO.get(label, (True, "unknown", label))
    return AudioResult(label=label, confidence=conf, top3=top3, is_abnormal=abnormal, system=system)
