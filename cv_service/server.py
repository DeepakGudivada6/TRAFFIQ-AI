"""
TRAFFIQ AI - Local Computer Vision FastAPI Server
-------------------------------------------------
Runs strictly locally (default http://127.0.0.1:8001).
Zero cloud APIs, zero fabricated detections.
Start locally with:
    python cv_service/server.py
or:
    uvicorn cv_service.server:app --host 127.0.0.1 --port 8001
"""

from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from detector import LocalYoloDetector, ModelUnavailableError, get_runtime_status
from violations import analyze_video_violations, resolve_helmet_model_path

MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB strict cap
SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")

app = FastAPI(
    title="TRAFFIQ AI Local Computer Vision Service",
    version="1.0.0",
    description="Local OpenCV + YOLO vehicle detection, tracking, and virtual-line counting.",
)

# Restrict CORS strictly to local development origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

detector = LocalYoloDetector()


def _sanitize_filename(name: str | None) -> str:
    base = Path(name or "uploaded.mp4").name
    cleaned = SAFE_NAME_RE.sub("_", base).strip("._")
    if not cleaned.lower().endswith(".mp4"):
        cleaned = f"{cleaned or 'video'}.mp4"
    return cleaned[:100]


@app.get("/health")
def health():
    status = get_runtime_status()
    return {
        "ok": True,
        "ready": status["ready"],
        "device": status["device"],
        "cudaAvailable": status["cudaAvailable"],
    }


@app.get("/status")
def status(model: str | None = None):
    data = get_runtime_status(model)
    helmet_path = resolve_helmet_model_path()
    data["helmetModelAvailable"] = helmet_path is not None
    data["helmetModelFilename"] = helmet_path.name if helmet_path else None
    return data


@app.post("/analyze")
async def analyze(
    video: UploadFile = File(...),
    conf: float = Form(0.30),
    line_y: float = Form(0.62),
    sample_fps: float = Form(3.0),
    max_frames: int = Form(180),
    model: str | None = Form(None),
):
    safe_name = _sanitize_filename(video.filename)
    if not safe_name.lower().endswith(".mp4"):
        raise HTTPException(status_code=400, detail="Only .mp4 video files are supported.")

    # Fail fast with transparent 503 if OpenCV, Ultralytics, or local weights are missing
    rt_status = get_runtime_status(model)
    if not rt_status["ready"]:
        return JSONResponse(
            status_code=503,
            content={
                "error": "Local CV model is unavailable. Install dependencies and download official YOLO weights locally.",
                "status": rt_status,
            },
        )

    # Stream upload to an isolated temporary file with strict byte-size enforcement
    tmp_path: Path | None = None
    total_bytes = 0
    try:
        with tempfile.NamedTemporaryFile(prefix="traffiq_cv_", suffix=".mp4", delete=False) as tmp:
            tmp_path = Path(tmp.name)
            while True:
                chunk = await video.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Video exceeds the maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                    )
                tmp.write(chunk)

        if total_bytes < 1024:
            raise HTTPException(status_code=400, detail="Uploaded video file is empty or corrupted.")

        result = detector.analyze_video(
            video_path=tmp_path,
            original_filename=safe_name,
            conf_threshold=conf,
            line_y_ratio=line_y,
            sample_fps=sample_fps,
            max_frames=max_frames,
            explicit_model=model,
        )
        return result
    except ModelUnavailableError as exc:
        return JSONResponse(
            status_code=503,
            content={"error": str(exc), "status": exc.status},
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        await video.close()
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


@app.post("/analyze-violations")
async def analyze_violations_endpoint(
    video: UploadFile = File(...),
    camera_id: str = Form("cam-local-01"),
    signal_state: str = Form("RED"),
    stop_line_y: float = Form(0.62),
    expected_direction: str = Form("down"),
    conf: float = Form(0.30),
    sample_fps: float = Form(4.0),
    max_frames: int = Form(180),
):
    safe_name = _sanitize_filename(video.filename)
    if not safe_name.lower().endswith(".mp4"):
        raise HTTPException(status_code=400, detail="Only .mp4 video files are supported.")

    rt_status = get_runtime_status()
    if not rt_status["ready"]:
        return JSONResponse(
            status_code=503,
            content={
                "error": "Local CV model is unavailable. Install dependencies and download official YOLO weights locally.",
                "status": rt_status,
            },
        )

    tmp_path: Path | None = None
    total_bytes = 0
    try:
        with tempfile.NamedTemporaryFile(prefix="traffiq_vio_", suffix=".mp4", delete=False) as tmp:
            tmp_path = Path(tmp.name)
            while True:
                chunk = await video.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Video exceeds 100 MB limit.")
                tmp.write(chunk)

        if total_bytes < 1024:
            raise HTTPException(status_code=400, detail="Uploaded video file is empty or corrupted.")

        safe_cam = SAFE_NAME_RE.sub("_", camera_id or "cam-local-01")[:40]
        return analyze_video_violations(
            video_path=tmp_path,
            original_filename=safe_name,
            camera_id=safe_cam or "cam-local-01",
            signal_state=signal_state,
            stop_line_y=stop_line_y,
            expected_direction=expected_direction,
            conf_threshold=conf,
            sample_fps=sample_fps,
            max_frames=max_frames,
        )
    except ModelUnavailableError as exc:
        return JSONResponse(status_code=503, content={"error": str(exc), "status": exc.status})
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        await video.close()
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("CV_SERVICE_HOST", "127.0.0.1")
    port = int(os.environ.get("CV_SERVICE_PORT", "8001"))
    print(f"TRAFFIQ AI Local CV Service starting on http://{host}:{port}")
    uvicorn.run(app, host=host, port=port)
