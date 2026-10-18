"""The backend service: the agent graph as the ONLY diagnostic engine (PRD section B).

  PYTHONPATH=backend .venv/bin/python -m uvicorn server:app --host 0.0.0.0 --port 8011   # from the repo root (model paths are CWD-relative)

Public interface (the web proxy prefix is /diag; the thin UI talks only to the backend):
  POST /diag/run             multipart -> SSE stream: node events (intake -> vision/audio
                             -> diagnostic -> critic -> writer), then an `interrupt` event
                             (missing info) or a final `report` event (report id, not the PDF).
  POST /diag/resume          run id + answer -> the paused run continues (graph checkpointer:
                             perception work is not re-run).
  GET  /diag/reports/{id}.pdf  the report PDF the writer stored on disk.
  GET  /diag/health          liveness + which heavy models are currently resident.

One run = one thread_id (= the run id). The graph's InMemorySaver keeps the run's state
between the /diag/run stream and the /diag/resume stream of the same run.
"""
import asyncio
import json
import os
import re
import uuid
from pathlib import Path
from typing import Protocol

# Pre-import once, cleanly, at service startup: the parallel perception nodes (vision fan-out +
# audio fan-out) each lazily import torchvision.transforms (ultralytics' predict path and
# transformers' image processing). Two threads racing the first import can grab the module
# mid-initialization ("cannot import name 'InterpolationMode' from partially initialized
# module ... circular import"). Importing it here, before any request, removes the race.
import torchvision.transforms  # noqa: F401

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from langchain_core.runnables import RunnableConfig
from langgraph.types import Command

from car_diag import graph as graph_mod
from car_diag import providers
from car_diag.agents.intake import AUDIO_EXT, IMG_EXT
from car_diag.config import settings
from car_diag.models import manager
from car_diag.state import DiagState

SSE_MT = "text/event-stream"
SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
REPORT_ID_RE = re.compile(r"^[a-f0-9]{16}$")

# per-run resume guard: two concurrent /diag/resume on the same thread would both pass the
# `snap.next` check and double-invoke the checkpointer thread
_resume_locks: dict[str, asyncio.Lock] = {}


async def _locked_stream(lock: asyncio.Lock, gen):
    """Hold the resume lock for the whole stream (released when the client disconnects
    too — the response iterator is closed, which runs the finally)."""
    try:
        async for chunk in gen:
            yield chunk
    finally:
        lock.release()


class HealthProvider(Protocol):
    """What the service needs from the model manager (structural: test fakes duck-type it)."""

    def health(self) -> dict: ...


def _plain(obj):
    """Pydantic objects and exotic containers -> JSON-safe primitives (for the SSE payloads)."""
    if hasattr(obj, "model_dump"):
        return obj.model_dump()
    if isinstance(obj, dict):
        return {k: _plain(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_plain(v) for v in obj]
    if isinstance(obj, (set, frozenset)):
        return [_plain(v) for v in sorted(obj)]
    return obj


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"


async def run_stream(g, payload, run_id: str):
    """SSE generator over one run: `node` events, then `interrupt` (paused) or `report`."""
    config: RunnableConfig = {"configurable": {"thread_id": run_id}}
    try:
        async for chunk in g.astream(payload, config, stream_mode="updates"):
            if "__interrupt__" in chunk:
                it = chunk["__interrupt__"][0]
                val = it.value if isinstance(it.value, dict) else {"question": str(it.value)}
                yield _sse("interrupt", {"run_id": run_id, **val})
                return
            for node, update in chunk.items():
                yield _sse("node", {"node": node, "state": _plain(update)})
    except Exception as e:
        yield _sse("error", {"run_id": run_id, "error": str(e)})
        return
    final = g.get_state(config).values or {}
    if final.get("report"):
        data = {"report_id": final.get("report_id"), "urgency": final.get("urgency"),
                "safety_flags": final.get("safety_flags") or [],
                "uncertainty": final.get("uncertainty")}
        rep = _plain(final["report"])
        if isinstance(rep, dict):
            data.update(rep)
        yield _sse("report", data)


def _save_upload(run_id: str, upload: UploadFile | None, exts: set[str], label: str) -> tuple[str | None, str | None]:
    """Store one uploaded file under output_dir/uploads/<run_id>/ -> (path, rejection error).
    Extension is validated here (trust boundary); intake re-validates the saved path."""
    if upload is None or not upload.filename:
        return None, None
    name = Path(upload.filename).name or "upload"
    if os.path.splitext(name)[1].lower() not in exts:
        return None, f"{label} rejected ({name}): expected one of {sorted(exts)}"
    d = Path(settings.output_dir) / "uploads" / run_id
    d.mkdir(parents=True, exist_ok=True)
    p = d / name
    p.write_bytes(upload.file.read())
    return str(p), None


def _measurements(raw: str | None) -> dict | None:
    if not raw:
        return None
    try:
        m = json.loads(raw)
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail=f"measurements must be a JSON object: {e}")
    if not isinstance(m, dict):
        raise HTTPException(status_code=400, detail="measurements must be a JSON object")
    return m


def build_app(compiled_graph=None, model_manager: HealthProvider = manager) -> FastAPI:
    app = FastAPI(title="UnderHood backend")
    g = compiled_graph or graph_mod.graph

    @app.post("/diag/run")
    async def run(text: str = Form(""), vehicle_text: str = Form(""),
                  dtc_codes: list[str] = Form([]), audio_context: str = Form(None),
                  measurements: str = Form(None), language: str = Form("en"),
                  llm_model: str = Form(None), llm_base_url: str = Form(None),
                  llm_api_key: str = Form(None),
                  vlm_model: str = Form(None), vlm_base_url: str = Form(None),
                  vlm_api_key: str = Form(None),
                  image: UploadFile = File(None), audio: UploadFile = File(None)):
        """One multipart diagnosis request -> the SSE stream (PRD B: single upload endpoint).
        Per-run model overrides (llm_*/vlm_*) are validated against the allow-list: unknown
        model -> 400 with the allowed list, never a silent fallback (U-06)."""
        run_id = uuid.uuid4().hex[:16]
        if llm_model or vlm_model:
            al = providers.allowlist()
            try:
                if llm_model:
                    providers.validate_override("llm", llm_model, al)
                if vlm_model:
                    providers.validate_override("vlm", vlm_model, al)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
        overrides = {k: v for k, v in (("llm_model", llm_model), ("llm_base_url", llm_base_url),
                                       ("llm_api_key", llm_api_key),
                                       ("vlm_model", vlm_model), ("vlm_base_url", vlm_base_url),
                                       ("vlm_api_key", vlm_api_key)) if v}
        state: DiagState = {
            "symptoms": text or None,
            "vehicle_text": vehicle_text or None,
            "dtc_codes": [c.upper() for c in dtc_codes],
            "audio_context": audio_context,
            "measurements": _measurements(measurements),
            "language": language,
        }
        if overrides:
            state["model_overrides"] = overrides
        errors: list[str] = []
        image_path, err = _save_upload(run_id, image, IMG_EXT, "image")
        if err:
            errors.append(err)
        audio_path, err = _save_upload(run_id, audio, AUDIO_EXT, "audio")
        if err:
            errors.append(err)
        if image_path:
            state["image_path"] = image_path
        if audio_path:
            state["audio_path"] = audio_path
        if errors:
            state["errors"] = errors
        return StreamingResponse(run_stream(g, state, run_id), media_type=SSE_MT, headers=SSE_HEADERS)

    @app.post("/diag/resume")
    async def resume(run_id: str = Form(...), vehicle_text: str = Form(""), symptoms: str = Form(""),
                     dtc_codes: list[str] = Form([]),
                     image: UploadFile = File(None), audio: UploadFile = File(None)):
        """Answer the intake's interrupt: the same run continues (checkpointer, no re-run)."""
        lock = _resume_locks.setdefault(run_id, asyncio.Lock())
        if lock.locked():
            raise HTTPException(status_code=409, detail="resume already in flight for this run")
        await lock.acquire()   # no await between the check and the acquire -> no race
        config: RunnableConfig = {"configurable": {"thread_id": run_id}}
        snap = g.get_state(config)
        if not snap.next:
            lock.release()
            raise HTTPException(status_code=404, detail="unknown run or run not paused")
        answer: dict = {}
        if vehicle_text:
            answer["vehicle_text"] = vehicle_text
        if symptoms:
            answer["symptoms"] = symptoms
        if dtc_codes:
            answer["dtc_codes"] = [c.upper() for c in dtc_codes]
        errors: list[str] = []
        image_path, err = _save_upload(run_id, image, IMG_EXT, "image")
        if err:
            errors.append(err)
        audio_path, err = _save_upload(run_id, audio, AUDIO_EXT, "audio")
        if err:
            errors.append(err)
        if image_path:
            answer["image_path"] = image_path
        if audio_path:
            answer["audio_path"] = audio_path
        if errors:
            answer["errors"] = errors
        return StreamingResponse(_locked_stream(lock, run_stream(g, Command(resume=answer or None), run_id)),
                                 media_type=SSE_MT, headers=SSE_HEADERS)

    @app.get("/diag/reports/{rid}.pdf")
    def report_pdf(rid: str):
        if not REPORT_ID_RE.match(rid):
            raise HTTPException(status_code=400, detail="bad report id")
        p = Path(settings.output_dir) / f"{rid}.pdf"
        if not p.is_file():
            raise HTTPException(status_code=404, detail="no such report")
        return FileResponse(p, media_type="application/pdf", filename=f"{rid}.pdf")

    @app.get("/diag/models")
    def list_models():
        """The UI picker's source of truth: per role, the configured allow-list (env
        provider + the local model server's models) and the current default (persisted if
        set, else the env provider). Api keys never leave the backend."""
        al = providers.allowlist()
        defaults = providers.read_defaults()
        return {role: {"default": defaults.get(role, entries[0].model)
                       if defaults.get(role) in {e.model for e in entries} else entries[0].model,
                       "allowed": [{"model": e.model, "capabilities": list(e.capabilities),
                                    "source": e.source} for e in entries]}
                for role, entries in al.items()}

    @app.post("/diag/models/default")
    def set_model_default(payload: dict):
        """Persist a role's default (backend-owned file): new runs use it, a per-run
        override still wins for that run only. Unknown model/role -> 400 with the list."""
        role = str(payload.get("role", ""))
        model = str(payload.get("model", ""))
        try:
            providers.validate_override(role, model)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        providers.write_default(role, model)
        return {"ok": True, "role": role, "default": model}

    @app.get("/diag/health")
    def health():
        return model_manager.health()

    return app


app = build_app()
