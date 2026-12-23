"""
TRAFFIQ AI - Local Computer Vision Vehicle Detection & Tracking Engine
----------------------------------------------------------------------
Uses OpenCV + Ultralytics YOLO (e.g. yolo11n.pt or yolov8n.pt) strictly locally.
- Zero cloud APIs or external inference calls.
- Zero fabricated detections: if OpenCV, Ultralytics, or model weights are absent,
  explicitly raises ModelUnavailableError with actionable install instructions.
- Persistent, thread-safe model loading with automatic CPU/CUDA selection.
- ByteTrack multi-object tracking with clean per-video state reset.
- Accurate distinction between unique tracked vehicles (tracking estimate),
  verified virtual-line crossings, and raw frame detections.
- Integrated number-plate detection, OpenCV preprocessing, and OCR pipeline.
- Exports browser-playable H.264 annotated MP4 video (via ffmpeg when installed).
- Maps COCO vehicle classes to TRAFFIQ AI classes:
    2 -> Car
    3 -> Motorcycle
    5 -> Bus
    7 -> Truck
"""

from __future__ import annotations

import base64
import importlib.util
import logging
import os
import platform
import shutil
import subprocess
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from plate_ocr import PlateObservation, PlateRecognitionPipeline

logger = logging.getLogger("traffiq.detector")

# COCO class ID -> TRAFFIQ AI vehicle class
COCO_VEHICLE_CLASSES: Dict[int, str] = {
    2: "Car",
    3: "Motorcycle",
    5: "Bus",
    7: "Truck",
}

CLASS_COLORS_BGR: Dict[str, Tuple[int, int, int]] = {
    "Car": (136, 148, 13),        # Teal (#0D9488)
    "Motorcycle": (11, 158, 245), # Amber (#F59E0B)
    "Bus": (235, 99, 37),         # Royal Blue (#2563EB)
    "Truck": (105, 71, 220),      # Rose/Crimson
}

PLATE_BOX_COLOR_BGR: Tuple[int, int, int] = (212, 182, 6)  # Cyan (#06B6D4)

OFFICIAL_MODELS_INFO: List[Dict[str, str]] = [
    {
        "filename": "yolo11n.pt",
        "label": "YOLO11n (Recommended · Fast, Accurate)",
        "size": "~5.4 MB",
        "url": "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt",
        "cli": "curl -L -o cv_service/models/yolo11n.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt",
    },
    {
        "filename": "yolov8n.pt",
        "label": "YOLOv8n (Lightweight Baseline)",
        "size": "~6.2 MB",
        "url": "https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt",
        "cli": "curl -L -o cv_service/models/yolov8n.pt https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt",
    },
    {
        "filename": "yolo11s.pt",
        "label": "YOLO11s (Higher Accuracy · Best on GPU/Fast CPU)",
        "size": "~18.4 MB",
        "url": "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s.pt",
        "cli": "curl -L -o cv_service/models/yolo11s.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s.pt",
    },
]

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
DEFAULT_MODEL_NAME = os.environ.get("YOLO_MODEL_PATH", "yolo11n.pt")


class ModelUnavailableError(RuntimeError):
    """Raised when required libraries or local YOLO weights are missing."""

    def __init__(self, message: str, status: Dict[str, Any]):
        super().__init__(message)
        self.status = status


def _module_available(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None


def resolve_model_path(explicit_path: Optional[str] = None) -> Tuple[Optional[Path], str]:
    """
    Search strictly inside local allowed locations for YOLO weights.
    Never downloads weights automatically during inference.
    """
    candidate = (explicit_path or DEFAULT_MODEL_NAME).strip()
    if not candidate:
        candidate = "yolo11n.pt"

    p = Path(candidate)
    safe_name = p.name
    if not safe_name.endswith(".pt"):
        return None, safe_name

    allowed_dirs = [MODELS_DIR.resolve(), BASE_DIR.resolve()]
    search_paths: List[Path] = [
        MODELS_DIR / safe_name,
        BASE_DIR / safe_name,
    ]
    for info in OFFICIAL_MODELS_INFO:
        search_paths.append(MODELS_DIR / info["filename"])
        search_paths.append(BASE_DIR / info["filename"])

    for sp in search_paths:
        try:
            resolved = sp.resolve()
            if not any(d in resolved.parents for d in allowed_dirs):
                continue
            if resolved.is_file() and resolved.stat().st_size > 100_000:
                return resolved, resolved.name
        except OSError:
            continue

    return None, safe_name


def get_runtime_status(
    explicit_model: Optional[str] = None,
    include_internal_paths: bool = False,
) -> Dict[str, Any]:
    """Inspect local Python, OpenCV, Ultralytics, PyTorch/CUDA GPU, OCR, ffmpeg, and weights."""
    has_cv2 = _module_available("cv2")
    has_ultralytics = _module_available("ultralytics")
    has_torch = _module_available("torch")
    has_numpy = _module_available("numpy")
    has_lap = _module_available("lap") or _module_available("lapx")
    has_ffmpeg = _ffmpeg_available()

    cv2_version = None
    ultralytics_version = None
    torch_version = None
    cuda_available = False
    gpu_name = None
    gpu_memory_gb = None
    device = "cpu"

    if has_cv2:
        try:
            import cv2  # type: ignore

            cv2_version = getattr(cv2, "__version__", "installed")
        except Exception:
            has_cv2 = False

    if has_ultralytics:
        try:
            import ultralytics  # type: ignore

            ultralytics_version = getattr(ultralytics, "__version__", "installed")
        except Exception:
            has_ultralytics = False

    if has_torch:
        try:
            import torch  # type: ignore

            torch_version = getattr(torch, "__version__", "installed")
            if torch.cuda.is_available():
                cuda_available = True
                device = "cuda:0"
                gpu_name = torch.cuda.get_device_name(0)
                props = torch.cuda.get_device_properties(0)
                gpu_memory_gb = round(props.total_memory / (1024**3), 1)
        except Exception:
            pass

    model_path, requested_name = resolve_model_path(explicit_model)
    weights_found = model_path is not None

    from plate_ocr import get_ocr_engine_status, resolve_plate_model_path

    plate_path, plate_requested = resolve_plate_model_path()
    ocr_info = get_ocr_engine_status()

    missing: List[str] = []
    if not has_cv2:
        missing.append("opencv-python-headless (cv2)")
    if not has_numpy:
        missing.append("numpy")
    if not has_ultralytics:
        missing.append("ultralytics")
    if not weights_found:
        missing.append(f"YOLO weights file ({requested_name} in cv_service/models/)")

    ready = has_cv2 and has_numpy and has_ultralytics and weights_found

    payload: Dict[str, Any] = {
        "serviceOnline": True,
        "ready": ready,
        "pythonVersion": platform.python_version(),
        "os": f"{platform.system()} {platform.release()}",
        "opencvInstalled": has_cv2,
        "opencvVersion": cv2_version,
        "ultralyticsInstalled": has_ultralytics,
        "ultralyticsVersion": ultralytics_version,
        "torchInstalled": has_torch,
        "torchVersion": torch_version,
        "trackerAvailable": has_lap,
        "ffmpegAvailable": has_ffmpeg,
        "device": device,
        "cudaAvailable": cuda_available,
        "gpuName": gpu_name,
        "gpuMemoryGb": gpu_memory_gb,
        "modelWeightsFound": weights_found,
        "modelFilename": model_path.name if model_path else requested_name,
        "modelsDir": "cv_service/models",
        "plateModelAvailable": plate_path is not None,
        "plateModelFilename": plate_path.name if plate_path else plate_requested,
        **ocr_info,
        "missingComponents": missing,
        "supportedClasses": list(COCO_VEHICLE_CLASSES.values()),
        "officialModels": OFFICIAL_MODELS_INFO,
    }
    if include_internal_paths:
        payload["_modelPath"] = str(model_path) if model_path else None
    return payload


def validate_mp4_magic_bytes(file_path: Path) -> bool:
    """Verify MP4/ISOBMFF container signature ('ftyp' box at bytes 4..8)."""
    try:
        with file_path.open("rb") as f:
            header = f.read(12)
        return len(header) >= 12 and header[4:8] == b"ftyp"
    except OSError:
        return False


def _draw_annotations_on_canvas(
    frame_bgr: Any,
    detections: List[Dict[str, Any]],
    plate_boxes: List[Dict[str, Any]],
    line_y_ratio: float,
    unique_count: int,
    crossed_counts: Dict[str, int],
    total_crossings: int,
    density_pct: float,
    timestamp_sec: float,
    cv2_mod: Any,
    max_width: int = 1280,
) -> Any:
    """Draw bounding boxes, class, confidence, track ID, plate boxes, and counting line."""
    h, w = frame_bgr.shape[:2]
    canvas = frame_bgr.copy()

    if w > max_width:
        scale = max_width / float(w)
        new_w = int(w * scale)
        new_h = int(h * scale)
        # Ensure even dimensions for H.264 yuv420p encoding
        new_w -= new_w % 2
        new_h -= new_h % 2
        canvas = cv2_mod.resize(canvas, (max(2, new_w), max(2, new_h)))
        h, w = canvas.shape[:2]
    elif w % 2 != 0 or h % 2 != 0:
        new_w = max(2, w - (w % 2))
        new_h = max(2, h - (h % 2))
        canvas = cv2_mod.resize(canvas, (new_w, new_h))
        h, w = canvas.shape[:2]

    # Draw virtual counting line
    ly = int(line_y_ratio * h)
    cv2_mod.line(canvas, (0, ly), (w, ly), (0, 215, 255), 2, cv2_mod.LINE_AA)
    line_label = f"COUNTING LINE ({int(line_y_ratio * 100)}%)  Crossed: {total_crossings}"
    cv2_mod.putText(
        canvas,
        line_label,
        (12, max(22, ly - 8)),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.52,
        (0, 0, 0),
        3,
        cv2_mod.LINE_AA,
    )
    cv2_mod.putText(
        canvas,
        line_label,
        (12, max(22, ly - 8)),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.52,
        (0, 215, 255),
        1,
        cv2_mod.LINE_AA,
    )

    # Draw detected vehicle boxes
    for d in detections:
        x1 = int(d["bboxNorm"]["x1"] * w)
        y1 = int(d["bboxNorm"]["y1"] * h)
        x2 = int(d["bboxNorm"]["x2"] * w)
        y2 = int(d["bboxNorm"]["y2"] * h)
        color = CLASS_COLORS_BGR.get(d["category"], (255, 255, 255))

        cv2_mod.rectangle(canvas, (x1, y1), (x2, y2), color, 2)
        id_part = f"#{d['trackId']} " if d.get("trackId") is not None else ""
        label = f"{id_part}{d['category']} {int(round(d['confidence'] * 100))}%"
        (tw, th), _ = cv2_mod.getTextSize(label, cv2_mod.FONT_HERSHEY_SIMPLEX, 0.45, 1)
        top_y = max(th + 6, y1)
        cv2_mod.rectangle(canvas, (x1, top_y - th - 6), (x1 + tw + 8, top_y), color, -1)
        cv2_mod.putText(
            canvas,
            label,
            (x1 + 4, top_y - 4),
            cv2_mod.FONT_HERSHEY_SIMPLEX,
            0.45,
            (255, 255, 255),
            1,
            cv2_mod.LINE_AA,
        )

    # Draw detected license plate regions
    for pb in plate_boxes:
        px1 = int(pb["bboxNorm"]["x1"] * w)
        py1 = int(pb["bboxNorm"]["y1"] * h)
        px2 = int(pb["bboxNorm"]["x2"] * w)
        py2 = int(pb["bboxNorm"]["y2"] * h)
        cv2_mod.rectangle(canvas, (px1, py1), (px2, py2), PLATE_BOX_COLOR_BGR, 2)
        plate_txt = pb.get("plateText") or "Plate"
        if plate_txt == "Unreadable":
            p_label = "Plate: Unreadable"
        else:
            p_label = f"Plate: {plate_txt}"
        (ptw, pth), _ = cv2_mod.getTextSize(p_label, cv2_mod.FONT_HERSHEY_SIMPLEX, 0.40, 1)
        label_y = min(h - 4, py2 + pth + 6)
        cv2_mod.rectangle(
            canvas,
            (px1, label_y - pth - 5),
            (min(w - 2, px1 + ptw + 8), label_y),
            (15, 23, 42),
            -1,
        )
        cv2_mod.putText(
            canvas,
            p_label,
            (px1 + 4, label_y - 3),
            cv2_mod.FONT_HERSHEY_SIMPLEX,
            0.40,
            (103, 232, 249),
            1,
            cv2_mod.LINE_AA,
        )

    # Compact telemetry bar
    strip = (
        f"t={timestamp_sec:.1f}s | Frame: {len(detections)} | Unique IDs: {unique_count} "
        f"| Density: {density_pct:.0f}% | C:{crossed_counts['Car']} M:{crossed_counts['Motorcycle']} "
        f"B:{crossed_counts['Bus']} T:{crossed_counts['Truck']}"
    )
    bar_w = min(w - 16, 680)
    cv2_mod.rectangle(canvas, (8, 8), (8 + bar_w, 34), (15, 23, 42), -1)
    cv2_mod.putText(
        canvas,
        strip,
        (14, 26),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.46,
        (248, 250, 252),
        1,
        cv2_mod.LINE_AA,
    )
    return canvas


def _encode_jpeg_data_url(canvas: Any, cv2_mod: Any, quality: int = 76) -> str:
    h, w = canvas.shape[:2]
    preview = canvas
    if w > 960:
        s = 960.0 / float(w)
        preview = cv2_mod.resize(canvas, (int(w * s), int(h * s)))
    ok, buf = cv2_mod.imencode(".jpg", preview, [int(cv2_mod.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return ""
    return f"data:image/jpeg;base64,{base64.b64encode(buf.tobytes()).decode('ascii')}"


def _transcode_to_h264(raw_mp4: Path, final_mp4: Path) -> bool:
    """Transcode OpenCV MPEG-4 video to browser-compatible H.264 (+faststart)."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not raw_mp4.is_file():
        return False
    cmd = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(raw_mp4),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "24",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        str(final_mp4),
    ]
    try:
        proc = subprocess.run(cmd, timeout=180, check=False, capture_output=True)
        return proc.returncode == 0 and final_mp4.is_file() and final_mp4.stat().st_size > 1024
    except Exception as exc:
        logger.warning("ffmpeg H.264 transcode failed: %s", exc)
        return False


class LocalYoloDetector:
    """Persistent, thread-safe local YOLO + ByteTrack + Plate OCR runner."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._run_lock = threading.Lock()
        self._model = None
        self._loaded_path: Optional[Path] = None
        self._device: str = "cpu"
        self.plate_pipeline = PlateRecognitionPipeline()

    def _ensure_loaded(self, explicit_model: Optional[str] = None):
        status = get_runtime_status(explicit_model, include_internal_paths=True)
        if not status["ready"]:
            missing_str = ", ".join(status["missingComponents"])
            public_status = {k: v for k, v in status.items() if not k.startswith("_")}
            raise ModelUnavailableError(
                f"Local CV model is not ready. Missing: {missing_str}.",
                status=public_status,
            )

        model_path = Path(status["_modelPath"])
        with self._lock:
            if self._model is None or self._loaded_path != model_path:
                from ultralytics import YOLO  # type: ignore

                self._model = YOLO(str(model_path))
                self._loaded_path = model_path
                self._device = status["device"]
                logger.info("Loaded YOLO vehicle model: %s on %s", model_path.name, self._device)

        public_status = {k: v for k, v in status.items() if not k.startswith("_")}
        return self._model, public_status

    def _reset_tracker_state(self) -> None:
        """Reset Ultralytics ByteTrack state so track IDs start fresh per video."""
        with self._lock:
            if self._model is None:
                return
            predictor = getattr(self._model, "predictor", None)
            if predictor is not None:
                trackers = getattr(predictor, "trackers", None)
                if isinstance(trackers, list):
                    for tr in trackers:
                        reset_fn = getattr(tr, "reset", None)
                        if callable(reset_fn):
                            try:
                                reset_fn()
                            except Exception:
                                pass
                try:
                    setattr(predictor, "trackers", None)
                except Exception:
                    pass
            try:
                self._model.predictor = None
            except Exception:
                pass

    def warm_up(self) -> Dict[str, Any]:
        """Preload vehicle detector & report readiness (never fails server boot)."""
        try:
            _, status = self._ensure_loaded()
            return status
        except ModelUnavailableError as exc:
            return exc.status

    def analyze_video(
        self,
        video_path: Path,
        original_filename: str,
        conf_threshold: float = 0.30,
        line_y_ratio: float = 0.62,
        sample_fps: float = 3.0,
        max_frames: int = 180,
        max_preview_frames: int = 24,
        explicit_model: Optional[str] = None,
        enable_plates: bool = True,
        output_video_path: Optional[Path] = None,
        plates_dir: Optional[Path] = None,
        job_id: Optional[str] = None,
        progress_callback: Optional[Callable[..., None]] = None,
        cancel_event: Optional[threading.Event] = None,
    ) -> Dict[str, Any]:
        """Run full real video analysis pipeline (serialized across shared model/tracker)."""
        with self._run_lock:
            return self._analyze_video_unlocked(
                video_path=video_path,
                original_filename=original_filename,
                conf_threshold=conf_threshold,
                line_y_ratio=line_y_ratio,
                sample_fps=sample_fps,
                max_frames=max_frames,
                max_preview_frames=max_preview_frames,
                explicit_model=explicit_model,
                enable_plates=enable_plates,
                output_video_path=output_video_path,
                plates_dir=plates_dir,
                job_id=job_id,
                progress_callback=progress_callback,
                cancel_event=cancel_event,
            )

    def _analyze_video_unlocked(
        self,
        video_path: Path,
        original_filename: str,
        conf_threshold: float = 0.30,
        line_y_ratio: float = 0.62,
        sample_fps: float = 3.0,
        max_frames: int = 180,
        max_preview_frames: int = 24,
        explicit_model: Optional[str] = None,
        enable_plates: bool = True,
        output_video_path: Optional[Path] = None,
        plates_dir: Optional[Path] = None,
        job_id: Optional[str] = None,
        progress_callback: Optional[Callable[..., None]] = None,
        cancel_event: Optional[threading.Event] = None,
    ) -> Dict[str, Any]:
        """Run full real video analysis pipeline."""
        if not validate_mp4_magic_bytes(video_path):
            raise ValueError("Invalid MP4 file header. Please upload a valid H.264/MP4 video file.")

        model, status = self._ensure_loaded(explicit_model)
        import cv2  # type: ignore
        import numpy as np  # type: ignore

        # Reset tracker so track IDs from previous jobs never leak
        self._reset_tracker_state()

        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            raise ValueError("OpenCV could not open this video file. Ensure it uses a valid MP4 codec.")

        writer = None
        raw_out_path: Optional[Path] = None
        try:
            source_fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
            if source_fps <= 0.1 or source_fps > 240:
                source_fps = 25.0
            total_source_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
            duration_sec = total_source_frames / source_fps if total_source_frames > 0 else 0.0

            if width <= 0 or height <= 0:
                raise ValueError("Video reported invalid frame dimensions (possibly corrupted).")

            stride = max(1, int(round(source_fps / max(0.5, min(10.0, sample_fps)))))
            line_y_ratio = max(0.15, min(0.85, float(line_y_ratio)))
            conf_threshold = max(0.10, min(0.95, float(conf_threshold)))
            max_frames = max(10, min(600, int(max_frames)))
            use_half = bool(status["cudaAvailable"])
            tracking_enabled = bool(status["trackerAvailable"])
            effective_sample_fps = source_fps / float(stride)

            est_target_frames = (
                min(max_frames, max(1, (total_source_frames + stride - 1) // stride))
                if total_source_frames > 0
                else max_frames
            )

            plate_status = self.plate_pipeline.get_status()
            run_plates = bool(
                enable_plates
                and plates_dir is not None
                and plate_status["plateModelAvailable"]
            )

            if output_video_path is not None:
                raw_out_path = output_video_path.with_name(output_video_path.stem + "_raw.mp4")

            if progress_callback:
                progress_callback(
                    status="processing",
                    stage="Running YOLO vehicle detection & tracking",
                    progress_pct=5.0,
                    current_frame=0,
                    total_target_frames=est_target_frames,
                    message=f"Processing {original_filename} ({width}×{height} @ {source_fps:.1f} FPS)...",
                )

            t0 = time.perf_counter()
            frame_idx = 0
            processed = 0
            frame_results: List[Dict[str, Any]] = []
            preview_frames: List[Dict[str, Any]] = []

            prev_cy_by_track: Dict[int, float] = {}
            counted_tracks: set[int] = set()
            crossed_counts: Dict[str, int] = {cls: 0 for cls in COCO_VEHICLE_CLASSES.values()}
            crossed_down = 0
            crossed_up = 0
            peak_in_frame = 0
            sum_in_frame = 0
            sum_density = 0.0
            max_density = 0.0

            unique_tracks: set[int] = set()
            track_class_votes: Dict[int, Counter[str]] = defaultdict(Counter)
            track_first_seen: Dict[int, float] = {}
            track_last_seen: Dict[int, float] = {}

            total_detections = 0
            class_detections: Dict[str, int] = {cls: 0 for cls in COCO_VEHICLE_CLASSES.values()}
            arrival_timestamps: List[Dict[str, Any]] = []

            plate_observations: Dict[str, PlateObservation] = {}
            next_plate_seq = 1
            total_plate_detections = 0
            # Sample preview frames evenly across expected total frames
            preview_stride = max(1, est_target_frames // max(1, max_preview_frames))

            use_tracking = True
            vehicle_ids = list(COCO_VEHICLE_CLASSES.keys())

            while processed < max_frames:
                if cancel_event is not None and cancel_event.is_set():
                    raise InterruptedError("Cancelled by operator.")

                ok, frame = cap.read()
                if not ok:
                    break

                if frame_idx % stride != 0:
                    frame_idx += 1
                    continue

                timestamp_sec = round(frame_idx / source_fps, 2)

                # Thread-safe YOLO inference on persistent model
                infer_kwargs: Dict[str, Any] = {
                    "conf": conf_threshold,
                    "classes": vehicle_ids,
                    "device": self._device,
                    "verbose": False,
                }
                if use_half:
                    infer_kwargs["half"] = True

                with self._lock:
                    try:
                        if use_tracking:
                            results = model.track(
                                frame,
                                persist=True,
                                tracker="bytetrack.yaml",
                                **infer_kwargs,
                            )
                        else:
                            results = model.predict(frame, **infer_kwargs)
                    except Exception:
                        if use_tracking:
                            use_tracking = False
                            tracking_enabled = False
                            results = model.predict(frame, **infer_kwargs)
                        else:
                            raise

                res = results[0]
                boxes = res.boxes
                detections: List[Dict[str, Any]] = []
                frame_box_area_sum = 0.0

                if boxes is not None and len(boxes) > 0:
                    xyxy_list = boxes.xyxy.cpu().tolist()
                    conf_list = boxes.conf.cpu().tolist()
                    cls_list = boxes.cls.cpu().tolist()
                    id_list = (
                        boxes.id.int().cpu().tolist()
                        if getattr(boxes, "id", None) is not None
                        else [None] * len(xyxy_list)
                    )

                    for (x1, y1, x2, y2), conf, cls_id, tid in zip(
                        xyxy_list, conf_list, cls_list, id_list
                    ):
                        category = COCO_VEHICLE_CLASSES.get(int(cls_id))
                        if not category:
                            continue

                        nx1 = max(0.0, min(1.0, x1 / width))
                        ny1 = max(0.0, min(1.0, y1 / height))
                        nx2 = max(0.0, min(1.0, x2 / width))
                        ny2 = max(0.0, min(1.0, y2 / height))
                        bw = max(0.0, nx2 - nx1)
                        bh = max(0.0, ny2 - ny1)
                        cy = (ny1 + ny2) * 0.5
                        cx = (nx1 + nx2) * 0.5
                        frame_box_area_sum += bw * bh

                        crossed_now = False
                        cross_dir: Optional[str] = None
                        if tid is not None:
                            tid_int = int(tid)
                            unique_tracks.add(tid_int)
                            track_class_votes[tid_int][category] += 1
                            if tid_int not in track_first_seen:
                                track_first_seen[tid_int] = timestamp_sec
                            track_last_seen[tid_int] = timestamp_sec

                            prev_cy = prev_cy_by_track.get(tid_int)
                            if prev_cy is not None and tid_int not in counted_tracks:
                                if prev_cy < line_y_ratio <= cy:
                                    counted_tracks.add(tid_int)
                                    crossed_counts[category] += 1
                                    crossed_down += 1
                                    crossed_now = True
                                    cross_dir = "down"
                                    arrival_timestamps.append(
                                        {
                                            "timeSec": timestamp_sec,
                                            "trackId": tid_int,
                                            "category": category,
                                            "direction": "down",
                                        }
                                    )
                                elif prev_cy > line_y_ratio >= cy:
                                    counted_tracks.add(tid_int)
                                    crossed_counts[category] += 1
                                    crossed_up += 1
                                    crossed_now = True
                                    cross_dir = "up"
                                    arrival_timestamps.append(
                                        {
                                            "timeSec": timestamp_sec,
                                            "trackId": tid_int,
                                            "category": category,
                                            "direction": "up",
                                        }
                                    )
                            prev_cy_by_track[tid_int] = cy

                        total_detections += 1
                        class_detections[category] += 1
                        detections.append(
                            {
                                "trackId": int(tid) if tid is not None else None,
                                "category": category,
                                "confidence": round(float(conf), 3),
                                "bboxNorm": {
                                    "x1": round(nx1, 4),
                                    "y1": round(ny1, 4),
                                    "x2": round(nx2, 4),
                                    "y2": round(ny2, 4),
                                },
                                "centroidNorm": {"x": round(cx, 4), "y": round(cy, 4)},
                                "crossedLine": crossed_now,
                                "crossDirection": cross_dir,
                            }
                        )

                # Separate number-plate detection + OCR pipeline on this frame
                frame_plate_boxes: List[Dict[str, Any]] = []
                if run_plates and plates_dir is not None and len(detections) > 0:
                    frame_plate_boxes, next_plate_seq = self.plate_pipeline.detect_plates_in_frame(
                        frame_bgr=frame,
                        vehicle_detections=detections,
                        frame_index=frame_idx,
                        timestamp_sec=timestamp_sec,
                        plates_dir=plates_dir,
                        cv2_mod=cv2,
                        np_mod=np,
                        device=self._device,
                        conf_threshold=max(0.25, conf_threshold * 0.9),
                        plate_observations=plate_observations,
                        next_plate_seq=next_plate_seq,
                    )
                    total_plate_detections += len(frame_plate_boxes)

                area_density = min(1.0, frame_box_area_sum / 0.42)
                count_density = min(1.0, len(detections) / 18.0)
                density_ratio = round(0.55 * area_density + 0.45 * count_density, 3)
                density_pct = round(density_ratio * 100.0, 1)

                peak_in_frame = max(peak_in_frame, len(detections))
                sum_in_frame += len(detections)
                sum_density += density_pct
                max_density = max(max_density, density_pct)

                total_crossed_so_far = crossed_down + crossed_up
                frame_entry = {
                    "frameIndex": frame_idx,
                    "timestampSec": timestamp_sec,
                    "vehicleCount": len(detections),
                    "densityPercent": density_pct,
                    "cumulativeCrossed": total_crossed_so_far,
                    "plateDetectionsCount": len(frame_plate_boxes),
                    "detections": detections,
                }
                frame_results.append(frame_entry)

                need_canvas = raw_out_path is not None or (
                    len(preview_frames) < max_preview_frames and processed % preview_stride == 0
                )
                if need_canvas:
                    canvas = _draw_annotations_on_canvas(
                        frame_bgr=frame,
                        detections=detections,
                        plate_boxes=frame_plate_boxes,
                        line_y_ratio=line_y_ratio,
                        unique_count=len(unique_tracks),
                        crossed_counts=crossed_counts,
                        total_crossings=total_crossed_so_far,
                        density_pct=density_pct,
                        timestamp_sec=timestamp_sec,
                        cv2_mod=cv2,
                    )

                    if raw_out_path is not None:
                        if writer is None:
                            ch, cw = canvas.shape[:2]
                            fourcc = cv2.VideoWriter_fourcc(*"mp4v")
                            out_fps = max(1.0, min(30.0, effective_sample_fps))
                            writer = cv2.VideoWriter(str(raw_out_path), fourcc, out_fps, (cw, ch))
                        if writer.isOpened():
                            writer.write(canvas)

                    if len(preview_frames) < max_preview_frames and processed % preview_stride == 0:
                        img_url = _encode_jpeg_data_url(canvas, cv2)
                        if img_url:
                            preview_frames.append(
                                {
                                    "frameIndex": frame_idx,
                                    "timestampSec": timestamp_sec,
                                    "vehicleCount": len(detections),
                                    "densityPercent": density_pct,
                                    "cumulativeCrossed": total_crossed_so_far,
                                    "imageDataUrl": img_url,
                                    "detections": detections,
                                }
                            )

                processed += 1
                frame_idx += 1

                if progress_callback and (processed % 3 == 0 or processed == est_target_frames):
                    pct = 5.0 + (processed / float(max(1, est_target_frames))) * 80.0
                    progress_callback(
                        status="processing",
                        stage="Detecting & tracking vehicles",
                        progress_pct=min(85.0, pct),
                        current_frame=processed,
                        total_target_frames=est_target_frames,
                        message=(
                            f"Processed frame {processed}/{est_target_frames} · "
                            f"{len(unique_tracks)} unique IDs · {len(plate_observations)} plates"
                        ),
                    )

            if processed == 0:
                raise ValueError("No readable video frames were found in this MP4 file.")

            if writer is not None:
                writer.release()
                writer = None

            processed_video_ready = False
            processed_codec = "none"
            if output_video_path is not None and raw_out_path is not None and raw_out_path.is_file():
                if progress_callback:
                    progress_callback(
                        status="encoding",
                        stage="Encoding processed MP4 for playback",
                        progress_pct=90.0,
                        current_frame=processed,
                        total_target_frames=processed,
                        message="Encoding annotated video (H.264) for browser playback...",
                    )
                if _transcode_to_h264(raw_out_path, output_video_path):
                    processed_video_ready = True
                    processed_codec = "h264"
                    try:
                        raw_out_path.unlink(missing_ok=True)
                    except OSError:
                        pass
                else:
                    shutil.move(str(raw_out_path), str(output_video_path))
                    processed_video_ready = output_video_path.is_file()
                    processed_codec = "mp4v"

            elapsed_sec = round(time.perf_counter() - t0, 2)
            analyzed_duration_sec = (
                round((frame_results[-1]["timestampSec"] - frame_results[0]["timestampSec"]), 2)
                if len(frame_results) > 1
                else round(max(1.0, duration_sec), 2)
            )
            effective_duration_sec = max(1.0, analyzed_duration_sec)
            total_crossed = crossed_down + crossed_up
            avg_density_pct = round(sum_density / max(1, processed), 1)
            avg_in_frame = round(sum_in_frame / max(1, processed), 1)

            # Majority-vote class per unique tracked vehicle (avoids flickering double counts)
            unique_by_class: Dict[str, int] = {cls: 0 for cls in COCO_VEHICLE_CLASSES.values()}
            for tid_int in unique_tracks:
                votes = track_class_votes.get(tid_int)
                if votes:
                    best_cls = votes.most_common(1)[0][0]
                    unique_by_class[best_cls] += 1

            basis_count = total_crossed if total_crossed > 0 else len(unique_tracks)
            estimated_arrival_rate_per_min = round((basis_count / effective_duration_sec) * 60.0, 1)
            sim_density_multiplier = round(max(0.4, min(1.8, 0.55 + (avg_density_pct / 100.0) * 1.15)), 2)

            plate_results_list = [
                obs.to_api_dict(job_id=job_id)
                for obs in sorted(
                    plate_observations.values(),
                    key=lambda o: (o.timestamp_sec, o.track_id if o.track_id is not None else 999999),
                )
            ]
            plates_readable = sum(
                1 for p in plate_results_list if p["reviewStatus"] == "Recognized (Verify)"
            )
            plates_review = sum(
                1 for p in plate_results_list if p["reviewStatus"] == "Needs Manual Review"
            )
            plates_unreadable = sum(
                1 for p in plate_results_list if p["reviewStatus"] == "Unreadable"
            )

            return {
                "dataSource": "LOCAL_YOLO_OPENCV",
                "jobId": job_id,
                "filename": original_filename,
                "model": status["modelFilename"],
                "device": self._device,
                "cudaUsed": bool(status["cudaAvailable"]),
                "gpuName": status["gpuName"],
                "trackingEnabled": tracking_enabled,
                "trackerName": "ByteTrack" if tracking_enabled else "Detection Only",
                "processingTimeSec": elapsed_sec,
                "processedVideo": {
                    "available": processed_video_ready,
                    "codec": processed_codec,
                    "url": f"/jobs/{job_id}/video/processed" if (job_id and processed_video_ready) else None,
                    "originalUrl": f"/jobs/{job_id}/video/original" if job_id else None,
                },
                "platePipeline": {
                    "enabled": bool(enable_plates),
                    "ran": run_plates,
                    "plateModelAvailable": plate_status["plateModelAvailable"],
                    "plateModelFilename": plate_status["plateModelFilename"],
                    "ocrAvailable": plate_status["ocrAvailable"],
                    "ocrEngine": plate_status["ocrEngine"],
                    "reviewConfidenceThreshold": plate_status["reviewConfidenceThreshold"],
                    "totalPlateDetections": total_plate_detections,
                    "uniquePlateRecords": len(plate_results_list),
                    "recognizedCount": plates_readable,
                    "needsManualReviewCount": plates_review,
                    "unreadableCount": plates_unreadable,
                    "statusNote": (
                        "Active (YOLO plate detector + OpenCV preprocessing + OCR)"
                        if (run_plates and plate_status["ocrAvailable"])
                        else "Plate detector active, OCR engine unavailable (crops saved)"
                        if run_plates
                        else "Disabled by operator"
                        if not enable_plates
                        else f"Plate detector model not installed ({plate_status['plateModelFilename']})"
                    ),
                },
                "plateResults": plate_results_list,
                "videoMetadata": {
                    "width": width,
                    "height": height,
                    "sourceFps": round(source_fps, 2),
                    "totalSourceFrames": total_source_frames,
                    "durationSec": round(duration_sec, 2),
                    "processedFrames": processed,
                    "analyzedDurationSec": effective_duration_sec,
                    "sampleFps": round(effective_sample_fps, 2),
                },
                "parameters": {
                    "confidenceThreshold": conf_threshold,
                    "countingLineY": line_y_ratio,
                    "maxFrames": max_frames,
                    "sampleFps": round(sample_fps, 2),
                    "enablePlates": bool(enable_plates),
                },
                "summary": {
                    "totalCrossedLine": total_crossed,
                    "crossedDown": crossed_down,
                    "crossedUp": crossed_up,
                    "crossedByClass": crossed_counts,
                    "uniqueTrackedVehicles": len(unique_tracks),
                    "uniqueByClass": unique_by_class,
                    "totalFrameDetections": total_detections,
                    "detectionsByClass": class_detections,
                    "avgVehiclesPerFrame": avg_in_frame,
                    "peakVehiclesInFrame": peak_in_frame,
                    "avgTrafficDensityPercent": avg_density_pct,
                    "maxTrafficDensityPercent": round(max_density, 1),
                    "estimatedArrivalRatePerMin": estimated_arrival_rate_per_min,
                    "countMethodNote": (
                        "uniqueTrackedVehicles and uniqueByClass are ByteTrack tracking estimates "
                        "(one majority-voted class per track ID). totalCrossedLine counts verified "
                        "virtual-line crossings (at most once per track ID). totalFrameDetections "
                        "sums raw detections across all sampled frames."
                    ),
                },
                "simulationPayload": {
                    "sourceLabel": f"CV Video: {original_filename}",
                    "vehicleArrivalRatePerMin": max(2, min(35, round(estimated_arrival_rate_per_min))),
                    "densityMultiplier": sim_density_multiplier,
                    "classCounts": crossed_counts if total_crossed > 0 else unique_by_class,
                    "sampleDurationSec": effective_duration_sec,
                    "totalCounted": basis_count,
                    "avgDensityPercent": avg_density_pct,
                    "arrivalEvents": arrival_timestamps[:200],
                },
                "previewFrames": preview_frames,
                "frames": frame_results,
            }
        finally:
            if writer is not None:
                writer.release()
            if raw_out_path is not None and raw_out_path.exists():
                try:
                    raw_out_path.unlink(missing_ok=True)
                except OSError:
                    pass
            cap.release()
