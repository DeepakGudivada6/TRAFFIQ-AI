"""
TRAFFIQ AI - Asynchronous Video Analysis Job Manager
----------------------------------------------------
Manages isolated temporary directories, background worker threads, progress
reporting, cooperative cancellation, retention TTL cleanup, and explicit deletion.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

logger = logging.getLogger("traffiq.jobs")

SAFE_JOB_ID_RE = re.compile(r"^[a-f0-9]{12,32}$")
SAFE_PLATE_FILE_RE = re.compile(r"^plate_[0-9]{4,}\.jpg$")

DEFAULT_RETENTION_SECONDS = int(os.environ.get("CV_JOB_RETENTION_SECONDS", "3600"))
DEFAULT_MAX_STORED_JOBS = int(os.environ.get("CV_MAX_STORED_JOBS", "12"))


def get_jobs_root() -> Path:
    custom = (os.environ.get("CV_TEMP_DIR") or "").strip()
    root = Path(custom) if custom else Path(tempfile.gettempdir()) / "traffiq_cv_jobs"
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


@dataclass
class AnalysisJob:
    job_id: str
    filename: str
    work_dir: Path
    original_video_path: Path
    processed_video_path: Path
    plates_dir: Path
    params: Dict[str, Any]
    status: str = "queued"  # queued | validating | processing | encoding | completed | failed | cancelled
    stage: str = "Queued for analysis"
    progress_pct: float = 0.0
    current_frame: int = 0
    total_target_frames: int = 0
    message: str = "Video validated and queued."
    error: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    cancel_event: threading.Event = field(default_factory=threading.Event)
    result: Optional[Dict[str, Any]] = None
    file_size_bytes: int = 0
    retention_seconds: int = DEFAULT_RETENTION_SECONDS

    def to_status_dict(self) -> Dict[str, Any]:
        elapsed = None
        if self.started_at is not None:
            end = self.completed_at if self.completed_at is not None else time.time()
            elapsed = round(max(0.0, end - self.started_at), 2)
        return {
            "jobId": self.job_id,
            "filename": self.filename,
            "fileSizeBytes": self.file_size_bytes,
            "status": self.status,
            "stage": self.stage,
            "progressPct": round(max(0.0, min(100.0, self.progress_pct)), 1),
            "currentFrame": self.current_frame,
            "totalTargetFrames": self.total_target_frames,
            "message": self.message,
            "error": self.error,
            "parameters": self.params,
            "createdAt": self.created_at,
            "startedAt": self.started_at,
            "completedAt": self.completed_at,
            "elapsedSec": elapsed,
            "hasProcessedVideo": self.processed_video_path.is_file()
            and self.processed_video_path.stat().st_size > 1024,
            "hasOriginalVideo": self.original_video_path.is_file()
            and self.original_video_path.stat().st_size > 1024,
            "retentionExpiresAt": (
                self.completed_at + self.retention_seconds
                if self.completed_at is not None
                else self.created_at + self.retention_seconds
            ),
            "plateCount": (
                len(self.result.get("plateResults", [])) if isinstance(self.result, dict) else 0
            ),
        }


class JobManager:
    """In-memory registry backed by isolated per-job temp directories."""

    def __init__(
        self,
        retention_seconds: int = DEFAULT_RETENTION_SECONDS,
        max_jobs: int = DEFAULT_MAX_STORED_JOBS,
    ) -> None:
        self._lock = threading.Lock()
        self._jobs: Dict[str, AnalysisJob] = {}
        self.retention_seconds = max(60, int(retention_seconds))
        self.max_jobs = max(2, int(max_jobs))
        self.root = get_jobs_root()
        self._cleanup_stale_dirs()

    def _cleanup_stale_dirs(self) -> None:
        """Remove leftover temp dirs from prior crashed runs."""
        now = time.time()
        try:
            for entry in self.root.iterdir():
                if not entry.is_dir() or not SAFE_JOB_ID_RE.match(entry.name):
                    continue
                age = now - entry.stat().st_mtime
                if age > self.retention_seconds:
                    shutil.rmtree(entry, ignore_errors=True)
        except OSError:
            pass

    def prune_expired(self) -> int:
        """Delete expired finished jobs and enforce max stored job count."""
        now = time.time()
        to_delete: List[str] = []
        with self._lock:
            for jid, job in self._jobs.items():
                if job.status in ("queued", "validating", "processing", "encoding"):
                    continue
                ref_ts = job.completed_at or job.created_at
                if (now - ref_ts) > self.retention_seconds:
                    to_delete.append(jid)

            # Enforce max finished jobs cap (oldest first)
            finished = sorted(
                [
                    j
                    for j in self._jobs.values()
                    if j.status in ("completed", "failed", "cancelled")
                    and j.job_id not in to_delete
                ],
                key=lambda j: j.created_at,
            )
            overflow = len(finished) - self.max_jobs
            if overflow > 0:
                to_delete.extend(j.job_id for j in finished[:overflow])

        removed = 0
        for jid in to_delete:
            if self.delete_job(jid):
                removed += 1
        return removed

    def create_job(self, filename: str, params: Dict[str, Any]) -> AnalysisJob:
        self.prune_expired()
        job_id = uuid.uuid4().hex[:16]
        work_dir = (self.root / job_id).resolve()
        # Strict containment check
        if self.root not in work_dir.parents:
            raise RuntimeError("Invalid job directory path.")
        plates_dir = work_dir / "plates"
        work_dir.mkdir(parents=True, exist_ok=True)
        plates_dir.mkdir(parents=True, exist_ok=True)

        job = AnalysisJob(
            job_id=job_id,
            filename=filename,
            work_dir=work_dir,
            original_video_path=work_dir / "original.mp4",
            processed_video_path=work_dir / "processed.mp4",
            plates_dir=plates_dir,
            params=params,
            retention_seconds=self.retention_seconds,
        )
        with self._lock:
            self._jobs[job_id] = job
        return job

    def start_job(
        self,
        job: AnalysisJob,
        runner: Callable[[AnalysisJob, Callable[..., None]], Dict[str, Any]],
    ) -> None:
        def update_progress(
            *,
            status: Optional[str] = None,
            stage: Optional[str] = None,
            progress_pct: Optional[float] = None,
            current_frame: Optional[int] = None,
            total_target_frames: Optional[int] = None,
            message: Optional[str] = None,
        ) -> None:
            with self._lock:
                if job.cancel_event.is_set() and status not in ("cancelled", "failed"):
                    return
                if status is not None:
                    job.status = status
                if stage is not None:
                    job.stage = stage
                if progress_pct is not None:
                    job.progress_pct = progress_pct
                if current_frame is not None:
                    job.current_frame = current_frame
                if total_target_frames is not None:
                    job.total_target_frames = total_target_frames
                if message is not None:
                    job.message = message

        def _worker() -> None:
            with self._lock:
                job.started_at = time.time()
                job.status = "validating"
                job.stage = "Validating uploaded video"
            try:
                result = runner(job, update_progress)
                with self._lock:
                    if job.cancel_event.is_set():
                        job.status = "cancelled"
                        job.stage = "Cancelled by operator"
                        job.message = "Analysis cancelled."
                        job.completed_at = time.time()
                    else:
                        job.result = result
                        job.status = "completed"
                        job.stage = "Completed"
                        job.progress_pct = 100.0
                        job.message = "Analysis complete."
                        job.completed_at = time.time()
            except InterruptedError:
                with self._lock:
                    job.status = "cancelled"
                    job.stage = "Cancelled by operator"
                    job.message = "Analysis cancelled before completion."
                    job.completed_at = time.time()
            except ValueError as exc:
                logger.warning("Job %s validation error: %s", job.job_id, exc)
                with self._lock:
                    job.status = "failed"
                    job.stage = "Failed"
                    job.error = str(exc)
                    job.message = str(exc)
                    job.completed_at = time.time()
            except Exception as exc:
                logger.exception("Job %s failed unexpectedly", job.job_id)
                with self._lock:
                    job.status = "failed"
                    job.stage = "Failed"
                    # Safe public error message without stack traces or internal paths
                    job.error = f"Video analysis failed ({exc.__class__.__name__}). Check video format and try again."
                    job.message = job.error
                    job.completed_at = time.time()

        t = threading.Thread(target=_worker, name=f"cv-job-{job.job_id}", daemon=True)
        t.start()

    def get_job(self, job_id: str) -> Optional[AnalysisJob]:
        if not SAFE_JOB_ID_RE.match(job_id or ""):
            return None
        with self._lock:
            return self._jobs.get(job_id)

    def list_jobs(self) -> List[Dict[str, Any]]:
        self.prune_expired()
        with self._lock:
            ordered = sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)
            return [j.to_status_dict() for j in ordered]

    def cancel_job(self, job_id: str) -> Optional[AnalysisJob]:
        job = self.get_job(job_id)
        if not job:
            return None
        job.cancel_event.set()
        with self._lock:
            if job.status in ("queued", "validating", "processing", "encoding"):
                job.stage = "Cancelling..."
                job.message = "Cancellation requested."
        return job

    def delete_job(self, job_id: str) -> bool:
        if not SAFE_JOB_ID_RE.match(job_id or ""):
            return False
        with self._lock:
            job = self._jobs.pop(job_id, None)
        if job is None:
            return False
        job.cancel_event.set()
        try:
            if job.work_dir.exists() and self.root in job.work_dir.parents:
                shutil.rmtree(job.work_dir, ignore_errors=True)
        except OSError as exc:
            logger.warning("Failed deleting job dir %s: %s", job_id, exc)
        return True

    def resolve_plate_crop(self, job_id: str, plate_filename: str) -> Optional[Path]:
        if not SAFE_PLATE_FILE_RE.match(plate_filename or ""):
            return None
        job = self.get_job(job_id)
        if not job:
            return None
        candidate = (job.plates_dir / plate_filename).resolve()
        if job.plates_dir.resolve() not in candidate.parents:
            return None
        if not candidate.is_file():
            return None
        return candidate
