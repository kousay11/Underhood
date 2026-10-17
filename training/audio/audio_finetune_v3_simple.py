#!/usr/bin/env python
# coding: utf-8

# # Car diagnostics — fine-tuning AST (version simplifiée, sans fuite de données)
# 
# Pipeline : **chargement → EDA → groupes anti-fuite + split → augmentation → fine-tuning AST → test**.
# Les fichiers numérotés consécutivement dans une classe sont gardés ensemble (groupe = classe + bloc de 10 numéros) pour qu'un même enregistrement ne se retrouve pas à la fois dans le train et dans le test.

# In[1]:


import os, re, random, hashlib
from pathlib import Path
import numpy as np, pandas as pd, torch
import torchaudio.transforms as T
import matplotlib.pyplot as plt
import librosa, soundfile as sf
from datasets import Dataset, DatasetDict, Audio
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score, f1_score
from transformers import (AutoFeatureExtractor, AutoModelForAudioClassification,
                          TrainingArguments, Trainer, EarlyStoppingCallback)

SEED = 42
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)

CKPT = "MIT/ast-finetuned-audioset-10-10-0.4593"
IS_AST = "ast" in CKPT.lower()

# le premier chemin qui existe est utilisé (ajoute le tien si besoin)
DATA_CANDIDATES = [Path("data/car diagnostics dataset"), Path("../data/car diagnostics dataset"),
                   Path("../../data/car diagnostics dataset"),
                   Path("/home/mohamed/projects/DL/DS5_DL/data/car diagnostics dataset")]
KEEP = ["normal_brakes", "worn_out_brakes", "low_oil", "normal_engine_idle", "power_steering",
        "serpentine_belt", "bad_ignition", "dead_battery", "normal_engine_startup"]

BLOCK = 10                          # nb de fichiers consécutifs traités comme UN enregistrement
TEST_FRAC, VAL_FRAC = 0.10, 0.10    # part des blocs de chaque classe pour le test / la validation
BODY_LR, HEAD_LR_MULT = 3e-5, 20    # la tête (initialisée au hasard) apprend 20x plus vite
BS, GA, EPOCHS, MAX_SEC, PATIENCE = 16, 1, 30, 10, 6
NUM_WORKERS = 2

fe = AutoFeatureExtractor.from_pretrained(CKPT)
SR = fe.sampling_rate
KEY = fe.model_input_names[0]


# ## 1. Chargement des données
# On garde les 9 classes de pannes simples (les dossiers de pannes combinées sont ignorés), on retire les fichiers identiques (MD5) et on lit le numéro de chaque fichier (`low_oil_47` → 47).

# In[2]:


AUDIO_EXT = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".opus"}
DATA_ROOT = next((p for p in DATA_CANDIDATES if p.is_dir()), None)
assert DATA_ROOT, "Dataset introuvable : ajoute son chemin dans DATA_CANDIDATES"

rows = []
for p in sorted(DATA_ROOT.rglob("*")):
    if p.suffix.lower() in AUDIO_EXT:
        m = re.search(r"(\d+)$", p.stem)
        rows.append({"path": str(p), "label": re.sub(r"\s+", "_", p.parent.name.strip().lower()),
                     "num": int(m.group(1)) if m else -1,
                     "md5": hashlib.md5(p.read_bytes()).hexdigest()})
df_all = pd.DataFrame(rows)
print(f"{len(df_all)} fichiers dans {df_all.label.nunique()} dossiers ; ignorés :",
      sorted(set(df_all.label) - set(KEEP)))

df = df_all[df_all.label.isin(KEEP)]
conflict = df.groupby("md5").label.nunique().loc[lambda s: s > 1].index    # même contenu, labels différents
df = df[~df.md5.isin(conflict)].drop_duplicates("md5")
assert (df.num >= 0).all(), "certains fichiers n'ont pas de numéro final"

names = sorted(KEEP)
label2id = {n: i for i, n in enumerate(names)}
id2label = {i: n for n, i in label2id.items()}
df = df.assign(y=df.label.map(label2id)).sort_values(["label", "num"]).reset_index(drop=True)
y = df.y.values
print(f"{len(df)} fichiers retenus, {len(names)} classes")


# ## 2. Exploration des données (EDA)

# In[3]:


# --- Répartition des classes
counts = df.label.value_counts()
print(pd.DataFrame({"fichiers": counts, "%": (100 * counts / len(df)).round(1)}).to_string())
print(f"\nRatio de déséquilibre (plus grande / plus petite classe) : {counts.max() / counts.min():.1f}")
counts.sort_values().plot.barh(figsize=(7, 4), title="Fichiers par classe")
plt.tight_layout(); plt.show()


# In[4]:


# --- Propriétés audio (lecture de l'en-tête uniquement : rapide)
def audio_info(p):
    try:
        i = sf.info(p); return i.duration, i.samplerate, i.channels
    except Exception:
        return librosa.get_duration(path=p), np.nan, np.nan

df = df.join(pd.DataFrame([audio_info(p) for p in df.path], columns=["duration", "sr_native", "channels"], index=df.index))
print("fréquences d'échantillonnage (Hz) :", df.sr_native.value_counts(dropna=False).to_dict())
print("canaux :", df.channels.value_counts(dropna=False).to_dict())
print(df.groupby("label").duration.agg(["min", "mean", "max"]).round(2).to_string())

max_s = fe.max_length * 0.01 if IS_AST else MAX_SEC          # AST : 1024 trames de 10 ms
print(f"\nFichiers plus longs que {max_s:.2f}s (tronqués par le modèle) : {(df.duration > max_s).mean():.1%}")
print(f"Fichiers plus courts que 2s : {(df.duration < 2).mean():.1%}")

fig, ax = plt.subplots(1, 2, figsize=(13, 4))
ax[0].hist(df.duration, bins=40); ax[0].set(title="Durée des fichiers", xlabel="secondes")
df.boxplot(column="duration", by="label", ax=ax[1], rot=75); ax[1].set(title="Durée par classe", xlabel="", ylabel="secondes")
plt.suptitle(""); plt.tight_layout(); plt.show()


# In[5]:


# --- Un exemple par classe : forme d'onde et spectrogramme mel
sample = {lab: df[df.label == lab].path.sample(1, random_state=0).iloc[0] for lab in names}
waves = {lab: librosa.load(sample[lab], sr=SR, duration=10)[0] for lab in names}

fig, axes = plt.subplots(3, 3, figsize=(14, 7), sharex=True)
for ax, lab in zip(axes.ravel(), names):
    ax.plot(np.arange(len(waves[lab])) / SR, waves[lab], lw=0.5); ax.set_title(lab, fontsize=9)
fig.suptitle("Forme d'onde (secondes)"); plt.tight_layout(); plt.show()

fig, axes = plt.subplots(3, 3, figsize=(14, 8))
for ax, lab in zip(axes.ravel(), names):
    S = librosa.power_to_db(librosa.feature.melspectrogram(y=waves[lab], sr=SR, n_mels=128), ref=np.max)
    ax.imshow(S, origin="lower", aspect="auto", cmap="magma"); ax.set_title(lab, fontsize=9); ax.set_xticks([]); ax.set_yticks([])
fig.suptitle("Spectrogramme mel (temps →, fréquence ↑)"); plt.tight_layout(); plt.show()


# In[6]:


# --- Signature spectrale et volume sonore par classe (25 fichiers par classe)
profile, loud = {}, []
for lab in names:
    files = df[df.label == lab].path
    P = []
    for p in files.sample(min(25, len(files)), random_state=0):
        w, _ = librosa.load(p, sr=SR, duration=10)
        P.append(librosa.power_to_db(librosa.feature.melspectrogram(y=w, sr=SR, n_mels=64)).mean(1))
        loud.append((lab, 20 * np.log10(np.sqrt(np.mean(w ** 2)) + 1e-9)))
    profile[lab] = np.mean(P, 0)

fig, ax = plt.subplots(1, 2, figsize=(14, 4.5))
for lab in names: ax[0].plot(profile[lab], label=lab)
ax[0].set(title="Spectre moyen par classe", xlabel="bande mel (grave → aigu)", ylabel="dB"); ax[0].legend(fontsize=7)
pd.DataFrame(loud, columns=["label", "rms_db"]).boxplot(column="rms_db", by="label", ax=ax[1], rot=75)
ax[1].set(title="Volume sonore (RMS) par classe", xlabel="", ylabel="dB"); plt.suptitle("")
plt.tight_layout(); plt.show()


# **À retenir de l'EDA**
# - Le dataset brut contient 13 dossiers ; les 4 dossiers de pannes combinées sont ignorés → **9 classes, 949 fichiers**.
# - Les classes sont **déséquilibrées** (`normal_engine_idle` ≈ 28 % des fichiers contre ≈ 6 % pour `dead_battery`) : on suit donc le **F1 macro** et pas seulement l'accuracy.
# - Les durées, les fréquences d'échantillonnage et la part de fichiers tronqués par AST sont affichées ci-dessus ; les classes dont les spectres moyens se ressemblent sont celles qu'on s'attend à voir confondues.
# - Les fichiers sont nommés `<classe>_<numéro>` sans identifiant d'enregistrement : voir la section suivante.

# ## 3. Groupes anti-fuite et split train / val / test
# Des fichiers consécutifs d'une même classe se ressemblent beaucoup plus que des fichiers pris au hasard (probablement des morceaux d'un même enregistrement). Un split aléatoire les mélangerait entre train et test et gonflerait les scores. On construit donc des **groupes = classe + bloc de `BLOCK` numéros**, et pour chaque classe ~10 % des blocs vont au test, ~10 % à la validation, le reste au train. Les 9 classes sont ainsi toujours présentes dans les 3 ensembles.

# In[7]:


df["group"] = df.label + "_" + (df.num // BLOCK).astype(str)
print("blocs par classe :", df.groupby("label").group.nunique().to_dict())

def make_split(seed):
    rng = np.random.default_rng(seed)
    te_g, va_g = [], []
    for _, gdf in df.groupby("label"):
        gs = rng.permutation(np.array(sorted(gdf.group.unique())))
        nt, nv = max(1, round(TEST_FRAC * len(gs))), max(1, round(VAL_FRAC * len(gs)))
        te_g += list(gs[:nt]); va_g += list(gs[nt:nt + nv])
    te_m, va_m = df.group.isin(te_g).values, df.group.isin(va_g).values
    return np.where(~(te_m | va_m))[0], np.where(va_m)[0], np.where(te_m)[0]

tr, va, te = make_split(SEED)

# contrôles anti-fuite
G = df.group.values
assert not (set(G[tr]) & set(G[va])) and not (set(G[tr]) & set(G[te])) and not (set(G[va]) & set(G[te])), "groupe partagé"
assert all(len(np.unique(y[i])) == len(names) for i in (tr, va, te)), "classe manquante dans un ensemble"
print("train/val/test :", len(tr), len(va), len(te), "— contrôles OK")
print(pd.DataFrame({"train": df.label.iloc[tr].value_counts(), "val": df.label.iloc[va].value_counts(),
                    "test": df.label.iloc[te].value_counts()}).fillna(0).astype(int).to_string())


# ## 4. Augmentation (uniquement sur le train)

# In[8]:


freq_mask, time_mask = T.FrequencyMasking(16), T.TimeMasking(48)

def to_mono(a):
    if hasattr(a, "get_all_samples"):                     # datasets >= 4 (torchcodec)
        return a.get_all_samples().data.float().mean(0).numpy()
    w = np.asarray(a["array"], dtype=np.float32)          # datasets < 4
    if w.ndim > 1: w = w.mean(0 if w.shape[0] < w.shape[-1] else 1)
    return w

def wave_aug(w):
    w = w * np.random.uniform(0.7, 1.3)
    w = np.roll(w, np.random.randint(-SR // 4, SR // 4))
    w = w + np.random.randn(len(w)) * np.random.uniform(0, 0.005) * (np.abs(w).max() + 1e-8)
    return w.astype(np.float32)

def spec_aug(x):                                          # x : (temps, fréquence)
    x = x.T.unsqueeze(0)
    return time_mask(freq_mask(x)).squeeze(0).T

def make_transform(train):
    def fn(batch):
        waves = [to_mono(a) for a in batch["audio"]]
        if train: waves = [wave_aug(w) for w in waves]
        if IS_AST:
            x = fe(waves, sampling_rate=SR, return_tensors="pt")[KEY]
            if train:
                x = torch.stack([spec_aug(s) if random.random() < 0.8 else s for s in x])
        else:
            x = fe(waves, sampling_rate=SR, max_length=int(SR * MAX_SEC), truncation=True,
                   padding="max_length", return_tensors="pt")[KEY]
        return {KEY: x, "labels": batch["label"]}
    return fn

def make_dataset(idx, train):
    sub = df.iloc[idx]
    d = Dataset.from_dict({"audio": sub.path.tolist(), "label": sub.y.tolist()}
                          ).cast_column("audio", Audio(sampling_rate=SR))
    d.set_transform(make_transform(train))
    return d

ds = DatasetDict(train=make_dataset(tr, True), val=make_dataset(va, False), test=make_dataset(te, False))


# ## 5. Modèle et entraînement

# In[9]:


model = AutoModelForAudioClassification.from_pretrained(
    CKPT, num_labels=len(names), label2id=label2id, id2label=id2label, ignore_mismatched_sizes=True)

def compute_metrics(p):
    pr = np.argmax(p.predictions, 1)
    return {"accuracy": accuracy_score(p.label_ids, pr), "f1": f1_score(p.label_ids, pr, average="macro")}

class HeadLRTrainer(Trainer):
    """AdamW avec LR plus grand pour la tête et sans weight decay sur biais / LayerNorm."""
    def create_optimizer(self):
        if self.optimizer is None:
            groups = {}
            for n, p in self.model.named_parameters():
                if not p.requires_grad: continue
                is_head = ("classifier" in n) or ("projector" in n)
                groups.setdefault((is_head, p.ndim == 1), []).append(p)
            self.optimizer = torch.optim.AdamW([
                {"params": ps, "lr": self.args.learning_rate * (HEAD_LR_MULT if h else 1.0),
                 "weight_decay": 0.0 if nd else self.args.weight_decay}
                for (h, nd), ps in groups.items()])
        return self.optimizer

bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
args = TrainingArguments(
    output_dir="car-audio-v3", eval_strategy="epoch", save_strategy="epoch",
    learning_rate=BODY_LR, per_device_train_batch_size=BS, per_device_eval_batch_size=16,
    gradient_accumulation_steps=GA, num_train_epochs=EPOCHS, warmup_steps=10,
    lr_scheduler_type="cosine", weight_decay=0.01, label_smoothing_factor=0.1,
    bf16=bf16, fp16=torch.cuda.is_available() and not bf16, logging_steps=10,
    load_best_model_at_end=True, metric_for_best_model="f1", greater_is_better=True,
    save_total_limit=2, remove_unused_columns=False, dataloader_num_workers=NUM_WORKERS,
    seed=SEED, report_to="none")

trainer = HeadLRTrainer(model=model, args=args, train_dataset=ds["train"], eval_dataset=ds["val"],
                        processing_class=fe, compute_metrics=compute_metrics,
                        callbacks=[EarlyStoppingCallback(early_stopping_patience=PATIENCE)])
trainer.train()


# ## 6. Test (une seule évaluation, avec le meilleur modèle choisi sur la validation)
# L'intervalle de confiance est calculé en rééchantillonnant les **blocs** (et non les fichiers), car les fichiers d'un même bloc sont corrélés.

# In[10]:


pred = trainer.predict(ds["test"], metric_key_prefix="test")
yp, yt = pred.predictions.argmax(1), pred.label_ids
print(f"Test : accuracy={accuracy_score(yt, yp):.3f}  macro-F1={f1_score(yt, yp, average='macro'):.3f}")

groups, rng, accs = G[te], np.random.default_rng(0), []
by_group = {g: np.where(groups == g)[0] for g in np.unique(groups)}
for _ in range(2000):
    ii = np.concatenate([by_group[g] for g in rng.choice(list(by_group), len(by_group))])
    accs.append((yt[ii] == yp[ii]).mean())
print(f"IC 95 % de l'accuracy (par bloc, {len(by_group)} blocs de test) : [{np.percentile(accs, 2.5):.3f}, {np.percentile(accs, 97.5):.3f}]\n")

print(classification_report(yt, yp, labels=range(len(names)), target_names=names, zero_division=0))
cm = confusion_matrix(yt, yp, labels=range(len(names)))
fig, ax = plt.subplots(figsize=(7, 6))
ax.imshow(cm, cmap="Blues")
ax.set_xticks(range(len(names))); ax.set_xticklabels(names, rotation=75, ha="right")
ax.set_yticks(range(len(names))); ax.set_yticklabels(names)
for i in range(len(names)):
    for j in range(len(names)):
        ax.text(j, i, cm[i, j], ha="center", va="center", color="white" if cm[i, j] > cm.max() / 2 else "black")
ax.set_xlabel("prédit"); ax.set_ylabel("réel"); plt.tight_layout(); plt.show()

trainer.save_model("car-audio-v3-best"); fe.save_pretrained("car-audio-v3-best")

