"""
TRAFFIQ AI - Local CV CLI Test Tool
-----------------------------------
Run checks or analyze a local MP4 traffic video from the terminal without the browser:

  python cv_service/test_cli.py --check
  python cv_service/test_cli.py --video path/to/sample.mp4 --line-y 0.62 --out report.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from detector import LocalYoloDetector, ModelUnavailableError, get_runtime_status


def main() -> int:
    parser = argparse.ArgumentParser(description="TRAFFIQ AI Local YOLO Video Test CLI")
    parser.add_argument("--check", action="store_true", help="Inspect Python/OpenCV/CUDA/YOLO readiness")
    parser.add_argument("--video", type=str, help="Path to local MP4 traffic video")
    parser.add_argument("--model", type=str, default=None, help="Model filename or path (e.g. yolo11n.pt)")
    parser.add_argument("--conf", type=float, default=0.30, help="Confidence threshold (0.10..0.95)")
    parser.add_argument("--line-y", type=float, default=0.62, help="Normalized counting line Y (0.15..0.85)")
    parser.add_argument("--sample-fps", type=float, default=3.0, help="Target sampling FPS")
    parser.add_argument("--max-frames", type=int, default=180, help="Max sampled frames to process")
    parser.add_argument("--out", type=str, default=None, help="Optional JSON output file (without base64 images)")
    args = parser.parse_args()

    status = get_runtime_status(args.model)
    print(json.dumps(status, indent=2))

    if args.check or not args.video:
        if not status["ready"]:
            print("\nNOT READY. Missing components:", ", ".join(status["missingComponents"]))
            return 2
        return 0

    video_path = Path(args.video).resolve()
    if not video_path.is_file():
        print(f"ERROR: Video file not found: {video_path}", file=sys.stderr)
        return 1

    detector = LocalYoloDetector()
    try:
        result = detector.analyze_video(
            video_path=video_path,
            original_filename=video_path.name,
            conf_threshold=args.conf,
            line_y_ratio=args.line_y,
            sample_fps=args.sample_fps,
            max_frames=args.max_frames,
            max_preview_frames=0,
            explicit_model=args.model,
        )
    except (ModelUnavailableError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    print("\n--- ANALYSIS SUMMARY ---")
    print(json.dumps(result["summary"], indent=2))
    print("\n--- SIMULATION PAYLOAD ---")
    print(json.dumps(result["simulationPayload"], indent=2))

    if args.out:
        out_path = Path(args.out).resolve()
        out_path.write_text(json.dumps(result, indent=2), encoding="utf-8")
        print(f"\nSaved full JSON report to: {out_path}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
