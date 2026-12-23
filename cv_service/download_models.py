"""
Download official pretrained open-source weights for TRAFFIQ AI CV Service.
Usage:
    python cv_service/download_models.py
    python cv_service/download_models.py --vehicle-model yolo11s.pt
    python cv_service/download_models.py --skip-plate
"""

from __future__ import annotations

import argparse
import sys
import urllib.request
from pathlib import Path

MODELS_DIR = Path(__file__).resolve().parent / "models"

VEHICLE_MODELS = {
    "yolo11n.pt": "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt",
    "yolov8n.pt": "https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt",
    "yolo11s.pt": "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s.pt",
}

PLATE_MODEL_NAME = "license_plate_detector.pt"
PLATE_MODEL_URL = (
    "https://huggingface.co/morsetechlab/yolov11-license-plate-detection/"
    "resolve/main/license-plate-finetune-v1n.pt"
)


def download_file(url: str, dest: Path) -> None:
    if dest.is_file() and dest.stat().st_size > 100_000:
        print(f"[SKIP] {dest.name} already exists ({dest.stat().st_size / (1024 * 1024):.1f} MB)")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"[DOWNLOAD] {dest.name} from {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "TRAFFIQ-AI/2.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as out:
        while True:
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            out.write(chunk)
    if tmp.stat().st_size < 100_000:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded file for {dest.name} looks too small or invalid.")
    tmp.replace(dest)
    print(f"[OK] Saved {dest.name} ({dest.stat().st_size / (1024 * 1024):.1f} MB)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Download TRAFFIQ AI YOLO weights")
    parser.add_argument(
        "--vehicle-model",
        default="yolo11n.pt",
        choices=sorted(VEHICLE_MODELS.keys()),
        help="Pretrained YOLO vehicle detector weights to download",
    )
    parser.add_argument(
        "--skip-plate",
        action="store_true",
        help="Skip downloading the license-plate detector model",
    )
    args = parser.parse_args()

    download_file(VEHICLE_MODELS[args.vehicle_model], MODELS_DIR / args.vehicle_model)
    if not args.skip_plate:
        download_file(PLATE_MODEL_URL, MODELS_DIR / PLATE_MODEL_NAME)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
