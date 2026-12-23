# Deploying the TRAFFIQ-AI CV Backend (CPU, No Google Cloud Required)

This service runs in a standard Docker container on **CPU** (no GPU required) and reads the platform-provided `PORT` environment variable.

Recommended platforms supporting Docker web services (check current pricing/tiers before deploying — do not activate paid services without approval):
- **Render** (Web Service → Docker → Root Directory: `cv_service`)
- **Railway** (New Service → GitHub Repo → Root Directory: `cv_service`)
- **Fly.io** (`fly launch` inside `cv_service/`)
- **Coolify / Self-hosted VPS** (Docker Compose / Dockerfile)

## Hardware Sizing (CPU Baseline)
- **Minimum RAM:** 2 GB recommended (PyTorch CPU + YOLO11n + RapidOCR ONNX + OpenCV video writer)
- **Workers:** Keep `--workers 1` so the in-memory job manager and loaded YOLO model are shared cleanly
- **Disk:** Ephemeral `/tmp` space for up to `CV_MAX_STORED_JOBS` jobs (auto-pruned after `CV_JOB_RETENTION_SECONDS`)

## Required Environment Variables (CV Backend)
| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8001` | Port bound by Uvicorn (injected automatically by hosts) |
| `CV_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Allowed CORS origins |
| `CV_API_KEY` | *(empty)* | Set a long random secret to restrict access via `X-CV-API-Key` |
| `YOLO_MODEL_PATH` | `yolo11n.pt` | Vehicle detector weights in `cv_service/models/` |
| `PLATE_MODEL_PATH` | `license_plate_detector.pt` | License-plate detector weights in `cv_service/models/` |
| `CV_PRELOAD_MODEL` | `true` | Load YOLO once at boot |
| `PLATE_CONF_THRESHOLD` | `0.65` | Below this OCR confidence, mark `Needs Manual Review` |
| `CV_JOB_RETENTION_SECONDS` | `3600` | Auto-delete uploaded videos and plate crops after TTL |
| `CV_MAX_STORED_JOBS` | `12` | Max finished jobs kept on disk |
| `CV_MAX_UPLOAD_BYTES` | `104857600` | 100 MB upload limit |

## Connecting TRAFFIQ-AI Frontend (`server.ts`)
Set these environment variables on your TRAFFIQ-AI Node/Express host:
```bash
CV_SERVICE_URL=https://your-cv-backend-domain
CV_API_KEY=the-exact-same-secret-as-above
```
The frontend calls only `/api/cv/*` on `server.ts`. `server.ts` proxies uploads, job polling, HTTP Range video streams, plate crops, cancellation, deletion, and CSV/JSON exports — keeping `CV_API_KEY` private on the server side.

## Local Docker Test
```bash
cd cv_service
docker build -t traffiq-cv .
docker run --rm -p 8001:8001 -e CV_API_KEY=dev-secret traffiq-cv
curl http://127.0.0.1:8001/health
```
