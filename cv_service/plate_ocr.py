"""
TRAFFIQ AI - Number Plate Detection, OpenCV Preprocessing & OCR Pipeline
------------------------------------------------------------------------
Honesty & Privacy Principles:
- Uses a real pretrained YOLO plate detection model when installed locally
  (e.g., cv_service/models/license_plate_detector.pt).
- NEVER fabricates, guesses, or auto-completes unreadable license plates.
- NEVER silently substitutes ambiguous OCR characters (e.g. O <-> 0, I <-> 1).
- Preserves the raw OCR text and original confidence score for human auditing.
- Marks blurry, tiny, or empty reads as "Unreadable".
- Marks low-confidence reads as "Needs Manual Review".
- Does NOT query government databases or attempt owner/personal lookup.
"""

from __future__ import annotations

import importlib.util
import logging
import os
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("traffiq.plate_ocr")

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
DEFAULT_PLATE_MODEL_NAME = os.environ.get("PLATE_MODEL_PATH", "license_plate_detector.pt")
DEFAULT_PLATE_REVIEW_THRESHOLD = float(os.environ.get("PLATE_CONF_THRESHOLD", "0.65"))
MIN_PLATE_WIDTH_PX = int(os.environ.get("MIN_PLATE_WIDTH_PX", "36"))
MIN_PLATE_HEIGHT_PX = int(os.environ.get("MIN_PLATE_HEIGHT_PX", "12"))
MIN_BLUR_LAPLACIAN_VAR = float(os.environ.get("MIN_PLATE_SHARPNESS", "35.0"))

PLATE_MODEL_CANDIDATES = [
    "license_plate_detector.pt",
    "license-plate-finetune-v1n.pt",
    "plate_detector.pt",
    "best_plate.pt",
]

ALNUM_KEEP_RE = re.compile(r"[^A-Za-z0-9\- ]+")
ALNUM_ONLY_RE = re.compile(r"[^A-Za-z0-9]+")


def _module_available(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def resolve_plate_model_path(explicit_path: Optional[str] = None) -> Tuple[Optional[Path], str]:
    """Locate a local pretrained YOLO license-plate detection model."""
    candidate = (explicit_path or DEFAULT_PLATE_MODEL_NAME).strip()
    if not candidate:
        candidate = "license_plate_detector.pt"

    p = Path(candidate)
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
        for name in PLATE_MODEL_CANDIDATES:
            search_paths.append(MODELS_DIR / name)
            search_paths.append(BASE_DIR / name)

    for sp in search_paths:
        try:
            if sp.is_file() and sp.stat().st_size > 100_000:
                return sp.resolve(), sp.name
        except OSError:
            continue

    return None, p.name


def get_ocr_engine_status() -> Dict[str, Any]:
    """Report which real OCR engines are installed locally (without loading weights)."""
    has_rapidocr = _module_available("rapidocr_onnxruntime")
    has_pytesseract = _module_available("pytesseract")
    tesseract_bin_ok = False
    if has_pytesseract:
        try:
            import shutil

            tesseract_bin_ok = shutil.which("tesseract") is not None
        except Exception:
            tesseract_bin_ok = False

    preferred = "none"
    if has_rapidocr:
        preferred = "rapidocr_onnxruntime"
    elif has_pytesseract and tesseract_bin_ok:
        preferred = "pytesseract"

    return {
        "ocrAvailable": preferred != "none",
        "ocrEngine": preferred,
        "rapidocrInstalled": has_rapidocr,
        "pytesseractInstalled": has_pytesseract,
        "tesseractBinaryFound": tesseract_bin_ok,
    }


def preprocess_plate_variants(crop_bgr: Any, cv2_mod: Any, np_mod: Any) -> List[Tuple[str, Any]]:
    """
    Produce OpenCV-preprocessed variants of a cropped license plate image.
    Returns list of (variant_name, image_bgr_or_gray).
    """
    if crop_bgr is None or crop_bgr.size == 0:
        return []

    h, w = crop_bgr.shape[:2]
    if h < 4 or w < 8:
        return []

    # Upscale small crops so OCR receives crisp character strokes
    target_h = 96
    if h < target_h:
        scale = min(4.0, target_h / float(h))
        up = cv2_mod.resize(
            crop_bgr,
            (max(16, int(round(w * scale))), max(16, int(round(h * scale)))),
            interpolation=cv2_mod.INTER_CUBIC,
        )
    else:
        up = crop_bgr.copy()

    gray = cv2_mod.cvtColor(up, cv2_mod.COLOR_BGR2GRAY)
    denoised = cv2_mod.bilateralFilter(gray, 7, 50, 50)
    clahe = cv2_mod.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)

    # Slight unsharp masking helps slightly soft plates
    blur = cv2_mod.GaussianBlur(enhanced, (0, 0), 1.5)
    sharpened = cv2_mod.addWeighted(enhanced, 1.4, blur, -0.4, 0)
    sharpened_bgr = cv2_mod.cvtColor(sharpened, cv2_mod.COLOR_GRAY2BGR)

    # Otsu binarized variant (works great on crisp high-contrast plates)
    _, otsu = cv2_mod.threshold(enhanced, 0, 255, cv2_mod.THRESH_BINARY + cv2_mod.THRESH_OTSU)

    # Add quiet border padding so OCR doesn't clip outer characters
    pad = 8
    padded_color = cv2_mod.copyMakeBorder(
        up, pad, pad, pad, pad, cv2_mod.BORDER_REPLICATE
    )
    padded_sharp = cv2_mod.copyMakeBorder(
        sharpened_bgr, pad, pad, pad, pad, cv2_mod.BORDER_REPLICATE
    )
    padded_otsu = cv2_mod.copyMakeBorder(
        otsu, pad, pad, pad, pad, cv2_mod.BORDER_CONSTANT, value=255
    )

    return [
        ("color_upscaled", padded_color),
        ("clahe_sharpened", padded_sharp),
        ("otsu_binary", padded_otsu),
    ]


def compute_sharpness_score(crop_bgr: Any, cv2_mod: Any) -> float:
    """Estimate focus/sharpness using variance of the Laplacian."""
    if crop_bgr is None or crop_bgr.size == 0:
        return 0.0
    gray = cv2_mod.cvtColor(crop_bgr, cv2_mod.COLOR_BGR2GRAY) if len(crop_bgr.shape) == 3 else crop_bgr
    return float(cv2_mod.Laplacian(gray, cv2_mod.CV_64F).var())


def normalize_plate_display_text(raw_text: str) -> str:
    """
    Strip non-plate punctuation/newlines and uppercase whitespace WITHOUT
    silently swapping ambiguous characters (O/0, I/1, S/5, etc.).
    """
    if not raw_text:
        return ""
    cleaned = raw_text.replace("\n", " ").replace("\r", " ")
    cleaned = ALNUM_KEEP_RE.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().upper()
    return cleaned


def classify_plate_readability(
    raw_text: str,
    ocr_confidence: float,
    crop_width: int,
    crop_height: int,
    sharpness: float,
    review_threshold: float = DEFAULT_PLATE_REVIEW_THRESHOLD,
) -> Dict[str, Any]:
    """
    Honest classification of a plate read without hallucination or silent edits.
    Possible reviewStatus values:
      - "Unreadable"
      - "Needs Manual Review"
      - "Recognized (Verify)"
    """
    normalized = normalize_plate_display_text(raw_text)
    alnum_compact = ALNUM_ONLY_RE.sub("", normalized)
    reasons: List[str] = []

    if crop_width < MIN_PLATE_WIDTH_PX or crop_height < MIN_PLATE_HEIGHT_PX:
        reasons.append(f"crop too small ({crop_width}x{crop_height}px)")
    if sharpness < MIN_BLUR_LAPLACIAN_VAR:
        reasons.append(f"low sharpness ({sharpness:.1f})")

    conf = max(0.0, min(1.0, float(ocr_confidence)))

    # Decide if totally unreadable
    if len(alnum_compact) < 3 or conf < 0.25 or (
        (crop_width < MIN_PLATE_WIDTH_PX or crop_height < MIN_PLATE_HEIGHT_PX) and conf < 0.55
    ):
        if len(alnum_compact) < 3:
            reasons.append("insufficient readable characters")
        if conf < 0.25:
            reasons.append(f"OCR confidence too low ({conf:.0%})")
        return {
            "plateText": "Unreadable",
            "rawText": raw_text.strip(),
            "ocrConfidence": round(conf, 3),
            "reviewStatus": "Unreadable",
            "needsManualReview": True,
            "qualityNote": "; ".join(reasons) if reasons else "obscured or unreadable plate",
        }

    # Check if valid plate-length range (most global plates are 4-12 chars)
    if len(alnum_compact) < 4 or len(alnum_compact) > 13:
        reasons.append(f"unusual character count ({len(alnum_compact)})")
    if conf < review_threshold:
        reasons.append(f"confidence below {review_threshold:.0%} threshold")

    if reasons:
        return {
            "plateText": normalized,
            "rawText": raw_text.strip(),
            "ocrConfidence": round(conf, 3),
            "reviewStatus": "Needs Manual Review",
            "needsManualReview": True,
            "qualityNote": "; ".join(reasons),
        }

    return {
        "plateText": normalized,
        "rawText": raw_text.strip(),
        "ocrConfidence": round(conf, 3),
        "reviewStatus": "Recognized (Verify)",
        "needsManualReview": False,
        "qualityNote": "clear OCR read — human verification recommended before any action",
    }


def _box_overlap_vehicle(
    plate_box: Tuple[float, float, float, float],
    vehicle_box: Tuple[float, float, float, float],
) -> float:
    """Fraction of plate area lying inside a vehicle bounding box."""
    px1, py1, px2, py2 = plate_box
    vx1, vy1, vx2, vy2 = vehicle_box
    ix1, iy1 = max(px1, vx1), max(py1, vy1)
    ix2, iy2 = min(px2, vx2), min(py2, vy2)
    if ix2 <= ix1 or iy2 <= iy1:
        return 0.0
    inter = (ix2 - ix1) * (iy2 - iy1)
    p_area = max(1e-6, (px2 - px1) * (py2 - py1))
    return inter / p_area


def associate_plate_to_vehicle(
    plate_box_norm: Tuple[float, float, float, float],
    vehicle_detections: List[Dict[str, Any]],
    min_overlap: float = 0.50,
) -> Optional[Dict[str, Any]]:
    """Find the tracked vehicle enclosing a detected license plate."""
    best: Optional[Dict[str, Any]] = None
    best_score = 0.0
    for det in vehicle_detections:
        b = det["bboxNorm"]
        v_box = (b["x1"], b["y1"], b["x2"], b["y2"])
        overlap = _box_overlap_vehicle(plate_box_norm, v_box)
        if overlap < min_overlap:
            continue
        # Prefer tighter enclosing box when vehicles overlap
        v_area = max(1e-4, (v_box[2] - v_box[0]) * (v_box[3] - v_box[1]))
        score = overlap - 0.1 * v_area
        if score > best_score:
            best_score = score
            best = det
    return best


@dataclass
class PlateObservation:
    plate_id: str
    track_id: Optional[int]
    vehicle_category: str
    plate_text: str
    raw_text: str
    ocr_confidence: float
    detector_confidence: float
    review_status: str
    needs_manual_review: bool
    quality_note: str
    ocr_engine: str
    variant_used: str
    timestamp_sec: float
    frame_index: int
    sharpness: float
    crop_width: int
    crop_height: int
    crop_filename: str
    bbox_norm: Dict[str, float]
    quality_rank: float
    audit_history: List[Dict[str, Any]] = field(default_factory=list)

    def to_api_dict(self, job_id: Optional[str] = None) -> Dict[str, Any]:
        crop_url = (
            f"/jobs/{job_id}/plates/{self.crop_filename}"
            if job_id and self.crop_filename
            else None
        )
        return {
            "plateId": self.plate_id,
            "trackId": self.track_id,
            "vehicleCategory": self.vehicle_category,
            "plateText": self.plate_text,
            "rawOcrText": self.raw_text,
            "ocrConfidence": self.ocr_confidence,
            "detectorConfidence": self.detector_confidence,
            "reviewStatus": self.review_status,
            "needsManualReview": self.needs_manual_review,
            "qualityNote": self.quality_note,
            "ocrEngine": self.ocr_engine,
            "preprocessVariant": self.variant_used,
            "timestampSec": self.timestamp_sec,
            "frameIndex": self.frame_index,
            "sharpness": round(self.sharpness, 1),
            "cropSize": {"width": self.crop_width, "height": self.crop_height},
            "bboxNorm": self.bbox_norm,
            "cropUrl": crop_url,
            "cropFilename": self.crop_filename,
            "attemptsRecorded": len(self.audit_history) + 1,
        }


class PlateRecognitionPipeline:
    """
    Persistent, thread-safe license plate detector + OpenCV preprocessor + OCR runner.
    Loads models once and reuses them across requests/jobs.
    """

    def __init__(self, review_threshold: float = DEFAULT_PLATE_REVIEW_THRESHOLD) -> None:
        self._lock = threading.Lock()
        self._plate_model = None
        self._plate_model_path: Optional[Path] = None
        self._rapidocr = None
        self._ocr_engine: str = "none"
        self._ocr_initialized = False
        self.review_threshold = max(0.30, min(0.95, float(review_threshold)))

    def get_status(self) -> Dict[str, Any]:
        plate_path, requested_name = resolve_plate_model_path()
        ocr_info = get_ocr_engine_status()
        return {
            "plateModelAvailable": plate_path is not None,
            "plateModelFilename": plate_path.name if plate_path else requested_name,
            "plateModelLoaded": self._plate_model is not None,
            "reviewConfidenceThreshold": self.review_threshold,
            **ocr_info,
        }

    def _ensure_plate_model(self, device: str = "cpu"):
        plate_path, _ = resolve_plate_model_path()
        if plate_path is None:
            return None, None
        with self._lock:
            if self._plate_model is None or self._plate_model_path != plate_path:
                from ultralytics import YOLO  # type: ignore

                self._plate_model = YOLO(str(plate_path))
                self._plate_model_path = plate_path
                logger.info("Loaded plate detection model: %s", plate_path.name)
            return self._plate_model, plate_path

    def _ensure_ocr_engine(self) -> str:
        if self._ocr_initialized:
            return self._ocr_engine
        with self._lock:
            if self._ocr_initialized:
                return self._ocr_engine
            ocr_info = get_ocr_engine_status()
            if ocr_info["rapidocrInstalled"]:
                try:
                    from rapidocr_onnxruntime import RapidOCR  # type: ignore

                    self._rapidocr = RapidOCR()
                    self._ocr_engine = "rapidocr_onnxruntime"
                    logger.info("Initialized RapidOCR (ONNX Runtime CPU engine)")
                except Exception as exc:
                    logger.warning("Failed initializing RapidOCR: %s", exc)
            if self._ocr_engine == "none" and ocr_info["pytesseractInstalled"] and ocr_info["tesseractBinaryFound"]:
                self._ocr_engine = "pytesseract"
                logger.info("Initialized Tesseract OCR fallback")
            self._ocr_initialized = True
            return self._ocr_engine

    def _run_ocr_on_variant(self, img: Any, cv2_mod: Any) -> Tuple[str, float]:
        engine = self._ensure_ocr_engine()
        if engine == "rapidocr_onnxruntime" and self._rapidocr is not None:
            try:
                # RapidOCR expects BGR or grayscale ndarray
                results, _ = self._rapidocr(img)
                if not results:
                    return "", 0.0
                # Sort text boxes left-to-right (top-to-bottom for 2-line plates)
                parsed: List[Tuple[float, float, str, float]] = []
                for item in results:
                    if len(item) >= 3:
                        box, text, score = item[0], str(item[1] or ""), float(item[2] or 0.0)
                        ys = [pt[1] for pt in box] if box else [0.0]
                        xs = [pt[0] for pt in box] if box else [0.0]
                        parsed.append((min(ys), min(xs), text.strip(), score))
                if not parsed:
                    return "", 0.0
                # Bucket rows by vertical center to preserve single/two-line reading order
                row_h = max(12.0, img.shape[0] * 0.35)
                parsed.sort(key=lambda t: (int(t[0] // row_h), t[1]))
                texts = [t[2] for t in parsed if t[2]]
                confs = [t[3] for t in parsed if t[2]]
                if not texts:
                    return "", 0.0
                # Weight confidence by text length so tiny noise specks don't tank or inflate score
                weights = [max(1, len(t)) for t in texts]
                avg_conf = sum(c * w for c, w in zip(confs, weights)) / float(sum(weights))
                return " ".join(texts), max(0.0, min(1.0, avg_conf))
            except Exception as exc:
                logger.debug("RapidOCR error on plate crop: %s", exc)
                return "", 0.0

        if engine == "pytesseract":
            try:
                import pytesseract  # type: ignore

                gray = (
                    cv2_mod.cvtColor(img, cv2_mod.COLOR_BGR2GRAY)
                    if len(img.shape) == 3
                    else img
                )
                cfg = "--oem 3 --psm 7 -c tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-"
                data = pytesseract.image_to_data(
                    gray, config=cfg, output_type=pytesseract.Output.DICT, timeout=10
                )
                words: List[str] = []
                confs: List[float] = []
                for txt, conf_raw in zip(data.get("text", []), data.get("conf", [])):
                    t = str(txt or "").strip()
                    try:
                        c = float(conf_raw)
                    except (TypeError, ValueError):
                        c = -1.0
                    if t and c >= 0:
                        words.append(t)
                        confs.append(c / 100.0)
                if not words:
                    return "", 0.0
                avg_conf = sum(confs) / float(len(confs))
                return " ".join(words), max(0.0, min(1.0, avg_conf))
            except Exception as exc:
                logger.debug("Tesseract error on plate crop: %s", exc)
                return "", 0.0

        return "", 0.0

    def read_plate_crop(self, crop_bgr: Any, cv2_mod: Any, np_mod: Any) -> Dict[str, Any]:
        """
        Preprocess a cropped plate region with OpenCV, run OCR on variants,
        and return the highest-scoring honest OCR result.
        """
        if crop_bgr is None or crop_bgr.size == 0:
            return {
                "plateText": "Unreadable",
                "rawText": "",
                "ocrConfidence": 0.0,
                "reviewStatus": "Unreadable",
                "needsManualReview": True,
                "qualityNote": "empty plate crop",
                "ocrEngine": self._ensure_ocr_engine(),
                "variantUsed": "none",
                "sharpness": 0.0,
                "cropWidth": 0,
                "cropHeight": 0,
            }

        ch, cw = crop_bgr.shape[:2]
        sharpness = compute_sharpness_score(crop_bgr, cv2_mod)
        engine = self._ensure_ocr_engine()
        if engine == "none":
            return {
                "plateText": "Unreadable",
                "rawText": "",
                "ocrConfidence": 0.0,
                "reviewStatus": "Unreadable",
                "needsManualReview": True,
                "qualityNote": "no OCR engine installed (install rapidocr-onnxruntime or tesseract)",
                "ocrEngine": "none",
                "variantUsed": "none",
                "sharpness": sharpness,
                "cropWidth": cw,
                "cropHeight": ch,
            }

        variants = preprocess_plate_variants(crop_bgr, cv2_mod, np_mod)
        best_raw = ""
        best_conf = 0.0
        best_variant = "none"
        best_score = -1.0

        for v_name, v_img in variants:
            raw_text, conf = self._run_ocr_on_variant(v_img, cv2_mod)
            compact = ALNUM_ONLY_RE.sub("", raw_text)
            # Prefer plausible length + higher OCR confidence
            len_bonus = 0.15 if 4 <= len(compact) <= 12 else 0.0
            score = conf + len_bonus if len(compact) >= 3 else conf * 0.2
            if score > best_score:
                best_score = score
                best_raw = raw_text
                best_conf = conf
                best_variant = v_name
            # Early stop if we already got a very confident, clean read
            if conf >= 0.88 and 5 <= len(compact) <= 12:
                break

        classified = classify_plate_readability(
            raw_text=best_raw,
            ocr_confidence=best_conf,
            crop_width=cw,
            crop_height=ch,
            sharpness=sharpness,
            review_threshold=self.review_threshold,
        )
        return {
            **classified,
            "ocrEngine": engine,
            "variantUsed": best_variant,
            "sharpness": sharpness,
            "cropWidth": cw,
            "cropHeight": ch,
        }

    def detect_plates_in_frame(
        self,
        frame_bgr: Any,
        vehicle_detections: List[Dict[str, Any]],
        frame_index: int,
        timestamp_sec: float,
        plates_dir: Path,
        cv2_mod: Any,
        np_mod: Any,
        device: str = "cpu",
        conf_threshold: float = 0.30,
        plate_observations: Optional[Dict[str, PlateObservation]] = None,
        next_plate_seq: int = 1,
    ) -> Tuple[List[Dict[str, Any]], int]:
        """
        Detect license plates in frame, associate to tracked vehicles, preprocess + OCR,
        save crops, and deduplicate per tracked vehicle keeping the best observation.
        Returns (frame_plate_boxes, updated_next_plate_seq).
        """
        plate_model, _ = self._ensure_plate_model(device=device)
        if plate_model is None:
            return [], next_plate_seq

        h, w = frame_bgr.shape[:2]
        frame_plate_boxes: List[Dict[str, Any]] = []
        if plate_observations is None:
            plate_observations = {}

        try:
            with self._lock:
                results = plate_model.predict(
                    frame_bgr,
                    conf=max(0.20, min(0.85, conf_threshold)),
                    device=device,
                    verbose=False,
                )
        except Exception as exc:
            logger.warning("Plate detector inference failed on frame %d: %s", frame_index, exc)
            return [], next_plate_seq

        boxes = results[0].boxes
        if boxes is None or len(boxes) == 0:
            return [], next_plate_seq

        xyxy_list = boxes.xyxy.cpu().tolist()
        conf_list = boxes.conf.cpu().tolist()
        plates_dir.mkdir(parents=True, exist_ok=True)

        for (x1, y1, x2, y2), det_conf in zip(xyxy_list, conf_list):
            det_conf_f = round(float(det_conf), 3)
            nx1 = max(0.0, min(1.0, x1 / w))
            ny1 = max(0.0, min(1.0, y1 / h))
            nx2 = max(0.0, min(1.0, x2 / w))
            ny2 = max(0.0, min(1.0, y2 / h))

            # Slight padding around plate for OCR margin
            pad_x = max(2, int((x2 - x1) * 0.06))
            pad_y = max(2, int((y2 - y1) * 0.12))
            cx1 = max(0, int(x1) - pad_x)
            cy1 = max(0, int(y1) - pad_y)
            cx2 = min(w, int(x2) + pad_x)
            cy2 = min(h, int(y2) + pad_y)
            if cx2 <= cx1 + 4 or cy2 <= cy1 + 4:
                continue

            crop = frame_bgr[cy1:cy2, cx1:cx2]
            matched_veh = associate_plate_to_vehicle((nx1, ny1, nx2, ny2), vehicle_detections)
            track_id = matched_veh.get("trackId") if matched_veh else None
            veh_cat = matched_veh.get("category", "Vehicle") if matched_veh else "Unassociated"

            # Deduplication key: one best record per tracked vehicle; fallback by grid cell if untracked
            if track_id is not None:
                dedup_key = f"track-{track_id}"
            else:
                cell_x = int(((nx1 + nx2) * 0.5) * 6)
                cell_y = int(((ny1 + ny2) * 0.5) * 6)
                dedup_key = f"untracked-f{frame_index}-c{cell_x}_{cell_y}"

            ocr_res = self.read_plate_crop(crop, cv2_mod, np_mod)
            sharpness = ocr_res["sharpness"]
            area = (cx2 - cx1) * (cy2 - cy1)
            # Rank: readable > needs review > unreadable, then OCR confidence, then sharpness/area
            status_tier = (
                2.0
                if ocr_res["reviewStatus"] == "Recognized (Verify)"
                else 1.0
                if ocr_res["reviewStatus"] == "Needs Manual Review"
                else 0.0
            )
            quality_rank = (
                status_tier * 10.0
                + ocr_res["ocrConfidence"] * 5.0
                + min(1.5, area / 4000.0)
                + min(1.0, sharpness / 400.0)
            )

            existing = plate_observations.get(dedup_key)
            plate_bbox_dict = {
                "x1": round(nx1, 4),
                "y1": round(ny1, 4),
                "x2": round(nx2, 4),
                "y2": round(ny2, 4),
            }

            frame_plate_boxes.append(
                {
                    "trackId": track_id,
                    "vehicleCategory": veh_cat,
                    "detectorConfidence": det_conf_f,
                    "plateText": ocr_res["plateText"],
                    "ocrConfidence": ocr_res["ocrConfidence"],
                    "reviewStatus": ocr_res["reviewStatus"],
                    "bboxNorm": plate_bbox_dict,
                }
            )

            if existing is None:
                if track_id is None and len(plate_observations) >= 200:
                    continue
                plate_id = f"plate_{next_plate_seq:04d}"
                next_plate_seq += 1
                crop_filename = f"{plate_id}.jpg"
                crop_path = plates_dir / crop_filename
                wrote = bool(
                    cv2_mod.imwrite(str(crop_path), crop, [int(cv2_mod.IMWRITE_JPEG_QUALITY), 92])
                )
                if not wrote:
                    logger.warning("Failed writing plate crop %s", crop_filename)
                    continue
                plate_observations[dedup_key] = PlateObservation(
                    plate_id=plate_id,
                    track_id=track_id,
                    vehicle_category=veh_cat,
                    plate_text=ocr_res["plateText"],
                    raw_text=ocr_res["rawText"],
                    ocr_confidence=ocr_res["ocrConfidence"],
                    detector_confidence=det_conf_f,
                    review_status=ocr_res["reviewStatus"],
                    needs_manual_review=ocr_res["needsManualReview"],
                    quality_note=ocr_res["qualityNote"],
                    ocr_engine=ocr_res["ocrEngine"],
                    variant_used=ocr_res["variantUsed"],
                    timestamp_sec=timestamp_sec,
                    frame_index=frame_index,
                    sharpness=sharpness,
                    crop_width=ocr_res["cropWidth"],
                    crop_height=ocr_res["cropHeight"],
                    crop_filename=crop_filename,
                    bbox_norm=plate_bbox_dict,
                    quality_rank=quality_rank,
                )
            elif quality_rank > existing.quality_rank:
                # Preserve previous read in audit history before upgrading best crop
                existing.audit_history.append(
                    {
                        "frameIndex": existing.frame_index,
                        "timestampSec": existing.timestamp_sec,
                        "rawOcrText": existing.raw_text,
                        "plateText": existing.plate_text,
                        "ocrConfidence": existing.ocr_confidence,
                        "reviewStatus": existing.review_status,
                    }
                )
                crop_path = plates_dir / existing.crop_filename
                if not cv2_mod.imwrite(str(crop_path), crop, [int(cv2_mod.IMWRITE_JPEG_QUALITY), 92]):
                    logger.warning("Failed updating plate crop %s", existing.crop_filename)
                existing.vehicle_category = veh_cat
                existing.plate_text = ocr_res["plateText"]
                existing.raw_text = ocr_res["rawText"]
                existing.ocr_confidence = ocr_res["ocrConfidence"]
                existing.detector_confidence = det_conf_f
                existing.review_status = ocr_res["reviewStatus"]
                existing.needs_manual_review = ocr_res["needsManualReview"]
                existing.quality_note = ocr_res["qualityNote"]
                existing.ocr_engine = ocr_res["ocrEngine"]
                existing.variant_used = ocr_res["variantUsed"]
                existing.timestamp_sec = timestamp_sec
                existing.frame_index = frame_index
                existing.sharpness = sharpness
                existing.crop_width = ocr_res["cropWidth"]
                existing.crop_height = ocr_res["cropHeight"]
                existing.bbox_norm = plate_bbox_dict
                existing.quality_rank = quality_rank
            else:
                # Keep best, still record alternative read for auditing (capped)
                if len(existing.audit_history) < 10:
                    existing.audit_history.append(
                        {
                            "frameIndex": frame_index,
                            "timestampSec": timestamp_sec,
                            "rawOcrText": ocr_res["rawText"],
                            "plateText": ocr_res["plateText"],
                            "ocrConfidence": ocr_res["ocrConfidence"],
                            "reviewStatus": ocr_res["reviewStatus"],
                        }
                    )

        return frame_plate_boxes, next_plate_seq
