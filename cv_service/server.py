"""
TRAFFIQ AI - Computer Vision FastAPI Server
-------------------------------------------
Runs locally or on any Python/Docker host (CPU or CUDA GPU).
Zero cloud inference APIs, zero fabricated detections, zero owner lookups.

Start locally:
    python cv_service/server.py
Production / Docker:
    uvicorn server:app --host 0.0.0.0 --port ${PORT:-8001}
"""

from __future__ import annotations

import csv
import hmac
import io
import json
import logging
import os
import re
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass

from detector import LocalYoloDetector, ModelUnavailableError, get_runtime_status, validate_mp4_magic_bytes
from jobs import AnalysisJob, JobManager
from violations import analyze_video_violations, resolve_helmet_model_path

logging.basicConfig(
    level=os.environ.get("CV_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("traffiq.server")

MAX_UPLOAD_BYTES = int(os.environ.get("CV_MAX_UPLOAD_BYTES", str(100 * 1024 * 1024)))
SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")
CV_API_KEY = (os.environ.get("CV_API_KEY") or "").strip()

raw_origins = (os.environ.get("CV_ALLOWED_ORIGINS") or "").strip()
ALLOWED_ORIGINS: List[str] = (
    [o.strip() for o in raw_origins.split(",") if o.strip()]
    if raw_origins
    else ["http://localhost:3000", "http://127.0.0.1:3000"]
)

detector = LocalYoloDetector()
job_manager = JobManager()


def _sanitize_filename(name: str | None) -> str:
    base = Path(name or "uploaded.mp4").name
    cleaned = SAFE_NAME_RE.sub("_", base).strip("._")
    if not cleaned.lower().endswith(".mp4"):
        cleaned = f"{cleaned or 'video'}.mp4"
    return cleaned[:100]


def _escape_csv_cell(val: Any) -> str:
    s = str("" if val is None else val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r") and not re.match(r"^[+-]?\d+(\.\d+)?%?$", s):
        return f"'{s}"
    return s


def _require_api_key(x_cv_api_key: str | None = Header(default=None, alias="X-CV-API-Key")) -> None:
    if not CV_API_KEY:
        return
    if not x_cv_api_key or not hmac.compare_digest(x_cv_api_key, CV_API_KEY):
        raise HTTPException(status_code=401, detail="Unauthorized: valid X-CV-API-Key header required.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Preload YOLO vehicle model once at boot when installed (keeps CPU/RAM steady)
    preload = (os.environ.get("CV_PRELOAD_MODEL", "true")).lower() != "false"
    if preload:
        st = detector.warm_up()
        logger.info(
            "CV service boot complete (ready=%s, vehicleModel=%s, plateModel=%s, ocr=%s, device=%s)",
            st.get("ready"),
            st.get("modelFilename"),
            st.get("plateModelAvailable"),
            st.get("ocrEngine"),
            st.get("device"),
        )
    yield


app = FastAPI(
    title="TRAFFIQ AI Computer Vision Service",
    version="2.0.0",
    description=(
        "Real OpenCV + Ultralytics YOLO vehicle detection, ByteTrack tracking, "
        "number-plate detection + OCR (no owner lookup), and virtual-line counting."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CV-API-Key", "Range"],
    expose_headers=["Content-Range", "Accept-Ranges", "Content-Length", "Content-Disposition"],
)


async def _stream_upload_to_file(upload: UploadFile, dest_path: Path) -> int:
    total_bytes = 0
    try:
        with dest_path.open("wb") as out:
            while True:
                chunk = await upload.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Video exceeds the maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                    )
                out.write(chunk)
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Could not read uploaded video file.") from exc
    return total_bytes


# ---------------------------------------------------------------------------
# Health & Runtime Diagnostics
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    status = get_runtime_status()
    return {
        "ok": True,
        "service": "traffiq-cv",
        "version": "2.0.0",
        "ready": status["ready"],
        "device": status["device"],
        "cudaAvailable": status["cudaAvailable"],
        "plateModelAvailable": status["plateModelAvailable"],
        "ocrAvailable": status["ocrAvailable"],
        "ocrEngine": status["ocrEngine"],
        "ffmpegAvailable": status["ffmpegAvailable"],
        "authRequired": bool(CV_API_KEY),
    }


@app.get("/status")
def status(model: str | None = None):
    data = get_runtime_status(model)
    helmet_path = resolve_helmet_model_path()
    data["helmetModelAvailable"] = helmet_path is not None
    data["helmetModelFilename"] = helmet_path.name if helmet_path else None
    data["retentionSeconds"] = job_manager.retention_seconds
    data["authRequired"] = bool(CV_API_KEY)
    return data


# ---------------------------------------------------------------------------
# Asynchronous Job Pipeline (Recommended for all uploads)
# ---------------------------------------------------------------------------

@app.post("/jobs", status_code=202, dependencies=[Depends(_require_api_key)])
async def create_analysis_job(
    video: UploadFile = File(...),
    conf: float = Form(0.30),
    line_y: float = Form(0.62),
    sample_fps: float = Form(3.0),
    max_frames: int = Form(180),
    enable_plates: bool = Form(True),
    model: str | None = Form(None),
):
    safe_name = _sanitize_filename(video.filename)
    if not (video.filename or "").lower().endswith(".mp4"):
        await video.close()
        raise HTTPException(status_code=400, detail="Only .mp4 video files are supported.")

    rt_status = get_runtime_status(model)
    if not rt_status["ready"]:
        await video.close()
        return JSONResponse(
            status_code=503,
            content={
                "error": "CV detection model is unavailable on this backend. Install dependencies and pretrained weights.",
                "status": rt_status,
            },
        )

    params: Dict[str, Any] = {
        "conf": max(0.10, min(0.95, float(conf))),
        "lineY": max(0.15, min(0.85, float(line_y))),
        "sampleFps": max(0.5, min(10.0, float(sample_fps))),
        "maxFrames": max(10, min(600, int(max_frames))),
        "enablePlates": bool(enable_plates),
        "model": model or rt_status["modelFilename"],
    }

    job = job_manager.create_job(safe_name, params)
    try:
        total_bytes = await _stream_upload_to_file(video, job.original_video_path)
    except Exception:
        job_manager.delete_job(job.job_id)
        raise
    finally:
        await video.close()

    if total_bytes < 1024:
        job_manager.delete_job(job.job_id)
        raise HTTPException(status_code=400, detail="Uploaded video file is empty or too small.")

    if not validate_mp4_magic_bytes(job.original_video_path):
        job_manager.delete_job(job.job_id)
        raise HTTPException(
            status_code=400,
            detail="Invalid MP4 container signature. Please upload a valid .mp4 video file.",
        )

    job.file_size_bytes = total_bytes

    def _run(target_job: AnalysisJob, progress_cb):
        return detector.analyze_video(
            video_path=target_job.original_video_path,
            original_filename=target_job.filename,
            conf_threshold=target_job.params["conf"],
            line_y_ratio=target_job.params["lineY"],
            sample_fps=target_job.params["sampleFps"],
            max_frames=target_job.params["maxFrames"],
            max_preview_frames=24,
            explicit_model=model,
            enable_plates=target_job.params["enablePlates"],
            output_video_path=target_job.processed_video_path,
            plates_dir=target_job.plates_dir,
            job_id=target_job.job_id,
            progress_callback=progress_cb,
            cancel_event=target_job.cancel_event,
        )

    job_manager.start_job(job, _run)
    logger.info("Queued analysis job %s (%s, %.2f MB)", job.job_id, safe_name, total_bytes / (1024 * 1024))
    return job.to_status_dict()


@app.get("/jobs", dependencies=[Depends(_require_api_key)])
def list_analysis_jobs():
    return {"jobs": job_manager.list_jobs(), "retentionSeconds": job_manager.retention_seconds}


@app.get("/jobs/{job_id}", dependencies=[Depends(_require_api_key)])
def get_analysis_job(job_id: str):
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found or expired.")
    return job.to_status_dict()


@app.get("/jobs/{job_id}/result", dependencies=[Depends(_require_api_key)])
def get_analysis_result(job_id: str):
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found or expired.")
    if job.status in ("queued", "validating", "processing", "encoding"):
        return JSONResponse(status_code=202, content=job.to_status_dict())
    if job.status == "cancelled":
        raise HTTPException(status_code=409, detail="Analysis job was cancelled.")
    if job.status == "failed" or job.result is None:
        raise HTTPException(status_code=422, detail=job.error or "Analysis job did not produce results.")
    return job.result


@app.get("/jobs/{job_id}/video/processed", dependencies=[Depends(_require_api_key)])
def get_processed_video(job_id: str):
    job = job_manager.get_job(job_id)
    if not job or not job.processed_video_path.is_file():
        raise HTTPException(status_code=404, detail="Processed video not available for this job.")
    return FileResponse(
        path=str(job.processed_video_path),
        media_type="video/mp4",
        filename=f"processed_{job.filename}",
    )


@app.get("/jobs/{job_id}/video/original", dependencies=[Depends(_require_api_key)])
def get_original_video(job_id: str):
    job = job_manager.get_job(job_id)
    if not job or not job.original_video_path.is_file():
        raise HTTPException(status_code=404, detail="Original video not available for this job.")
    return FileResponse(
        path=str(job.original_video_path),
        media_type="video/mp4",
        filename=job.filename,
    )


@app.get("/jobs/{job_id}/plates/{plate_filename}", dependencies=[Depends(_require_api_key)])
def get_plate_crop(job_id: str, plate_filename: str):
    crop_path = job_manager.resolve_plate_crop(job_id, plate_filename)
    if crop_path is None:
        raise HTTPException(status_code=404, detail="Plate crop not found or expired.")
    return FileResponse(path=str(crop_path), media_type="image/jpeg")


@app.post("/jobs/{job_id}/cancel", dependencies=[Depends(_require_api_key)])
def cancel_analysis_job(job_id: str):
    job = job_manager.cancel_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found or expired.")
    return job.to_status_dict()


@app.delete("/jobs/{job_id}", dependencies=[Depends(_require_api_key)])
def delete_analysis_job(job_id: str):
    deleted = job_manager.delete_job(job_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Analysis job not found or already deleted.")
    return {"ok": True, "deletedJobId": job_id}


@app.get("/jobs/{job_id}/export", dependencies=[Depends(_require_api_key)])
def export_analysis_result(job_id: str, format: str = Query("json", pattern="^(json|csv)$")):
    job = job_manager.get_job(job_id)
    if not job or job.status != "completed" or job.result is None:
        raise HTTPException(status_code=404, detail="Completed analysis result not found.")

    stem = job.filename.rsplit(".", 1)[0]
    if format == "json":
        payload = {k: v for k, v in job.result.items() if k != "previewFrames"}
        body = json.dumps(payload, indent=2)
        return Response(
            content=body,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="traffiq-analysis-{stem}.json"'},
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "RecordType",
            "TrackID",
            "VehicleCategory",
            "PlateText",
            "RawOcrText",
            "OcrConfidence",
            "ReviewStatus",
            "NeedsManualReview",
            "TimestampSec",
            "FrameIndex",
            "DetectionConfidence",
            "CrossedLine",
            "CrossDirection",
            "Notes",
        ]
    )
    for p in job.result.get("plateResults", []):
        writer.writerow(
            [
                _escape_csv_cell(x)
                for x in [
                    "PLATE",
                    p.get("trackId"),
                    p.get("vehicleCategory"),
                    p.get("plateText"),
                    p.get("rawOcrText"),
                    p.get("ocrConfidence"),
                    p.get("reviewStatus"),
                    p.get("needsManualReview"),
                    p.get("timestampSec"),
                    p.get("frameIndex"),
                    p.get("detectorConfidence"),
                    "",
                    "",
                    p.get("qualityNote"),
                ]
            ]
        )
    for fr in job.result.get("frames", []):
        for d in fr.get("detections", []):
            writer.writerow(
                [
                    _escape_csv_cell(x)
                    for x in [
                        "DETECTION",
                        d.get("trackId"),
                        d.get("category"),
                        "",
                        "",
                        "",
                        "",
                        "",
                        fr.get("timestampSec"),
                        fr.get("frameIndex"),
                        d.get("confidence"),
                        "yes" if d.get("crossedLine") else "no",
                        d.get("crossDirection") or "",
                        "",
                    ]
                ]
            )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="traffiq-analysis-{stem}.csv"'},
    )


# ---------------------------------------------------------------------------
# Synchronous Legacy Endpoints (Preserved for backwards compatibility)
# ---------------------------------------------------------------------------

@app.post("/analyze", dependencies=[Depends(_require_api_key)])
async def analyze(
    video: UploadFile = File(...),
    conf: float = Form(0.30),
    line_y: float = Form(0.62),
    sample_fps: float = Form(3.0),
    max_frames: int = Form(180),
    enable_plates: bool = Form(True),
    model: str | None = Form(None),
):
    safe_name = _sanitize_filename(video.filename)
    if not (video.filename or "").lower().endswith(".mp4"):
        await video.close()
        raise HTTPException(status_code=400, detail="Only .mp4 video files are supported.")

    rt_status = get_runtime_status(model)
    if not rt_status["ready"]:
        await video.close()
        return JSONResponse(
            status_code=503,
            content={
                "error": "Local CV model is unavailable. Install dependencies and download official YOLO weights locally.",
                "status": rt_status,
            },
        )

    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(prefix="traffiq_cv_", suffix=".mp4", delete=False) as tmp:
            tmp_path = Path(tmp.name)
        total_bytes = await _stream_upload_to_file(video, tmp_path)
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
            enable_plates=enable_plates,
        )
        return result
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


@app.post("/analyze-violations", dependencies=[Depends(_require_api_key)])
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
    if not (video.filename or "").lower().endswith(".mp4"):
        await video.close()
        raise HTTPException(status_code=400, detail="Only .mp4 video files are supported.")

    rt_status = get_runtime_status()
    if not rt_status["ready"]:
        await video.close()
        return JSONResponse(
            status_code=503,
            content={
                "error": "Local CV model is unavailable. Install dependencies and download official YOLO weights locally.",
                "status": rt_status,
            },
        )

    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(prefix="traffiq_vio_", suffix=".mp4", delete=False) as tmp:
            tmp_path = Path(tmp.name)
        total_bytes = await _stream_upload_to_file(video, tmp_path)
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

    host = os.environ.get("CV_SERVICE_HOST", "0.0.0.0")
    port = int(os.environ.get("PORT") or os.environ.get("CV_SERVICE_PORT") or "8001")
    logger.info("TRAFFIQ AI CV Service starting on http://%s:%d", host, port)
    uvicorn.run(app, host=host, port=port)
