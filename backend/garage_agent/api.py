"""HTTP API for the mobile app.

  uvicorn garage_agent.api:app --host 0.0.0.0 --port 8000

POST /api/diagnoses              multipart: payload (JSON, see schemas.DiagnoseRequest), photo?, audio?
                                 -> {"id", "status": "queued"}; the graph runs in the background
GET  /api/diagnoses/{id}         -> {"status": queued|running|needs_info|done|error, "steps": [...], "result"?}
GET  /api/diagnoses/{id}/report.pdf | /photo | /audio
POST /api/diagnose               same input, waits for the result (scripts / tests)
GET  /api/catalog/makes, /api/catalog/models?make=...
GET  /api/health                 status of the LLM, retrieval API, decision model, vision and audio models
Keep this service on the local network: reports quote copyrighted manual text.
"""
from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import ValidationError

from . import __version__, decision, device, knowledge
from .config import env, settings
from .graph import NODES, run
from .perception import audio_ast, vlm, yolo
from .rag_client import RagClient
from .schemas import DiagnoseRequest

logging.basicConfig(level=env("LOG_LEVEL", "INFO"), format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("garage.api")

def _warm_up():
    """Load the vision and audio models at start-up so the first diagnosis does not pay for it."""
    try:
        if yolo.available():
            yolo.model()
        if audio_ast.available():
            audio_ast._load()
        log.info("models warmed up (yolo=%s, audio=%s)", yolo.available(), audio_ast.available())
    except Exception:
        log.exception("warm-up failed (models will load on first use)")


@asynccontextmanager
async def lifespan(_app):
    if env("WARMUP", "true").lower() in ("1", "true", "yes"):
        threading.Thread(target=_warm_up, daemon=True).start()
    yield


app = FastAPI(title="UnderHood — multi-agent pre-diagnosis", version=__version__, lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

RUNS = Path(settings.runs_dir)
RUNS.mkdir(parents=True, exist_ok=True)
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=int(env("MAX_PARALLEL_JOBS", 2)))

PHOTO_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".heic"}
AUDIO_EXT = {".m4a", ".mp4", ".aac", ".wav", ".mp3", ".3gp", ".amr", ".ogg", ".opus", ".webm", ".caf", ".flac"}


def auth(x_api_key: str | None = Header(default=None)):
    if settings.api_key and x_api_key != settings.api_key:
        raise HTTPException(401, "invalid or missing X-API-Key")


def _set(job_id, **kw):
    with _jobs_lock:
        _jobs.setdefault(job_id, {}).update(kw, updated=time.time())


MIME_EXT = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic",
            "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/m4a": ".m4a", "audio/aac": ".aac", "audio/mpeg": ".mp3",
            "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/webm": ".webm", "audio/ogg": ".ogg",
            "audio/3gpp": ".3gp", "video/mp4": ".m4a", "video/webm": ".webm"}


def _save_upload(up: UploadFile | None, folder: Path, stem: str, allowed: set[str]):
    if up is None:
        return None
    ext = Path(up.filename or "").suffix.lower()
    if ext not in allowed:          # missing or odd file name: trust the content type
        ext = MIME_EXT.get((up.content_type or "").split(";")[0].strip().lower(), ext or ".bin")
    if ext not in allowed:
        raise HTTPException(415, f"unsupported file type {ext}")
    data = up.file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"file larger than {settings.max_upload_mb} MB")
    if not data:
        return None
    path = folder / f"{stem}{ext}"
    path.write_bytes(data)
    return str(path)


def _parse(payload: str) -> dict:
    try:
        return DiagnoseRequest.model_validate(json.loads(payload or "{}")).model_dump()
    except (ValueError, ValidationError) as e:
        raise HTTPException(422, f"invalid payload: {str(e)[:300]}")


def _partial(state):
    """What each finished agent already knows, so the app can animate results while the graph runs."""
    p = {}
    v = state.get("vision") or {}
    if v:
        p["vision"] = {"status": v.get("status"), "image_size": v.get("image_size"),
                       "lights": [{k: d.get(k) for k in ("light_id", "short", "name_fr", "name_en", "confidence",
                                                         "box", "colour")} for d in v.get("lights", [])]}
    a = state.get("audio") or {}
    if a:
        p["audio"] = {k: a.get(k) for k in ("status", "label", "p", "top", "context", "flags", "envelope",
                                            "has_spectrogram", "meaning_fr", "meaning_en")}
    r = state.get("retrieval") or {}
    if r:
        ev = r.get("evidence", {})
        p["retrieval"] = {"filter_used": r.get("filter_used"), "n_sources": len(ev.get("S", [])),
                          "sources": [s.get("header") for s in ev.get("S", [])][:6],
                          "dtc": [d.get("code") for d in ev.get("D", [])],
                          "lights": [{"light_id": l["light_id"], "urgency": l["urgency"]} for l in ev.get("L", [])]}
    d = state.get("diagnosis") or {}
    if d:
        p["diagnosis"] = {"n_hypotheses": len(d.get("hypotheses", [])), "urgency": d.get("urgency")}
    c = state.get("critic") or {}
    if c:
        p["critic"] = {k: c.get(k) for k in ("status", "urgency", "overall_confidence")}
    veh = state.get("vehicle") or {}
    if veh:
        p["vehicle"] = {k: veh.get(k) for k in ("make", "model", "year")}
    return p


def _execute(job_id, req, photo, audio):
    _set(job_id, status="running", started=time.time())

    def on_step(node, state):
        done = [p["node"] for p in state.get("progress", [])]
        _set(job_id, steps=done, stage=node, partial=_partial(state))
    try:
        result, _ = run(req, photo, audio, request_id=job_id, on_step=on_step)
        _set(job_id, status=result["status"], result=result, finished=time.time())
    except Exception as e:
        log.exception("job %s failed", job_id)
        _set(job_id, status="error", error=f"{type(e).__name__}: {str(e)[:300]}", finished=time.time())


def _new_job(payload, photo, audio):
    req = _parse(payload)
    job_id = uuid.uuid4().hex[:12]
    folder = RUNS / job_id
    folder.mkdir(parents=True, exist_ok=True)
    photo_path = _save_upload(photo, folder, "upload_photo", PHOTO_EXT)
    audio_path = _save_upload(audio, folder, "engine_recording", AUDIO_EXT)
    (folder / "request.json").write_text(json.dumps(req, ensure_ascii=False, indent=1), encoding="utf-8")
    _set(job_id, id=job_id, status="queued", steps=[], stage=None, created=time.time())
    return job_id, req, photo_path, audio_path


@app.post("/api/diagnoses", dependencies=[Depends(auth)])
def create_diagnosis(payload: str = Form("{}"), photo: UploadFile | None = File(None),
                     audio: UploadFile | None = File(None)):
    job_id, req, p, a = _new_job(payload, photo, audio)
    _pool.submit(_execute, job_id, req, p, a)
    return {"id": job_id, "status": "queued", "nodes": NODES}


@app.post("/api/diagnose", dependencies=[Depends(auth)])
def diagnose_sync(payload: str = Form("{}"), photo: UploadFile | None = File(None),
                  audio: UploadFile | None = File(None)):
    job_id, req, p, a = _new_job(payload, photo, audio)
    _execute(job_id, req, p, a)
    return _job_view(job_id)


def _job_view(job_id):
    with _jobs_lock:
        job = dict(_jobs.get(job_id) or {})
    if not job:                                   # after a restart: finished runs are on disk
        f = RUNS / job_id / "result.json"
        if not f.exists():
            raise HTTPException(404, "unknown diagnosis id")
        result = json.loads(f.read_text(encoding="utf-8"))
        job = {"id": job_id, "status": result["status"], "result": result, "steps": NODES}
    job.pop("updated", None)
    return job


@app.get("/api/diagnoses/{job_id}", dependencies=[Depends(auth)])
def get_diagnosis(job_id: str):
    return _job_view(job_id)


def _file(job_id, names):
    folder = (RUNS / job_id).resolve()
    if RUNS.resolve() not in folder.parents:
        raise HTTPException(400, "bad id")
    for n in names:
        hits = sorted(folder.glob(n))
        if hits:
            return hits[0]
    raise HTTPException(404, "file not found")


@app.get("/api/diagnoses/{job_id}/report.pdf", dependencies=[Depends(auth)])
def report_pdf(job_id: str):
    return FileResponse(_file(job_id, ["work_order.pdf"]), media_type="application/pdf",
                        filename=f"ordre_de_travail_{job_id}.pdf")


@app.get("/api/diagnoses/{job_id}/photo", dependencies=[Depends(auth)])
def photo(job_id: str, raw: bool = False):
    """Annotated photo, or with ?raw=1 the normalised photo (the app draws its own animated boxes on it)."""
    names = ["photo.jpg"] if raw else ["photo_annotated.jpg", "photo.jpg"]
    return FileResponse(_file(job_id, names), media_type="image/jpeg")


@app.get("/api/diagnoses/{job_id}/spectrogram.png", dependencies=[Depends(auth)])
def spectrogram(job_id: str):
    return FileResponse(_file(job_id, ["spectrogram.png"]), media_type="image/png")


@app.get("/api/diagnoses/{job_id}/audio", dependencies=[Depends(auth)])
def audio(job_id: str):
    return FileResponse(_file(job_id, ["engine_recording.*"]))


@app.get("/api/catalog/makes")
def catalog_makes():
    return knowledge.makes()


@app.get("/api/catalog/models")
def catalog_models(make: str):
    return knowledge.models_of(make)


def _llm_health():
    cfg = settings.role("diagnose")
    if not cfg["base_url"]:
        return {"configured": False, "ok": False}
    try:
        with httpx.Client(timeout=4) as c:
            r = c.get(cfg["base_url"].rstrip("/") + "/models", headers={"Authorization": f'Bearer {cfg["api_key"]}'})
        models = [m.get("id") for m in r.json().get("data", [])] if r.status_code == 200 else []
        return {"configured": True, "ok": r.status_code == 200, "base_url": cfg["base_url"], "model": cfg["model"],
                "model_served": cfg["model"] in models if models else None}
    except Exception as e:
        return {"configured": True, "ok": False, "base_url": cfg["base_url"], "error": str(e)[:150]}


@app.get("/api/health")
def health():
    return {"ok": True, "version": __version__,
            "llm": _llm_health(), "rag": RagClient().health(), "decision": decision.health(),
            "vision": {"backend": settings.vision_backend, "yolo_weights": yolo.available(), "vlm": vlm.available()},
            "audio": {"available": audio_ast.available(), "model_dir": settings.audio_model_dir},
            # heavy models loaded in THIS process (lazy: empty until first use) and where they sit; the decision
            # server and the retrieval service report their own residency in their health sections above
            "resident": device.resident(),
            "device_policy": {"backend_device": settings.backend_device,
                              "perception_min_free_mb": settings.perception_min_free_mb},
            "mechanic_language": settings.mechanic_language}
