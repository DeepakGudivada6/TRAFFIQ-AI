"""
TRAFFIQ AI CV Service - Unit, Integration, and Real Video Inference Tests
Run with:
    cv_service/.venv/bin/python -m unittest discover -s cv_service/tests -v
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVICE_DIR))

import cv2  # type: ignore
import numpy as np  # type: ignore
from fastapi.testclient import TestClient

from jobs import JobManager
from plate_ocr import (
    PlateRecognitionPipeline,
    associate_plate_to_vehicle,
    classify_plate_readability,
    normalize_plate_display_text,
)
from server import app

SCRATCH_DIR = Path(
    os.environ.get(
        "CV_TEST_MEDIA_DIR",
        "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/1977cbe4-b3f0-44dc-8f88-f1a8e24ceae4/scratch",
    )
)


class PlateOcrUnitTests(unittest.TestCase):
    def test_empty_and_short_marked_unreadable(self):
        res = classify_plate_readability(
            raw_text="AB", ocr_confidence=0.90, crop_width=120, crop_height=40, sharpness=120.0
        )
        self.assertEqual(res["plateText"], "Unreadable")
        self.assertEqual(res["reviewStatus"], "Unreadable")
        self.assertTrue(res["needsManualReview"])

    def test_low_confidence_no_silent_substitution_and_manual_review(self):
        # Deliberately ambiguous characters 'O' and 'I' must NOT be silently changed to '0'/'1'
        res = classify_plate_readability(
            raw_text="AP09 OI 1234", ocr_confidence=0.52, crop_width=140, crop_height=42, sharpness=140.0
        )
        self.assertEqual(res["plateText"], "AP09 OI 1234")
        self.assertEqual(res["rawText"], "AP09 OI 1234")
        self.assertEqual(res["reviewStatus"], "Needs Manual Review")
        self.assertTrue(res["needsManualReview"])

    def test_blurry_crop_flagged_for_manual_review(self):
        res = classify_plate_readability(
            raw_text="MH12DE1433", ocr_confidence=0.85, crop_width=120, crop_height=36, sharpness=12.0
        )
        self.assertEqual(res["reviewStatus"], "Needs Manual Review")
        self.assertTrue(res["needsManualReview"])
        self.assertIn("low sharpness", res["qualityNote"])

    def test_clear_high_confidence_read(self):
        res = classify_plate_readability(
            raw_text="KA01AB1234", ocr_confidence=0.93, crop_width=160, crop_height=48, sharpness=210.0
        )
        self.assertEqual(res["plateText"], "KA01AB1234")
        self.assertEqual(res["reviewStatus"], "Recognized (Verify)")
        self.assertFalse(res["needsManualReview"])

    def test_tiny_low_conf_marked_unreadable(self):
        res = classify_plate_readability(
            raw_text="AB12", ocr_confidence=0.40, crop_width=24, crop_height=9, sharpness=90.0
        )
        self.assertEqual(res["plateText"], "Unreadable")
        self.assertEqual(res["reviewStatus"], "Unreadable")

    def test_normalize_keeps_ambiguous_chars(self):
        self.assertEqual(normalize_plate_display_text("  ap-09\nOI 1234! "), "AP-09 OI 1234")

    def test_associate_plate_to_vehicle(self):
        vehicles = [
            {"trackId": 1, "category": "Car", "bboxNorm": {"x1": 0.1, "y1": 0.2, "x2": 0.4, "y2": 0.7}},
            {"trackId": 2, "category": "Bus", "bboxNorm": {"x1": 0.5, "y1": 0.1, "x2": 0.9, "y2": 0.9}},
        ]
        matched = associate_plate_to_vehicle((0.20, 0.55, 0.30, 0.62), vehicles)
        self.assertIsNotNone(matched)
        self.assertEqual(matched["trackId"], 1)
        unmatched = associate_plate_to_vehicle((0.0, 0.0, 0.05, 0.05), vehicles)
        self.assertIsNone(unmatched)


class JobManagerUnitTests(unittest.TestCase):
    def test_path_traversal_and_cleanup(self):
        with tempfile.TemporaryDirectory() as tmp:
            prev = os.environ.get("CV_TEMP_DIR")
            os.environ["CV_TEMP_DIR"] = tmp
            try:
                jm = JobManager(retention_seconds=3600, max_jobs=4)
                job = jm.create_job("sample.mp4", {"conf": 0.3})
                self.assertIsNone(jm.get_job("../etc/passwd"))
                self.assertIsNone(jm.resolve_plate_crop(job.job_id, "../secret.jpg"))
                self.assertTrue(job.work_dir.is_dir())
                self.assertTrue(jm.delete_job(job.job_id))
                self.assertFalse(job.work_dir.exists())
                self.assertIsNone(jm.get_job(job.job_id))
            finally:
                if prev is None:
                    os.environ.pop("CV_TEMP_DIR", None)
                else:
                    os.environ["CV_TEMP_DIR"] = prev


class RealApiAndVideoInferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_01_health_and_status(self):
        r = self.client.get("/health")
        self.assertEqual(r.status_code, 200)
        h = r.json()
        self.assertTrue(h["ok"])
        self.assertTrue(h["ready"])

        s = self.client.get("/status")
        self.assertEqual(s.status_code, 200)
        st = s.json()
        self.assertTrue(st["ready"])
        self.assertTrue(st["modelWeightsFound"])
        self.assertTrue(st["trackerAvailable"])
        self.assertTrue(st["plateModelAvailable"])
        self.assertTrue(st["ocrAvailable"])
        self.assertNotIn("modelPath", st)  # no internal filesystem path leaked

    def test_02_invalid_uploads_rejected(self):
        # Wrong extension
        r1 = self.client.post("/jobs", files={"video": ("fake.txt", b"hello world" * 200, "text/plain")})
        self.assertEqual(r1.status_code, 400)

        # Bad magic bytes disguised as .mp4
        r2 = self.client.post("/jobs", files={"video": ("bad.mp4", b"NOT_AN_MP4" * 250, "video/mp4")})
        self.assertEqual(r2.status_code, 400)

        # Too small
        r3 = self.client.post("/jobs", files={"video": ("empty.mp4", b"\x00\x00\x00\x18ftyp", "video/mp4")})
        self.assertEqual(r3.status_code, 400)

    def test_03_real_traffic_video_async_pipeline(self):
        video_path = SCRATCH_DIR / "car-detection.mp4"
        if not video_path.is_file():
            self.skipTest(f"Sample video not present at {video_path}")

        # Slice real car-detection.mp4 to the active vehicle window (t=15s..26s)
        with tempfile.TemporaryDirectory() as tmp_clip:
            clip_path = Path(tmp_clip) / "car_active.mp4"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-ss", "16", "-i", str(video_path), "-t", "5",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an",
                    str(clip_path),
                ],
                check=True,
            )
            with clip_path.open("rb") as f:
                r = self.client.post(
                    "/jobs",
                    files={"video": ("car-detection.mp4", f, "video/mp4")},
                    data={"conf": "0.25", "line_y": "0.55", "sample_fps": "10", "max_frames": "60", "enable_plates": "true"},
                )
        self.assertEqual(r.status_code, 202, r.text)
        job_id = r.json()["jobId"]

        # Poll until finished
        deadline = time.time() + 120
        status_data = None
        while time.time() < deadline:
            poll = self.client.get(f"/jobs/{job_id}")
            self.assertEqual(poll.status_code, 200)
            status_data = poll.json()
            if status_data["status"] in ("completed", "failed", "cancelled"):
                break
            time.sleep(0.5)

        self.assertIsNotNone(status_data)
        self.assertEqual(status_data["status"], "completed", status_data)

        # Fetch full result
        res = self.client.get(f"/jobs/{job_id}/result")
        self.assertEqual(res.status_code, 200)
        payload = res.json()
        summary = payload["summary"]
        print("\n[REAL TRAFFIC VIDEO TEST]", {
            "uniqueTrackedVehicles": summary["uniqueTrackedVehicles"],
            "uniqueByClass": summary["uniqueByClass"],
            "totalCrossedLine": summary["totalCrossedLine"],
            "totalFrameDetections": summary["totalFrameDetections"],
            "processedVideo": payload["processedVideo"],
            "platePipeline": payload["platePipeline"],
        })
        self.assertGreater(summary["totalFrameDetections"], 0, "Expected real YOLO car detections")
        self.assertGreater(summary["uniqueTrackedVehicles"], 0, "Expected ByteTrack unique tracked IDs")
        self.assertLessEqual(
            summary["uniqueTrackedVehicles"],
            summary["totalFrameDetections"],
            "Unique tracked IDs cannot exceed total frame detections",
        )
        self.assertEqual(sum(summary["uniqueByClass"].values()), summary["uniqueTrackedVehicles"])
        self.assertTrue(payload["processedVideo"]["available"])

        # Range request on processed MP4
        vr = self.client.get(f"/jobs/{job_id}/video/processed", headers={"Range": "bytes=0-1023"})
        self.assertEqual(vr.status_code, 206)
        self.assertEqual(len(vr.content), 1024)

        # Original MP4 retrievable
        vo = self.client.get(f"/jobs/{job_id}/video/original", headers={"Range": "bytes=0-1023"})
        self.assertEqual(vo.status_code, 206)

        # Exports
        exp_csv = self.client.get(f"/jobs/{job_id}/export?format=csv")
        self.assertEqual(exp_csv.status_code, 200)
        self.assertIn("RecordType,TrackID,VehicleCategory", exp_csv.text)

        exp_json = self.client.get(f"/jobs/{job_id}/export?format=json")
        self.assertEqual(exp_json.status_code, 200)
        self.assertEqual(exp_json.json()["dataSource"], "LOCAL_YOLO_OPENCV")

        # Explicit privacy deletion
        d = self.client.delete(f"/jobs/{job_id}")
        self.assertEqual(d.status_code, 200)
        self.assertEqual(self.client.get(f"/jobs/{job_id}").status_code, 404)

    def test_04_real_plate_detection_and_ocr_on_public_car_image(self):
        img_path = SCRATCH_DIR / "03066.jpg"
        if not img_path.is_file():
            self.skipTest(f"Public plate image not present at {img_path}")

        frame = cv2.imread(str(img_path))
        self.assertIsNotNone(frame)

        # Also run end-to-end as a 2-second MP4 clip through YOLO vehicle + plate detector + OCR
        with tempfile.TemporaryDirectory() as tmp:
            clip_path = Path(tmp) / "plate_test.mp4"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-loop", "1", "-i", str(img_path),
                    "-t", "2", "-r", "5",
                    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    str(clip_path),
                ],
                check=True,
            )
            with clip_path.open("rb") as f:
                r = self.client.post(
                    "/jobs",
                    files={"video": ("plate_test.mp4", f, "video/mp4")},
                    data={"conf": "0.25", "line_y": "0.60", "sample_fps": "2", "max_frames": "10", "enable_plates": "true"},
                )
            self.assertEqual(r.status_code, 202, r.text)
            job_id = r.json()["jobId"]

            deadline = time.time() + 120
            status_data = None
            while time.time() < deadline:
                status_data = self.client.get(f"/jobs/{job_id}").json()
                if status_data["status"] in ("completed", "failed", "cancelled"):
                    break
                time.sleep(0.5)
            self.assertEqual(status_data["status"], "completed", status_data)

            payload = self.client.get(f"/jobs/{job_id}/result").json()
            plates = payload.get("plateResults", [])
            print("\n[REAL PLATE OCR VIDEO TEST]", {
                "vehicleSummary": payload["summary"]["uniqueByClass"],
                "plateCount": len(plates),
                "plates": [
                    {
                        "trackId": p["trackId"],
                        "plateText": p["plateText"],
                        "rawOcrText": p["rawOcrText"],
                        "ocrConfidence": p["ocrConfidence"],
                        "reviewStatus": p["reviewStatus"],
                        "cropSize": p["cropSize"],
                        "ocrEngine": p["ocrEngine"],
                    }
                    for p in plates
                ],
            })
            self.assertTrue(payload["platePipeline"]["ran"])
            self.assertGreater(len(plates), 0, "Expected real license plate detection on 03066.jpg")
            # Verify plate crop JPEG is served cleanly
            crop_name = plates[0]["cropFilename"]
            cr = self.client.get(f"/jobs/{job_id}/plates/{crop_name}")
            self.assertEqual(cr.status_code, 200)
            self.assertEqual(cr.headers["content-type"], "image/jpeg")

            # Clean up
            self.client.delete(f"/jobs/{job_id}")


if __name__ == "__main__":
    unittest.main()
