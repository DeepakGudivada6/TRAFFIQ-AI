# TRAFFIQ AI — Local Computer Vision Vehicle Detection Service

This folder provides a **100% local**, open-source **Python + OpenCV + Ultralytics YOLO** vehicle detection, tracking, and virtual-line counting microservice.

- **No paid APIs or cloud services required.**
- **Zero fabricated detections** — if dependencies or model weights are missing, the UI clearly instructs you how to install them.
- **Optimized for Windows systems with NVIDIA GPUs (CUDA)** and includes automatic **CPU fallback**.

---

## 1. Prerequisites

- **Python 3.10 or 3.11** (64-bit recommended)
- Optional (for fast GPU inference): **NVIDIA GPU** with up-to-date CUDA-capable driver (`nvidia-smi` in PowerShell / Command Prompt)

---

## 2. Installation (Windows + NVIDIA GPU Recommended)

Open PowerShell inside the `cv_service` directory:

```powershell
cd cv_service
py -3.11 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip

# Install PyTorch WITH CUDA support (check nvidia-smi for CUDA 12.1 / 12.4)
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124

# Install FastAPI, OpenCV, Ultralytics YOLO, and ByteTrack dependency (lapx)
pip install -r requirements.txt
```

### CPU-Only Fallback (Windows / Linux / macOS)

If you do not have an NVIDIA GPU, skip the CUDA PyTorch line:

```bash
cd cv_service
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
```

The service automatically falls back to `cpu` when CUDA is unavailable.

---

## 3. Official YOLO Model Weights Download

Weights are **not bundled** in the repository. Download official open-source weights from Ultralytics GitHub Releases and place them in `cv_service/models/`:

```powershell
mkdir -Force models

# Recommended (fast, accurate, ~5.4 MB):
curl.exe -L -o models\yolo11n.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt

# Alternative lightweight baseline (~6.2 MB):
curl.exe -L -o models\yolov8n.pt https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt

# Higher accuracy for NVIDIA GPUs (~18.4 MB):
curl.exe -L -o models\yolo11s.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s.pt
```

Official source: <https://github.com/ultralytics/assets/releases>

---

## 4. Verify Readiness & Start the Service

```powershell
# Check Python, OpenCV, Ultralytics, CUDA GPU, and local weights
python test_cli.py --check

# Start the local API on http://127.0.0.1:8001
python server.py
```

On Windows you can also double-click `start_windows.bat`. On Linux/macOS run `bash start_unix.sh`.

---

## 5. Connecting to TRAFFIQ AI

The main Express server (`server.ts`) automatically checks `http://127.0.0.1:8001` by default — **no API key or `CV_SERVICE_URL` environment variable is required**. Set `CV_SERVICE_URL` locally only if you run the Python service on a different host or port.

1. Start the local CV service (`python cv_service/server.py`).
2. Run the TRAFFIQ AI web app (`npm run dev`).
3. Open **AI Vehicle Detection → Local Video Analysis (Real CV)**.
4. Upload an `.mp4` traffic video (max 100 MB), adjust the virtual counting line, confidence threshold, and sample FPS, then click **Analyze Video Locally**.
5. Click **Send Counts to 3D Simulation** to inject the measured arrival rate (`veh/min`) and traffic density into the live 3D simulation engine.

---

## 6. Test Mode Using Sample Traffic Videos

Place any real `.mp4` traffic video files into the project's `public/videos/` folder (for example, `sample_traffic.mp4`).

- They will automatically appear under **Sample Traffic Videos (Test Mode)** on the AI Vehicle Detection page.
- Or test directly from the terminal without a browser:

```powershell
python cv_service/test_cli.py --video ../public/videos/sample_traffic.mp4 --line-y 0.62 --out sample_report.json
```

### Supported Detected Classes (COCO mapping)
| COCO ID | TRAFFIQ AI Class |
|---------|------------------|
| `2`     | `Car`            |
| `3`     | `Motorcycle`     |
| `5`     | `Bus`            |
| `7`     | `Truck`          |

### Limitations & Notes
- Approximate traffic density is estimated from bounding-box frame occupancy and concurrent vehicle count (not camera-calibrated lane length).
- ByteTrack tracking assigns persistent IDs across sampled frames. Increasing `sample_fps` (e.g., `5–6`) improves tracking stability on fast-moving traffic at the cost of extra compute time.
- Uploaded files are stored in a temporary OS directory only during inference and deleted immediately in a `finally` block.
