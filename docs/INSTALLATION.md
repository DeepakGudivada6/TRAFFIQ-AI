# Installation Guide — TRAFFIQ AI (Windows & VS Code)

This beginner-friendly guide walks you through running TRAFFIQ AI on a Windows 10 or Windows 11 computer using **Visual Studio Code (VS Code)**.

> **No API Keys Required:** You do **not** need a Gemini API key, Google Cloud key, or any paid account to run TRAFFIQ AI.

---

## Part 1: Prerequisites

1. **Install Node.js (LTS)**
   - Download the **LTS** installer (Node 20 or 22) from <https://nodejs.org/>.
   - Run the installer using the default options (keep "Add to PATH" checked).
2. **Install Visual Studio Code**
   - Download from <https://code.visualstudio.com/> and install.
3. **Verify Node.js & npm**
   - Open VS Code, click **Terminal → New Terminal** (`Ctrl + ~`), and run:
     ```powershell
     node -v
     npm -v
     ```
   - Both commands should print version numbers (for example, `v22.x.x` and `10.x.x`).

---

## Part 2: Run the Web Application

1. **Open the project folder in VS Code** (`File → Open Folder...` → select `TRAFFIQ-AI`).
2. **Install dependencies:**
   ```powershell
   npm install
   ```
3. **Start the local development server:**
   ```powershell
   npm run dev
   ```
   This starts both the Express backend API and the Vite frontend on port `3000`.
4. **Open the app in your browser:**
   Go to **http://localhost:3000**.

### Optional: Verify Code & Simulation Tests

```powershell
# TypeScript type-check (should finish with 0 errors)
npm run lint

# Run all 4 deterministic simulation test suites
npm test

# Build production frontend bundle into dist/
npm run build

# Run the production server
npm start
```

---

## Part 3: Optional Environment Variables

You do **not** need to create a `.env` file to run TRAFFIQ AI. If you ever want to override defaults in PowerShell:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Change the web server port |
| `NODE_ENV` | `development` | Set to `production` when serving `dist/` |
| `CV_SERVICE_URL` | `http://127.0.0.1:8001` | Custom URL for the optional local Python CV service |

Example:
```powershell
$env:PORT = "3001"
npm run dev
```

**Security tip:** Never commit `.env` files containing passwords, tokens, or API keys to GitHub.

---

## Part 4: Optional Local Computer Vision Backend (`cv_service/`)

The main TRAFFIQ AI web app works completely **without** this step. Install it only if you want **real local MP4 vehicle detection and tracking** using OpenCV + Ultralytics YOLO.

### Step 4.1: Check Python
Install **Python 3.10 or 3.11 (64-bit)** from <https://www.python.org/downloads/> (check **"Add python.exe to PATH"**).

### Step 4.2: Create Virtual Environment & Install Packages

Open PowerShell in the project root:

```powershell
cd cv_service
py -3.11 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
```

- **If you have an NVIDIA GPU (faster):**
  ```powershell
  pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
  pip install -r requirements.txt
  ```
- **If you do NOT have an NVIDIA GPU (CPU fallback):**
  ```powershell
  pip install -r requirements.txt
  ```

> **PowerShell tip:** If `.venv\Scripts\Activate.ps1` says scripts are disabled, run this once:
> ```powershell
> Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
> ```
> Or switch to Command Prompt (`cmd`) and run `.venv\Scripts\activate.bat`.

### Step 4.3: Download Official YOLO Weights

Model weights are not included in GitHub. Download one official file into `cv_service\models\`:

```powershell
mkdir -Force models
curl.exe -L -o models\yolo11n.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt
```

### Step 4.4: Verify & Start the Local CV Service

```powershell
python test_cli.py --check
python server.py
```

Or simply double-click `cv_service\start_windows.bat`!

Keep that terminal open while using **AI Vehicle Detection** in the web app (`http://localhost:3000`). The main server checks `http://127.0.0.1:8001` automatically.

---

## Part 5: Optional Sample & Intro Videos

- **Cinematic intro video:** Place any `.mp4` at `public\videos\city-traffic-intro.mp4` (or upload it directly on the intro screen).
- **Sample traffic videos for CV testing:** Place `.mp4` clips inside `public\videos\` so they appear automatically under **Sample Traffic Videos (Test Mode)** on the AI Vehicle Detection page.

---

## Part 6: Common Windows Troubleshooting

| Issue | Fix |
|---|---|
| `node` or `npm` not found | Reinstall Node.js LTS, restart VS Code |
| Port `3000` already in use | Press `Ctrl + C` in the old terminal, or set `$env:PORT = "3001"` |
| Laggy 3D view on laptop | Click **Standard 3D → Eco 3D** in the 3D dock (or in **Settings**) |
| `Computer Vision Service Not Connected` | Normal unless `cv_service\server.py` is running locally |
| `WebGL preview unavailable` | Turn on hardware acceleration in browser settings or update GPU driver |
| `curl.exe` fails behind proxy | Download `yolo11n.pt` in a browser from Ultralytics GitHub Releases and place it in `cv_service\models\` |
