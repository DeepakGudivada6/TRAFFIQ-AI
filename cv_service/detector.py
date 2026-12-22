"""
TRAFFIQ AI - Local Computer Vision Vehicle Detection & Tracking Engine
----------------------------------------------------------------------
Uses OpenCV + Ultralytics YOLO (e.g. yolo11n.pt or yolov8n.pt) strictly locally.
- Zero cloud APIs or external inference calls.
- Zero fabricated detections: if OpenCV, Ultralytics, or model weights are absent,
  explicitly raises ModelUnavailableError with actionable install instructions.
- Supports NVIDIA CUDA GPU acceleration on Windows/Linux with automatic CPU fallback.
- Maps COCO vehicle classes to TRAFFIQ AI classes:
    2 -> Car
    3 -> Motorcycle
    5 -> Bus
    7 -> Truck
"""

from __future__ import annotations

import base64
import importlib.util
import os
import platform
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# COCO class ID -> TRAFFIQ AI vehicle class
COCO_VEHICLE_CLASSES: Dict[int, str] = {
    2: "Car",
    3: "Motorcycle",
    5: "Bus",
    7: "Truck",
}

CLASS_COLORS_BGR: Dict[str, Tuple[int, int, int]] = {
    "Car": (136, 148, 13),       # Teal (#0D9488)
    "Motorcycle": (11, 158, 245), # Amber (#F59E0B)
    "Bus": (235, 99, 37),        # Royal Blue (#2563EB)
    "Truck": (105, 71, 220),     # Rose/Crimson
}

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
        "label": "YOLO11s (Higher Accuracy · Best on NVIDIA GPU)",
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


def resolve_model_path(explicit_path: Optional[str] = None) -> Tuple[Optional[Path], str]:
    """
    Search strictly inside local allowed locations for YOLO weights.
    Never downloads weights automatically unless the user does so explicitly.
    """
    candidate = (explicit_path or DEFAULT_MODEL_NAME).strip()
    if not candidate:
        candidate = "yolo11n.pt"

    p = Path(candidate)
    # If caller passed just a filename, search cv_service/models/, cv_service/, and repo root
    search_paths: List[Path] = []
    if p.is_absolute():
        search_paths.append(p)
    else:
        search_paths.extend(
            [
                MODELS_DIR / p.name,
                BASE_DIR / p.name,
                Path.cwd() / p,
            ]
        )
        # Fallback check for common official filenames if default wasn't renamed
        for info in OFFICIAL_MODELS_INFO:
            search_paths.append(MODELS_DIR / info["filename"])
            search_paths.append(BASE_DIR / info["filename"])

    for sp in search_paths:
        if sp.is_file() and sp.stat().st_size > 100_000:
            return sp.resolve(), sp.name

    return None, p.name


def get_runtime_status(explicit_model: Optional[str] = None) -> Dict[str, Any]:
    """Inspect local Python, OpenCV, Ultralytics, PyTorch/CUDA GPU, and weights."""
    has_cv2 = _module_available("cv2")
    has_ultralytics = _module_available("ultralytics")
    has_torch = _module_available("torch")
    has_numpy = _module_available("numpy")
    has_lap = _module_available("lap") or _module_available("lapx")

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

    missing: List[str] = []
    if not has_cv2:
        missing.append("opencv-python (cv2)")
    if not has_numpy:
        missing.append("numpy")
    if not has_ultralytics:
        missing.append("ultralytics")
    if not weights_found:
        missing.append(f"YOLO weights file ({requested_name} in cv_service/models/)")

    ready = has_cv2 and has_numpy and has_ultralytics and weights_found

    return {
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
        "device": device,
        "cudaAvailable": cuda_available,
        "gpuName": gpu_name,
        "gpuMemoryGb": gpu_memory_gb,
        "modelWeightsFound": weights_found,
        "modelFilename": model_path.name if model_path else requested_name,
        "modelPath": str(model_path) if model_path else None,
        "modelsDir": str(MODELS_DIR),
        "missingComponents": missing,
        "supportedClasses": list(COCO_VEHICLE_CLASSES.values()),
        "officialModels": OFFICIAL_MODELS_INFO,
    }


def validate_mp4_magic_bytes(file_path: Path) -> bool:
    """Verify MP4/ISOBMFF container signature ('ftyp' box at bytes 4..8)."""
    try:
        with file_path.open("rb") as f:
            header = f.read(12)
        return len(header) >= 12 and header[4:8] == b"ftyp"
    except OSError:
        return False


def _annotate_frame(
    frame_bgr: Any,
    detections: List[Dict[str, Any]],
    line_y_ratio: float,
    counts: Dict[str, int],
    total_crossings: int,
    density_pct: float,
    timestamp_sec: float,
    cv2_mod: Any,
) -> str:
    """Draw real bounding boxes, class, confidence, track ID, and counting line."""
    h, w = frame_bgr.shape[:2]
    canvas = frame_bgr.copy()

    # Resize preview to <= 960px wide to keep browser payloads crisp and fast
    max_w = 960
    scale = 1.0
    if w > max_w:
        scale = max_w / float(w)
        canvas = cv2_mod.resize(canvas, (int(w * scale), int(h * scale)))
        h, w = canvas.shape[:2]

    # Draw virtual counting line
    ly = int(line_y_ratio * h)
    cv2_mod.line(canvas, (0, ly), (w, ly), (0, 215, 255), 2, cv2_mod.LINE_AA)
    cv2_mod.putText(
        canvas,
        f"COUNTING LINE ({int(line_y_ratio * 100)}%)  Total crossed: {total_crossings}",
        (12, max(20, ly - 8)),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.52,
        (0, 215, 255),
        2,
        cv2_mod.LINE_AA,
    )

    # Draw each detected vehicle bounding box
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

    # Subtle top-left telemetry strip
    strip = f"t={timestamp_sec:.1f}s | In frame: {len(detections)} | Density: {density_pct:.0f}% | C:{counts['Car']} M:{counts['Motorcycle']} B:{counts['Bus']} T:{counts['Truck']}"
    cv2_mod.rectangle(canvas, (8, 8), (min(w - 8, 600), 34), (15, 23, 42), -1)
    cv2_mod.putText(
        canvas,
        strip,
        (14, 26),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.48,
        (248, 250, 252),
        1,
        cv2_mod.LINE_AA,
    )

    ok, buf = cv2_mod.imencode(".jpg", canvas, [int(cv2_mod.IMWRITE_JPEG_QUALITY), 78])
    if not ok:
        return ""
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


class LocalYoloDetector:
    """Lazy-loading local YOLO model runner with GPU/CPU auto-selection."""

    def __init__(self) -> None:
        self._model = None
        self._loaded_path: Optional[Path] = None
        self._device: str = "cpu"

    def _ensure_loaded(self, explicit_model: Optional[str] = None):
        status = get_runtime_status(explicit_model)
        if not status["ready"]:
            missing_str = ", ".join(status["missingComponents"])
            raise ModelUnavailableError(
                f"Local CV model is not ready. Missing: {missing_str}. "
                "Follow the installation and official model download steps in cv_service/README.md.",
                status=status,
            )

        model_path = Path(status["modelPath"])
        if self._model is None or self._loaded_path != model_path:
            from ultralytics import YOLO  # type: ignore

            # Note: passing an existing local Path prevents Ultralytics from downloading from the internet
            self._model = YOLO(str(model_path))
            self._loaded_path = model_path
            self._device = status["device"]

        return self._model, status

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
    ) -> Dict[str, Any]:
        """Run real local frame extraction, YOLO detection, tracking & line counting."""
        if not validate_mp4_magic_bytes(video_path):
            raise ValueError("Invalid MP4 file header. Please upload a valid H.264/MP4 video file.")

        model, status = self._ensure_loaded(explicit_model)
        import cv2  # type: ignore

        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            raise ValueError("OpenCV could not open this video file. Ensure it uses a standard MP4 codec.")

        try:
            source_fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
            if source_fps <= 0.1 or source_fps > 240:
                source_fps = 25.0
            total_source_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
            duration_sec = total_source_frames / source_fps if total_source_frames > 0 else 0.0

            if width <= 0 or height <= 0:
                raise ValueError("Video reported invalid frame dimensions.")

            stride = max(1, int(round(source_fps / max(0.5, min(10.0, sample_fps)))))
            line_y_ratio = max(0.15, min(0.85, float(line_y_ratio)))
            conf_threshold = max(0.10, min(0.95, float(conf_threshold)))
            max_frames = max(10, min(600, int(max_frames)))
            use_half = status["cudaAvailable"]
            tracking_enabled = bool(status["trackerAvailable"])

            t0 = time.perf_counter()
            frame_idx = 0
            processed = 0
            frame_results: List[Dict[str, Any]] = []
            preview_frames: List[Dict[str, Any]] = []

            # Per-track state for deduplicated virtual-line counting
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
            total_detections = 0
            class_detections: Dict[str, int] = {cls: 0 for cls in COCO_VEHICLE_CLASSES.values()}
            arrival_timestamps: List[Dict[str, Any]] = []

            use_tracking = True
            while processed < max_frames:
                ok, frame = cap.read()
                if not ok:
                    break

                if frame_idx % stride != 0:
                    frame_idx += 1
                    continue

                timestamp_sec = round(frame_idx / source_fps, 2)
                vehicle_ids = list(COCO_VEHICLE_CLASSES.keys())

                # Run real YOLO inference locally on GPU or CPU
                try:
                    if use_tracking:
                        results = model.track(
                            frame,
                            persist=True,
                            tracker="bytetrack.yaml",
                            conf=conf_threshold,
                            classes=vehicle_ids,
                            device=self._device,
                            half=use_half,
                            verbose=False,
                        )
                    else:
                        results = model.predict(
                            frame,
                            conf=conf_threshold,
                            classes=vehicle_ids,
                            device=self._device,
                            half=use_half,
                            verbose=False,
                        )
                except Exception:
                    # Clean fallback to detection-only if tracker dependency (lapx) fails at runtime
                    if use_tracking:
                        use_tracking = False
                        tracking_enabled = False
                        results = model.predict(
                            frame,
                            conf=conf_threshold,
                            classes=vehicle_ids,
                            device=self._device,
                            half=use_half,
                            verbose=False,
                        )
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

                # Approximate traffic density: normalized blend of road occupancy area & vehicle count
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
                    "detections": detections,
                }
                frame_results.append(frame_entry)

                # Store evenly sampled annotated frames for visual playback in the browser
                if len(preview_frames) < max_preview_frames:
                    img_url = _annotate_frame(
                        frame,
                        detections,
                        line_y_ratio,
                        crossed_counts,
                        total_crossed_so_far,
                        density_pct,
                        timestamp_sec,
                        cv2,
                    )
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

            # Calculate estimated arrival rate for simulation injection
            basis_count = total_crossed if total_crossed > 0 else len(unique_tracks)
            estimated_arrival_rate_per_min = round((basis_count / effective_duration_sec) * 60.0, 1)
            # Map density % cleanly to simulation multiplier (0.4 .. 1.8)
            sim_density_multiplier = round(max(0.4, min(1.8, 0.55 + (avg_density_pct / 100.0) * 1.15)), 2)

            return {
                "dataSource": "LOCAL_YOLO_OPENCV",
                "filename": original_filename,
                "model": status["modelFilename"],
                "device": self._device,
                "cudaUsed": bool(status["cudaAvailable"]),
                "gpuName": status["gpuName"],
                "trackingEnabled": tracking_enabled,
                "processingTimeSec": elapsed_sec,
                "videoMetadata": {
                    "width": width,
                    "height": height,
                    "sourceFps": round(source_fps, 2),
                    "totalSourceFrames": total_source_frames,
                    "durationSec": round(duration_sec, 2),
                    "processedFrames": processed,
                    "analyzedDurationSec": effective_duration_sec,
                    "sampleFps": round(source_fps / stride, 2),
                },
                "parameters": {
                    "confidenceThreshold": conf_threshold,
                    "countingLineY": line_y_ratio,
                    "maxFrames": max_frames,
                },
                "summary": {
                    "totalCrossedLine": total_crossed,
                    "crossedDown": crossed_down,
                    "crossedUp": crossed_up,
                    "crossedByClass": crossed_counts,
                    "uniqueTrackedVehicles": len(unique_tracks),
                    "totalFrameDetections": total_detections,
                    "detectionsByClass": class_detections,
                    "avgVehiclesPerFrame": avg_in_frame,
                    "peakVehiclesInFrame": peak_in_frame,
                    "avgTrafficDensityPercent": avg_density_pct,
                    "maxTrafficDensityPercent": round(max_density, 1),
                    "estimatedArrivalRatePerMin": estimated_arrival_rate_per_min,
                },
                "simulationPayload": {
                    "sourceLabel": f"CV Video: {original_filename}",
                    "vehicleArrivalRatePerMin": max(2, min(35, round(estimated_arrival_rate_per_min))),
                    "densityMultiplier": sim_density_multiplier,
                    "classCounts": crossed_counts if total_crossed > 0 else class_detections,
                    "sampleDurationSec": effective_duration_sec,
                    "totalCounted": basis_count,
                    "avgDensityPercent": avg_density_pct,
                    "arrivalEvents": arrival_timestamps[:200],
                },
                "previewFrames": preview_frames,
                "frames": frame_results[:120],
            }
        finally:
            cap.release()
