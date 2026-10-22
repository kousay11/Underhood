#!/usr/bin/env python3
"""UnderHood: installation CPU/GPU et services locaux, Linux/Windows."""

from __future__ import annotations
import argparse
import contextlib
import getpass
import hashlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATE = ROOT / ".garage"
WIN = os.name == "nt"
PYTHON = ROOT / ".venv" / ("Scripts/python.exe" if WIN else "bin/python")
QURL = "http://127.0.0.1:6333"
COLLECTION = "manuals_structure"
PORTS = {"rag": 8010, "backend": 8000, "mobile": 8081}
HEALTH = {"rag": "/health", "backend": "/api/health", "mobile": "/status"}


class GarageError(Exception):
    pass


def run(args, **kw):
    return subprocess.run([str(x) for x in args], check=True, **kw)


def output(args):
    return run(args, capture_output=True, text=True).stdout.strip()


def read_json(p):
    return json.loads(p.read_text()) if p.exists() else {}


def save_json(p, data):
    p.parent.mkdir(parents=True, exist_ok=True)
    temp = p.with_suffix(p.suffix + ".tmp")
    temp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    temp.replace(p)


def request(url, data=None, method=None, timeout=15):
    if not url.startswith("http"):
        url = QURL + url
    req = urllib.request.Request(
        url,
        data=None if data is None else json.dumps(data).encode(),
        method=method,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def disk_check(p, size):
    p.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(p).free < size:
        raise GarageError(f"Espace insuffisant: {size / 2**30:.1f} Gio requis dans {p}")


def verify(p, spec):
    if p.stat().st_size != spec["size"] or digest(p) != spec["sha256"]:
        raise GarageError(f"Taille/SHA-256 incorrect: {p}")


def acquire(spec, source=None):
    name = spec["name"]
    if Path(name).name != name or "\\" in name:
        raise GarageError("Nom de fichier invalide.")
    if source:
        p = source / name
        verify(p, spec)
        return p
    p = STATE / "downloads" / name
    if p.exists():
        verify(p, spec)
        return p
    if not spec.get("url"):
        raise GarageError(
            "Release non publiée: fournir --assets-dir contenant manifest.json et les fichiers."
        )
    disk_check(p.parent, spec["size"] + 256 * 2**20)
    temp = p.with_suffix(p.suffix + ".part")
    with urllib.request.urlopen(spec["url"], timeout=60) as src, temp.open("wb") as dst:
        shutil.copyfileobj(src, dst, 1024 * 1024)
    verify(temp, spec)
    temp.replace(p)
    return p


def extract_models(archive):
    with zipfile.ZipFile(archive) as z:
        disk_check(ROOT, sum(x.file_size for x in z.infolist()) + 256 * 2**20)
        for i in z.infolist():
            n = i.filename
            allowed = (
                n == "models/best.pt"
                or n.startswith("models/car-audio-v3-best/")
                or n
                in (
                    "knowledge/vehicle_catalog.csv",
                    "knowledge/glossary.json",
                    "knowledge/obdex_generic.min.json.gz",
                    "knowledge/warning_light_rules.json",
                    "knowledge/OBDEX_LICENSE-DATA.txt",
                )
            )
            if (
                not allowed
                or ".." in Path(n).parts
                or "\\" in n
                or n.startswith("/")
                or (i.external_attr >> 16) & 0o170000 == 0o120000
            ):
                raise GarageError(f"Entrée archive interdite: {n}")
        for i in z.infolist():
            if i.is_dir():
                continue
            p = ROOT / i.filename
            if not p.resolve().is_relative_to(ROOT.resolve()):
                raise GarageError("Extraction hors projet via lien symbolique refusée.")
            if p.exists():
                with z.open(i) as f:
                    expected = hashlib.file_digest(f, "sha256").hexdigest()
                if digest(p) != expected:
                    raise GarageError(f"Modèle existant différent, conservé: {p}")
            else:
                p.parent.mkdir(parents=True, exist_ok=True)
                temp = p.with_suffix(p.suffix + ".part")
                with z.open(i) as src, temp.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                temp.replace(p)


def env_read(p):
    result = {}
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                result[k.strip()] = v.strip().strip("\"'")
    return result


def env_write(p, values):
    lines = p.read_text(encoding="utf-8").splitlines() if p.exists() else []
    remaining = dict(values)
    for i, line in enumerate(lines):
        if "=" in line and not line.lstrip().startswith("#"):
            k = line.split("=", 1)[0].strip()
            if k in remaining:
                lines[i] = f"{k}={remaining.pop(k)}"
    lines.extend(f"{k}={v}" for k, v in remaining.items())
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=p.parent)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.replace(temp, p)
    if not WIN:
        p.chmod(0o600)


def state():
    return read_json(STATE / "services.json")


def set_state(s):
    save_json(STATE / "services.json", s)


def occupied(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


def alive(rec):
    import psutil

    try:
        p = psutil.Process(rec["pid"])
        return (
            abs(p.create_time() - rec["created"]) < 0.01
            and p.is_running()
            and p.status() != psutil.STATUS_ZOMBIE
        )
    except (psutil.Error, KeyError):
        return False


def stop_process(rec):
    import psutil

    if not alive(rec):
        return
    p = psutil.Process(rec["pid"])
    procs = p.children(recursive=True) + [p]
    for child in procs:
        with contextlib.suppress(psutil.Error):
            child.terminate()
    _, remaining = psutil.wait_procs(procs, timeout=10)
    for child in remaining:
        with contextlib.suppress(psutil.Error):
            child.kill()


def collection_info(url=QURL):
    try:
        return request(url + "/collections/" + COLLECTION)["result"]
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def validate_collection(info, m, exact=False):
    params = info["config"]["params"]
    if params["vectors"].get("dense", {}).get(
        "size"
    ) != 1024 or "sparse" not in params.get("sparse_vectors", {}):
        raise GarageError(
            "Collection incompatible dense 1024 / sparse; aucune modification."
        )
    if not info.get("points_count"):
        raise GarageError("Collection existante vide; écrasement automatique refusé.")
    if exact and info["points_count"] != m["points_count"]:
        raise GarageError("Nombre de points restaurés incorrect.")


def same_storage_mount(source):
    # Docker Desktop exposes C:\... as /run/desktop/mnt/host/c/... on some versions.
    if WIN:

        def norm(value):
            value = str(value).replace("\\", "/").lower().rstrip("/")
            for prefix in ("/run/desktop/mnt/host/", "/host_mnt/"):
                if value.startswith(prefix):
                    rest = value[len(prefix) :]
                    return rest[0] + ":/" + rest[2:]
            return value

        return norm(source) == norm(ROOT / "qdrant/storage")
    return Path(source).resolve() == (ROOT / "qdrant/storage").resolve()


def ensure_qdrant(m):
    found = output(["docker", "ps", "-aq", "--filter", "name=^/ga-qdrant$"])
    if found:
        c = json.loads(output(["docker", "inspect", "ga-qdrant"]))[0]
        mounts = [x for x in c["Mounts"] if x["Destination"] == "/qdrant/storage"]
        if not mounts or not same_storage_mount(mounts[0]["Source"]):
            raise GarageError(
                "ga-qdrant appartient à un autre dossier; renommer ce conteneur avant installation."
            )
        if not c["State"]["Running"]:
            if occupied(6333):
                raise GarageError("Port 6333 occupé par un autre service.")
            run(["docker", "start", c["Id"]])
            s = state()
            s["qdrant"] = {"id": c["Id"]}
            set_state(s)
    else:
        if occupied(6333) or occupied(6334):
            raise GarageError("Ports Qdrant occupés par un service externe.")
        env = dict(
            os.environ, GARAGE_QDRANT_IMAGE="qdrant/qdrant:v" + m["qdrant_version"]
        )
        run(
            [
                "docker",
                "compose",
                "-p",
                "underhood-" + hashlib.sha256(str(ROOT).encode()).hexdigest()[:8],
                "-f",
                ROOT / "qdrant/docker-compose.yml",
                "up",
                "-d",
            ],
            env=env,
        )
        s = state()
        s["qdrant"] = {
            "id": output(["docker", "inspect", "--format", "{{.Id}}", "ga-qdrant"])
        }
        set_state(s)
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        try:
            version = request("/", timeout=3)["version"]
            if version != m["qdrant_version"]:
                raise GarageError(
                    f"Qdrant {version} actif; version requise {m['qdrant_version']}. Migration explicite nécessaire."
                )
            return
        except (OSError, ValueError):
            time.sleep(1)
    raise GarageError("Qdrant indisponible après 90 secondes.")


def restore(snapshot, url=QURL):
    import http.client
    from urllib.parse import urlsplit

    u = urlsplit(url)
    boundary = "underhood-snapshot-upload"
    head = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="snapshot"; filename="data.snapshot"\r\nContent-Type: application/octet-stream\r\n\r\n'
    ).encode()
    tail = f"\r\n--{boundary}--\r\n".encode()
    conn = http.client.HTTPConnection(u.hostname, u.port, timeout=600)
    try:
        conn.putrequest(
            "POST",
            f"/collections/{COLLECTION}/snapshots/upload?priority=snapshot&wait=true",
        )
        conn.putheader("Content-Type", f"multipart/form-data; boundary={boundary}")
        conn.putheader(
            "Content-Length", str(len(head) + snapshot.stat().st_size + len(tail))
        )
        conn.endheaders()
        conn.send(head)
        with snapshot.open("rb") as f:
            for block in iter(lambda: f.read(1024 * 1024), b""):
                conn.send(block)
        conn.send(tail)
        r = conn.getresponse()
        body = r.read()
        if r.status != 200:
            raise GarageError(f"Restauration HTTP {r.status}: {body[:200]!r}")
    finally:
        conn.close()


def manifest_for(args):
    source = (
        Path(args.assets_dir).resolve() if getattr(args, "assets_dir", None) else None
    )
    p = source / "manifest.json" if source else ROOT / "scripts/assets-manifest.json"
    m = read_json(p)
    if m.get("schema") != 1 or m.get("collection") != COLLECTION:
        raise GarageError(f"Manifeste absent/incompatible: {p}")
    return m, source


def configure(profile):
    p = ROOT / "backend/.env"
    if not p.exists():
        shutil.copyfile(ROOT / "backend/.env.example", p)
    if env_read(ROOT / "backend/.env.local"):
        raise GarageError(
            "Intégrer backend/.env.local dans .env avant setup: ses priorités peuvent masquer le profil."
        )
    key = os.environ.get("LLM_API_KEY") or env_read(p).get("LLM_API_KEY", "")
    if not key.startswith("sk-or-"):
        if not sys.stdin.isatty():
            raise GarageError(
                "Renseigner LLM_API_KEY dans backend/.env ou lancer setup dans un terminal interactif."
            )
        key = getpass.getpass("Clé OpenRouter (masquée): ").strip()
    if not key.startswith("sk-or-"):
        raise GarageError("Clé OpenRouter absente ou format incorrect.")
    env_write(
        p,
        {
            "LLM_BASE_URL": "https://openrouter.ai/api/v1",
            "LLM_MODEL": "inclusionai/ling-3.1-flash",
            "LLM_API_KEY": key,
            "DECISION_BACKEND": "openrouter",
            "DECISION_BASE_URL": "https://openrouter.ai/api/v1",
            "DECISION_MODEL": "liquid/d1",
            "DECISION_FALLBACK": "llm",
            "RAG_BASE_URL": "http://127.0.0.1:8010",
            "RAG_COLLECTION": COLLECTION,
            "RAG_RERANK": str(profile == "gpu").lower(),
            "VISION_BACKEND": "yolo",
            "YOLO_WEIGHTS": "../models/best.pt",
            "AUDIO_MODEL_DIR": "../models/car-audio-v3-best",
            "BACKEND_DEVICE": "auto" if profile == "gpu" else "cpu",
            "YOLO_DEVICE": "" if profile == "gpu" else "cpu",
            "HF_HOME": str(ROOT / ".cache/huggingface"),
            "WARMUP": "true",
        },
    )
    env_write(
        ROOT / "retrieval/.env",
        {
            "QDRANT_URL": QURL,
            "GA_COLLECTION": COLLECTION,
            "GA_EMBED_MODEL": "bge-m3",
            "GA_RERANKER": "bge-m3" if profile == "gpu" else "none",
            "GA_DEVICE": "" if profile == "gpu" else "cpu",
            "GA_MIN_FREE_MB": "3000",
            "GA_DATA_DIR": str(ROOT / "knowledge"),
            "HF_HOME": str(ROOT / ".cache/huggingface"),
            "HF_HUB_OFFLINE": "1",
        },
    )


def setup(args):
    m, source = manifest_for(args)
    if not m.get("assets"):
        raise GarageError(
            "Fichiers non préparés: prepare-release ou --assets-dir requis."
        )
    if (
        not source
        and not m["assets"]["models"].get("url")
        and not (STATE / "downloads" / m["assets"]["models"]["name"]).exists()
    ):
        raise GarageError(
            "Release non publiée: fournir --assets-dir avant installation."
        )
    for tool in ["git", "node", "npm", "docker"]:
        if not shutil.which(tool):
            raise GarageError(f"Prérequis absent: {tool}.")
    node = tuple(map(int, output(["node", "--version"]).lstrip("v").split(".")))
    if not (node[0] == 24 and node >= (24, 3, 0)):
        raise GarageError(
            "Installer Node.js 24 >=24.3.0, retenu pour cette distribution."
        )
    if sys.version_info[:2] != (3, 12):
        raise GarageError("Utiliser Python 3.12.")
    run(["docker", "compose", "version"])
    run(["docker", "info"], stdout=subprocess.DEVNULL)
    if state() and any(k in PORTS for k in state()):
        # Check through the installed environment, not the bootstrap interpreter.
        code = 'import sys; sys.path.insert(0,"scripts"); import garage; sys.exit(any(garage.alive(r) for k,r in garage.state().items() if k in garage.PORTS))'
        if subprocess.call([str(PYTHON), "-c", code], cwd=ROOT):
            raise GarageError("Arrêter les services gérés avant setup.")
    if occupied(8000) or occupied(8010) or occupied(8081):
        raise GarageError(
            "Arrêter backend, RAG et Expo avant setup; la base Qdrant peut rester active."
        )
    disk_check(
        ROOT,
        3 * 2**30 if PYTHON.exists() else (18 if args.profile == "gpu" else 12) * 2**30,
    )
    if not PYTHON.exists():
        run([sys.executable, "-m", "venv", ROOT / ".venv"])
    index = "cu128" if args.profile == "gpu" else "cpu"
    run(
        [
            PYTHON,
            "-m",
            "pip",
            "install",
            "torch==2.11.0+" + index,
            "torchvision==0.26.0+" + index,
            "--index-url",
            "https://download.pytorch.org/whl/" + index,
        ]
    )
    run(
        [
            PYTHON,
            "-m",
            "pip",
            "install",
            "-r",
            ROOT / "backend/requirements.txt",
            "-r",
            ROOT / "retrieval/requirements.txt",
            "-c",
            ROOT / "scripts/constraints.txt",
            "psutil==7.2.2",
        ]
    )
    run([PYTHON, "-m", "pip", "check"])
    if args.profile == "gpu":
        run(
            [
                PYTHON,
                "-c",
                'import torch; assert torch.cuda.is_available(), "CUDA indisponible: vérifier pilote"; x=torch.ones((64,64),device="cuda"); assert (x@x)[0,0].item()==64; print(torch.cuda.get_device_name(0))',
            ]
        )
    run([shutil.which("npm"), "ci"], cwd=ROOT / "mobile")
    configure(args.profile)
    extract_models(acquire(m["assets"]["models"], source))
    ensure_qdrant(m)
    info = collection_info()
    if info:
        validate_collection(info, m)
        print("Collection existante conservée:", info["points_count"], "points.")
    else:
        snapshot = acquire(m["assets"]["snapshot"], source)
        disk_check(ROOT / "qdrant", snapshot.stat().st_size * 3)
        restore(snapshot)
        validate_collection(collection_info(), m, exact=True)
    env = dict(
        os.environ,
        HF_HOME=str(ROOT / ".cache/huggingface"),
        HF_HUB_OFFLINE="0",
        HF_HUB_DISABLE_XET="1",
    )
    for model in m["huggingface"]:
        if model["role"] == "reranker" and args.profile == "cpu":
            continue
        run(
            [
                PYTHON,
                "-c",
                'import sys; from huggingface_hub import snapshot_download; snapshot_download(sys.argv[1], revision=sys.argv[2], allow_patterns=["*.json","*.safetensors","*.model","*.txt"])',
                model["repo"],
                model["revision"],
            ],
            env=env,
        )
    env_write(
        ROOT / "retrieval/.env",
        {
            "GA_EMBED_REVISION": next(
                x["revision"] for x in m["huggingface"] if x["role"] == "embedder"
            ),
            "GA_RERANK_REVISION": next(
                x["revision"] for x in m["huggingface"] if x["role"] == "reranker"
            ),
        },
    )
    run([PYTHON, ROOT / "scripts/check_models.py", "--profile", args.profile])
    save_json(STATE / "config.json", {"profile": args.profile, "manifest": m})
    print(
        "Installation terminée; lancer start. Aucun embedding documentaire recalculé."
    )


def service_env(name):
    env = dict(os.environ)
    if name != "mobile":
        env.update(
            env_read(ROOT / ("retrieval/.env" if name == "rag" else "backend/.env"))
        )
    if name == "mobile":
        env = {
            k: v
            for k, v in env.items()
            if not k.endswith("API_KEY")
            and k not in ("HF_TOKEN", "GITHUB_TOKEN", "GH_TOKEN")
        }
    if name == "rag" and not env.get("GA_DEVICE"):
        env.pop("GA_DEVICE", None)
    return env


def wait_service(name, rec, timeout=300):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not alive(rec):
            raise GarageError(f"{name} arrêté; consulter logs --service {name}.")
        try:
            with urllib.request.urlopen(
                f"http://127.0.0.1:{PORTS[name]}{HEALTH[name]}",
                timeout=25 if name == "backend" else 5,
            ) as r:
                if r.status == 200:
                    return
        except (OSError, ValueError):
            pass
        time.sleep(1)
    raise GarageError(f"{name}: délai dépassé; consulter logs --service {name}.")


def start(args):
    import psutil

    cfg = read_json(STATE / "config.json")
    if not cfg:
        raise GarageError("Exécuter setup avant start.")
    ensure_qdrant(cfg["manifest"])
    info = collection_info()
    if not info:
        raise GarageError("Collection absente: setup pour restaurer.")
    validate_collection(info, cfg["manifest"])
    ip = args.host_ip
    if ip:
        socket.inet_aton(ip)
    else:
        candidates = sorted(
            {
                a.address
                for xs in psutil.net_if_addrs().values()
                for a in xs
                if a.family == socket.AF_INET
                and not a.address.startswith(("127.", "169.254."))
            }
        )
        if len(candidates) != 1:
            raise GarageError("Préciser --host-ip parmi: " + ", ".join(candidates))
        ip = candidates[0]
    commands = {
        "rag": (
            [
                PYTHON,
                "-m",
                "uvicorn",
                "embed_api:app",
                "--host",
                "127.0.0.1",
                "--port",
                "8010",
            ],
            ROOT / "retrieval",
        ),
        "backend": (
            [
                PYTHON,
                "-m",
                "uvicorn",
                "garage_agent.api:app",
                "--host",
                "0.0.0.0",
                "--port",
                "8000",
            ],
            ROOT / "backend",
        ),
        "mobile": (
            [
                shutil.which("node"),
                ROOT / "mobile/node_modules/expo/bin/cli",
                "start",
                "--lan",
                "--port",
                "8081",
            ],
            ROOT / "mobile",
        ),
    }
    for name, (cmd, cwd) in commands.items():
        s = state()
        if name in s and alive(s[name]):
            wait_service(name, s[name])
            print(name, "déjà démarré.")
            continue
        if occupied(PORTS[name]):
            raise GarageError(
                f"Port {PORTS[name]} occupé. Arrêter manuellement le service existant; aucun processus tué."
            )
        env = service_env(name)
        if name == "mobile":
            env.update(REACT_NATIVE_PACKAGER_HOSTNAME=ip, CI="1", BROWSER="none")
        path = STATE / "logs" / (name + ".log")
        path.parent.mkdir(parents=True, exist_ok=True)
        kw = (
            {
                "creationflags": subprocess.CREATE_NEW_PROCESS_GROUP
                | subprocess.DETACHED_PROCESS
            }
            if WIN
            else {"start_new_session": True}
        )
        with path.open("ab") as log:
            p = subprocess.Popen(
                [str(x) for x in cmd],
                cwd=cwd,
                env=env,
                stdout=log,
                stderr=log,
                stdin=subprocess.DEVNULL,
                **kw,
            )
        rec = {"pid": p.pid, "created": psutil.Process(p.pid).create_time()}
        s[name] = rec
        set_state(s)
        wait_service(name, rec)
        print(name, "prêt.", flush=True)
    print(
        f"Frontend PC: http://localhost:8081 | téléphone: http://{ip}:8081\nExpo Go: exp://{ip}:8081 | backend: http://{ip}:8000"
    )


def status(args):
    cfg = read_json(STATE / "config.json")
    print("Profil:", cfg.get("profile", "non configuré"))
    try:
        info = collection_info()
        print(
            "Qdrant:", info["points_count"] if info else "collection absente", "points"
        )
    except (OSError, ValueError):
        print("Qdrant inaccessible")
    s = state()
    for name in PORTS:
        owned = alive(s.get(name, {}))
        try:
            with urllib.request.urlopen(
                f"http://127.0.0.1:{PORTS[name]}{HEALTH[name]}", timeout=20
            ) as r:
                body = r.read()
            data = json.loads(body) if name != "mobile" else body.decode()
            shown = (
                {
                    k: data[k]
                    for k in ("ok", "resident", "device", "reranker", "collection")
                    if k in data
                }
                if isinstance(data, dict)
                else data
            )
            print(name, "(géré)" if owned else "(externe)", shown)
            if cfg.get("profile") == "gpu" and "cpu" in str(shown).lower():
                print("  Repli CPU détecté.")
        except (OSError, ValueError):
            print(name, "actif mais indisponible" if owned else "arrêté")


def stop(args):
    s = state()
    for name in reversed(PORTS):
        if name in s:
            stop_process(s.pop(name))
            set_state(s)
    if "qdrant" in s:
        run(["docker", "stop", s["qdrant"]["id"]])
        s.pop("qdrant")
        set_state(s)
    print("Services gérés arrêtés. Données conservées; services externes non arrêtés.")


def logs(args):
    from collections import deque

    p = STATE / "logs" / (args.service + ".log")
    if not p.exists():
        raise GarageError(f"Pas de logs: {p}")
    with p.open(errors="replace") as f:
        print("".join(deque(f, maxlen=args.lines)), end="")


def prepare_release(args):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", args.version):
        raise GarageError("Version invalide.")
    folder = ROOT / "dist-assets" / args.version
    if folder.exists():
        raise GarageError(f"{folder} existe; choisir une nouvelle version.")
    info = collection_info()
    if not info or not info["points_count"]:
        raise GarageError("Collection source absente ou vide.")
    m = read_json(ROOT / "scripts/assets-manifest.json")
    m.update(
        version=args.version,
        qdrant_version=request("/")["version"],
        points_count=info["points_count"],
        public_release_approved=False,
        restore_verified=False,
    )
    disk_check(folder, 4 * 2**30)
    print("Création snapshot...", flush=True)
    snap = request(
        "/collections/" + COLLECTION + "/snapshots", method="POST", timeout=600
    )["result"]
    target = folder / "manuals_structure.snapshot"
    with (
        urllib.request.urlopen(
            QURL + "/collections/" + COLLECTION + "/snapshots/" + snap["name"],
            timeout=600,
        ) as src,
        target.open("wb") as dst,
    ):
        shutil.copyfileobj(src, dst, 1024 * 1024)
    if collection_info()["points_count"] != info["points_count"]:
        raise GarageError(
            "Collection modifiée pendant export; refaire sans ingestion concurrente."
        )
    archive = folder / "perception-models.zip"
    files = [
        ROOT / "models/best.pt",
        *[
            ROOT / "models/car-audio-v3-best" / n
            for n in ("config.json", "preprocessor_config.json", "model.safetensors")
        ],
        *[
            ROOT / "knowledge" / n
            for n in (
                "vehicle_catalog.csv",
                "glossary.json",
                "obdex_generic.min.json.gz",
                "warning_light_rules.json",
                "OBDEX_LICENSE-DATA.txt",
            )
        ],
    ]
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for p in files:
            if (
                not p.is_file()
                or p.is_symlink()
                or (
                    p.name != "best.pt"
                    and p.suffix not in (".json", ".safetensors", ".csv", ".gz", ".txt")
                )
            ):
                raise GarageError(f"Fichier absent ou non autorisé: {p}")
            if p.suffix in (".json", ".csv", ".txt") and re.search(
                r"sk-or-v1-[0-9a-f]{20,}|sk-[A-Za-z0-9]{32,}|hf_[A-Za-z0-9]{30,}",
                p.read_text(),
            ):
                raise GarageError("Secret potentiel dans fichier distribué: " + p.name)
            z.write(p, p.relative_to(ROOT).as_posix())
    m["assets"] = {
        k: {"name": p.name, "size": p.stat().st_size, "sha256": digest(p), "url": None}
        for k, p in [("snapshot", target), ("models", archive)]
    }
    save_json(folder / "manifest.json", m)
    print("Restauration isolée...", flush=True)
    container = "underhood-verify-" + str(os.getpid())
    image = "qdrant/qdrant:v" + m["qdrant_version"]
    run(
        [
            "docker",
            "run",
            "-d",
            "--rm",
            "--name",
            container,
            "-p",
            "127.0.0.1::6333",
            image,
        ]
    )
    try:
        port = output(["docker", "port", container, "6333/tcp"]).rsplit(":", 1)[1]
        url = "http://127.0.0.1:" + port
        for _ in range(60):
            try:
                request(url + "/", timeout=2)
                break
            except OSError:
                time.sleep(1)
        restore(target, url)
        validate_collection(collection_info(url), m, exact=True)
        point = request(
            url + "/collections/" + COLLECTION + "/points/scroll",
            {"limit": 1, "with_vector": True, "with_payload": True},
        )["result"]["points"][0]
        for using in ("dense", "sparse"):
            hits = request(
                url + "/collections/" + COLLECTION + "/points/query",
                {"query": point["vector"][using], "using": using, "limit": 1},
            )["result"]["points"]
            if not hits:
                raise GarageError("Recherche restaurée sans résultat: " + using)
        m["restore_verified"] = True
        save_json(folder / "manifest.json", m)
        save_json(ROOT / "scripts/assets-manifest.json", m)
    finally:
        run(["docker", "stop", container], stdout=subprocess.DEVNULL)
    (folder / "SHA256SUMS").write_text(
        "".join(
            f"{digest(p)}  {p.name}\n"
            for p in [target, archive, folder / "manifest.json"]
        )
    )
    print(
        f"Fichiers prêts: {folder}; restauration vérifiée. Aucune publication, droits à valider."
    )


@contextlib.contextmanager
def lock():
    STATE.mkdir(exist_ok=True)
    f = (STATE / "command.lock").open("a+b")
    try:
        if WIN:
            import msvcrt

            if f.tell() == 0:
                f.write(b"0")
                f.flush()
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        raise GarageError("Une autre commande garage est en cours.")
    try:
        yield
    finally:
        f.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("setup")
    p.add_argument("--profile", choices=["cpu", "gpu"], required=True)
    p.add_argument("--assets-dir")
    p = sub.add_parser("start")
    p.add_argument("--host-ip")
    sub.add_parser("status")
    sub.add_parser("stop")
    p = sub.add_parser("logs")
    p.add_argument("--service", choices=list(PORTS), required=True)
    p.add_argument("--lines", type=int, default=80)
    p = sub.add_parser("prepare-release")
    p.add_argument("--version", required=True)
    args = parser.parse_args()
    if (
        args.command in ("start", "stop", "status")
        and Path(sys.prefix).resolve() != (ROOT / ".venv").resolve()
    ):
        if not PYTHON.exists():
            parser.error("Exécuter setup avant cette commande.")
        return subprocess.call(
            [str(PYTHON), str(Path(__file__).resolve()), *sys.argv[1:]]
        )
    try:
        if args.command in ("status", "logs"):
            globals()[args.command](args)
        else:
            with lock():
                globals()[args.command.replace("-", "_")](args)
        return 0
    except (GarageError, OSError, subprocess.CalledProcessError, ValueError) as e:
        print(f"Erreur: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
