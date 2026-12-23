"""
TRAFFIQ AI - Local AI-Assisted Traffic Violation Detection Module
-----------------------------------------------------------------
Operates strictly on real local OpenCV + Ultralytics YOLO detections & tracks.
Never generates fake violations or automatically penalizes anyone.
Every flagged event has requiresHumanReview = True and requires manual review
by an authorized demonstration officer before any demo challan draft can exist.

Supported checks:
  1. Red-Light Violation: tracked vehicle crosses stop_line_y while signal_state == 'RED'.
  2. Stop-Line Breach: vehicle front bumper (y2) breaches stop_line_y during RED without full crossing.
  3. Wrong-Way Movement: tracked vehicle moves opposite expected_direction ('down' or 'up').
  4. Passenger / Rider Counting & Possible Triple-Riding: counts COCO 'person' (class 0)
     boxes overlapping an expanded Motorcycle (class 3) region; flags >= 3 as possible triple-riding.
  5. Motorcycle Helmet Detection: runs ONLY when a compatible local helmet-detector YOLO model
     (e.g. cv_service/models/helmet.pt) is present. Never fabricates helmet labels.
"""

from __future__ import annotations

import base64
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from detector import (
    COCO_VEHICLE_CLASSES,
    MODELS_DIR,
    ModelUnavailableError,
    get_runtime_status,
    validate_mp4_magic_bytes,
)

COCO_PERSON_CLASS = 0
DEFAULT_HELMET_MODEL = os.environ.get("HELMET_MODEL_PATH", "helmet.pt")


def resolve_helmet_model_path(explicit: Optional[str] = None) -> Optional[Path]:
    candidate = (explicit or DEFAULT_HELMET_MODEL).strip()
    if not candidate:
        return None
    p = Path(candidate)
    search = [p] if p.is_absolute() else [MODELS_DIR / p.name, Path.cwd() / p]
    for sp in search:
        if sp.is_file() and sp.stat().st_size > 100_000:
            return sp.resolve()
    return None


def _box_iou_ratio_inside_moto(person_box: Tuple[float, float, float, float], moto_box: Tuple[float, float, float, float]) -> float:
    """Measure how much of the person box sits inside an upward-expanded motorcycle zone."""
    mx1, my1, mx2, my2 = moto_box
    mw = max(1e-6, mx2 - mx1)
    mh = max(1e-6, my2 - my1)
    # Expand motorcycle box horizontally by 20% and upward by 65% to capture seated riders
    zx1 = mx1 - mw * 0.20
    zx2 = mx2 + mw * 0.20
    zy1 = my1 - mh * 0.65
    zy2 = my2 + mh * 0.08

    px1, py1, px2, py2 = person_box
    ix1, iy1 = max(px1, zx1), max(py1, zy1)
    ix2, iy2 = min(px2, zx2), min(py2, zy2)
    if ix2 <= ix1 or iy2 <= iy1:
        return 0.0
    inter = (ix2 - ix1) * (iy2 - iy1)
    p_area = max(1e-6, (px2 - px1) * (py2 - py1))
    return inter / p_area


def _encode_evidence_snapshot(
    frame_bgr: Any,
    box_norm: Tuple[float, float, float, float],
    label: str,
    stop_line_y: float,
    camera_id: str,
    timestamp_sec: float,
    signal_state: str,
    cv2_mod: Any,
) -> str:
    h, w = frame_bgr.shape[:2]
    canvas = frame_bgr.copy()
    max_w = 800
    if w > max_w:
        s = max_w / float(w)
        canvas = cv2_mod.resize(canvas, (int(w * s), int(h * s)))
        h, w = canvas.shape[:2]

    # Stop line overlay
    sy = int(stop_line_y * h)
    line_col = (0, 0, 230) if signal_state == "RED" else (0, 190, 80)
    cv2_mod.line(canvas, (0, sy), (w, sy), line_col, 2, cv2_mod.LINE_AA)

    # Flagged vehicle highlight box
    x1, y1, x2, y2 = int(box_norm[0] * w), int(box_norm[1] * h), int(box_norm[2] * w), int(box_norm[3] * h)
    cv2_mod.rectangle(canvas, (x1, y1), (x2, y2), (32, 48, 225), 3)
    cv2_mod.putText(
        canvas,
        label,
        (max(8, x1), max(22, y1 - 8)),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.55,
        (255, 255, 255),
        2,
        cv2_mod.LINE_AA,
    )

    # Watermark banner for privacy & review ethics
    cv2_mod.rectangle(canvas, (0, 0), (w, 30), (15, 23, 42), -1)
    cv2_mod.putText(
        canvas,
        f"LOCAL CV EVIDENCE (NEEDS HUMAN REVIEW) | {camera_id} | t={timestamp_sec:.2f}s | SIG:{signal_state}",
        (10, 20),
        cv2_mod.FONT_HERSHEY_SIMPLEX,
        0.44,
        (255, 235, 160),
        1,
        cv2_mod.LINE_AA,
    )

    ok, buf = cv2_mod.imencode(".jpg", canvas, [int(cv2_mod.IMWRITE_JPEG_QUALITY), 80])
    if not ok:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


import threading as _threading

_MODEL_CACHE_LOCK = _threading.Lock()
_CACHED_MODELS: Dict[str, Any] = {}


def _get_cached_yolo(model_path: Path):
    from ultralytics import YOLO  # type: ignore

    key = str(model_path.resolve())
    with _MODEL_CACHE_LOCK:
        cached = _CACHED_MODELS.get(key)
        if cached is None:
            cached = YOLO(key)
            _CACHED_MODELS[key] = cached
        return cached


def analyze_video_violations(
    video_path: Path,
    original_filename: str,
    camera_id: str = "cam-local-01",
    signal_state: str = "RED",
    stop_line_y: float = 0.62,
    expected_direction: str = "down",
    conf_threshold: float = 0.30,
    sample_fps: float = 4.0,
    max_frames: int = 180,
    explicit_model: Optional[str] = None,
    explicit_helmet_model: Optional[str] = None,
) -> Dict[str, Any]:
    if not validate_mp4_magic_bytes(video_path):
        raise ValueError("Invalid MP4 file header.")

    rt = get_runtime_status(explicit_model, include_internal_paths=True)
    if not rt["ready"]:
        public_rt = {k: v for k, v in rt.items() if not k.startswith("_")}
        raise ModelUnavailableError(
            "Local YOLO model is not ready. Install OpenCV, Ultralytics, and official weights first.",
            status=public_rt,
        )

    import cv2  # type: ignore

    signal_state = signal_state.upper() if signal_state.upper() in ("RED", "AMBER", "GREEN") else "RED"
    expected_direction = "up" if expected_direction.lower() == "up" else "down"
    stop_line_y = max(0.15, min(0.85, float(stop_line_y)))
    conf_threshold = max(0.10, min(0.95, float(conf_threshold)))
    max_frames = max(10, min(600, int(max_frames)))

    model_path = Path(rt["_modelPath"])
    model = _get_cached_yolo(model_path)
    helmet_path = resolve_helmet_model_path(explicit_helmet_model)
    helmet_model = _get_cached_yolo(helmet_path) if helmet_path else None
    device = rt["device"]
    use_half = bool(rt["cudaAvailable"])

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise ValueError("OpenCV could not open the uploaded video.")

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
        if fps <= 0.1 or fps > 240:
            fps = 25.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        if width <= 0 or height <= 0:
            raise ValueError("Invalid video dimensions.")

        stride = max(1, int(round(fps / max(0.5, min(10.0, sample_fps)))))
        target_classes = [COCO_PERSON_CLASS, *COCO_VEHICLE_CLASSES.keys()]

        t0 = time.perf_counter()
        frame_idx = 0
        processed = 0
        prev_cy_by_track: Dict[int, float] = {}
        wrong_way_hits: Dict[int, int] = {}
        recorded_keys: set[str] = set()
        events: List[Dict[str, Any]] = []

        while processed < max_frames and len(events) < 30:
            ok, frame = cap.read()
            if not ok:
                break
            if frame_idx % stride != 0:
                frame_idx += 1
                continue

            ts = round(frame_idx / fps, 2)
            results = model.track(
                frame,
                persist=True,
                tracker="bytetrack.yaml",
                conf=conf_threshold,
                classes=target_classes,
                device=device,
                half=use_half,
                verbose=False,
            )
            boxes = results[0].boxes
            vehicles: List[Dict[str, Any]] = []
            persons: List[Tuple[float, float, float, float]] = []

            if boxes is not None and len(boxes) > 0:
                xyxy_list = boxes.xyxy.cpu().tolist()
                conf_list = boxes.conf.cpu().tolist()
                cls_list = boxes.cls.cpu().tolist()
                id_list = (
                    boxes.id.int().cpu().tolist()
                    if getattr(boxes, "id", None) is not None
                    else [None] * len(xyxy_list)
                )
                for (x1, y1, x2, y2), conf, cls_id, tid in zip(xyxy_list, conf_list, cls_list, id_list):
                    nx1, ny1, nx2, ny2 = (
                        max(0.0, min(1.0, x1 / width)),
                        max(0.0, min(1.0, y1 / height)),
                        max(0.0, min(1.0, x2 / width)),
                        max(0.0, min(1.0, y2 / height)),
                    )
                    if int(cls_id) == COCO_PERSON_CLASS:
                        persons.append((nx1, ny1, nx2, ny2))
                    elif int(cls_id) in COCO_VEHICLE_CLASSES:
                        vehicles.append(
                            {
                                "trackId": int(tid) if tid is not None else None,
                                "category": COCO_VEHICLE_CLASSES[int(cls_id)],
                                "conf": float(conf),
                                "bbox": (nx1, ny1, nx2, ny2),
                                "cy": (ny1 + ny2) * 0.5,
                            }
                        )

            def push_event(v: Dict[str, Any], vio_type: str, severity: str, note: str, extra: Dict[str, Any] | None = None):
                tid_key = v["trackId"] if v["trackId"] is not None else f"f{frame_idx}"
                dedup = f"{vio_type}:{tid_key}"
                if dedup in recorded_keys:
                    return
                recorded_keys.add(dedup)
                ev_idx = len(events) + 1
                evidence_ref = f"EVD-{camera_id.upper()}-F{frame_idx:04d}-{ev_idx:02d}"
                snap = _encode_evidence_snapshot(
                    frame,
                    v["bbox"],
                    f"{vio_type} ({int(round(v['conf']*100))}%)",
                    stop_line_y,
                    camera_id,
                    ts,
                    signal_state,
                    cv2,
                )
                events.append(
                    {
                        "evidenceRef": evidence_ref,
                        "type": vio_type,
                        "severity": severity,
                        "cameraId": camera_id,
                        "vehicleClass": v["category"],
                        "trackId": v["trackId"],
                        "frameIndex": frame_idx,
                        "timestampSec": ts,
                        "confidenceScore": round(v["conf"], 3),
                        "signalStateAtEvent": signal_state,
                        "requiresHumanReview": True,
                        "reviewStatus": "Pending Review",
                        "notes": note,
                        "evidenceImageDataUrl": snap,
                        **(extra or {}),
                    }
                )

            for v in vehicles:
                x1, y1, x2, y2 = v["bbox"]
                cy = v["cy"]
                tid = v["trackId"]

                # 1 & 2. Red-Light Jump & Stop-Line Breach
                if signal_state == "RED" and tid is not None:
                    prev_cy = prev_cy_by_track.get(tid)
                    if prev_cy is not None:
                        crossed = (
                            (prev_cy < stop_line_y <= cy)
                            if expected_direction == "down"
                            else (prev_cy > stop_line_y >= cy)
                        )
                        if crossed:
                            push_event(
                                v,
                                "Red Signal Jump",
                                "High",
                                f"Tracked vehicle #{tid} centroid crossed stop line while signal state was RED. Manual review required.",
                            )
                        elif y1 < stop_line_y < y2 and abs(cy - prev_cy) > 0.005:
                            push_event(
                                v,
                                "Stop Line Breach",
                                "Medium",
                                f"Tracked vehicle #{tid} encroached past stop line during RED phase. Confirm wheel position manually.",
                            )

                # 3. Wrong-Way Movement
                if tid is not None and tid in prev_cy_by_track:
                    dy = cy - prev_cy_by_track[tid]
                    moving_wrong = (expected_direction == "down" and dy < -0.015) or (
                        expected_direction == "up" and dy > 0.015
                    )
                    if moving_wrong:
                        wrong_way_hits[tid] = wrong_way_hits.get(tid, 0) + 1
                        if wrong_way_hits[tid] >= 2:
                            push_event(
                                v,
                                "Wrong-Way Movement",
                                "High",
                                f"Tracked vehicle #{tid} moved opposite configured lane direction ('{expected_direction}') across consecutive frames.",
                            )
                    else:
                        wrong_way_hits[tid] = 0

                if tid is not None:
                    prev_cy_by_track[tid] = cy

                # 4. Motorcycle passenger counting & possible triple-riding
                if v["category"] == "Motorcycle":
                    riders = sum(1 for p in persons if _box_iou_ratio_inside_moto(p, v["bbox"]) >= 0.35)
                    if riders >= 3:
                        push_event(
                            v,
                            "Possible Triple-Riding",
                            "Medium",
                            f"Detected approximately {riders} person regions overlapping motorcycle #{tid or 'untracked'}. "
                            "Occlusion can affect person counts — manual officer review required.",
                            extra={"riderCount": riders},
                        )

                    # 5. Optional real helmet model check ONLY when user supplied local helmet weights
                    if helmet_model is not None:
                        px1, py1, px2, py2 = (
                            max(0, int((x1 - 0.02) * width)),
                            max(0, int((y1 - (y2 - y1) * 0.65) * height)),
                            min(width, int((x2 + 0.02) * width)),
                            min(height, int(y2 * height)),
                        )
                        if px2 > px1 + 12 and py2 > py1 + 12:
                            crop = frame[py1:py2, px1:px2]
                            h_res = helmet_model.predict(crop, conf=0.35, device=device, verbose=False)
                            h_boxes = h_res[0].boxes
                            if h_boxes is not None and len(h_boxes) > 0:
                                names = h_res[0].names or {}
                                for h_cls, h_conf in zip(h_boxes.cls.cpu().tolist(), h_boxes.conf.cpu().tolist()):
                                    label_str = str(names.get(int(h_cls), "")).lower().replace("-", " ").replace("_", " ")
                                    tokens = set(label_str.split())
                                    is_no_helmet = (
                                        ("no" in tokens and "helmet" in tokens)
                                        or ("without" in tokens and "helmet" in tokens)
                                        or "nohelmet" in tokens
                                    )
                                    if is_no_helmet:
                                        push_event(
                                            v,
                                            "Missing Helmet",
                                            "Medium",
                                            f"Custom local helmet model flagged possible missing helmet ({int(round(float(h_conf)*100))}% conf). Manual review mandatory.",
                                            extra={
                                                "helmetStatus": "Uncertain",
                                                "riderCount": max(1, riders),
                                            },
                                        )
                                        break

            processed += 1
            frame_idx += 1

        elapsed = round(time.perf_counter() - t0, 2)
        return {
            "dataSource": "LOCAL_CV_REVIEW",
            "filename": original_filename,
            "cameraId": camera_id,
            "signalState": signal_state,
            "expectedDirection": expected_direction,
            "stopLineY": stop_line_y,
            "processedFrames": processed,
            "processingTimeSec": elapsed,
            "model": rt["modelFilename"],
            "helmetModelAvailable": helmet_model is not None,
            "helmetModelStatus": (
                f"Loaded ({helmet_path.name})"
                if helmet_path is not None
                else "Not installed — place a compatible helmet detector at cv_service/models/helmet.pt"
            ),
            "requiresHumanReviewAlways": True,
            "eventsTruncated": len(events) >= 30,
            "events": events,
        }
    finally:
        cap.release()
