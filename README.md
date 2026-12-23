# TRAFFIQ AI

**Intelligent Adaptive Traffic Signal Management & Smart Corridor Simulation Platform**

Built for **IGNITE 2026 — Problem Statement 10: Intelligent Adaptive Traffic Signal Management**.

TRAFFIQ AI is a full-stack web application that lets traffic planners, students, and hackathon judges simulate Indian urban intersections in 3D, run a transparent **rule-based adaptive traffic signal controller**, compare it fairly against a **Fixed-Time baseline**, test emergency priority and pedestrian protection, explore simulated violations and demo challans, analyze metrics, and export real CSV/JSON/PDF reports.

> **Important Transparency Notice:**
> - All camera scenes, traffic counts on the Overview page, violation records, vehicle registry entries, challan previews, and emergency corridors are **synthetic demonstration data**.
> - The adaptive signal controller (`AdaptiveSignalController`) is a **deterministic, explainable, rule-based weighted scoring algorithm** — it does **not** use machine learning or reinforcement learning.
> - Real MP4 vehicle detection/tracking is **optional** and requires running the separate local Python backend in `cv_service/` (OpenCV + Ultralytics YOLO). No paid APIs or cloud API keys are required anywhere.
> - This application does **not** connect to live CCTV cameras, government enforcement databases, e-challan portals, emergency dispatch systems, or public-road signal controllers.

---

## Documentation Index

- **[Installation Guide (Windows & VS Code)](docs/INSTALLATION.md)** — Beginner-friendly step-by-step setup (web app + optional Python CV backend)
- **[Features Guide](docs/FEATURES.md)** — Every module clearly marked as live simulation, stored session, demo data, or optional local integration
- **[Adaptive Signal Algorithm](docs/ALGORITHM.md)** — Exact formulas, weights, safety rules, pedestrian/emergency priority, and a worked numerical example
- **[Project Architecture](docs/PROJECT_ARCHITECTURE.md)** — Folder structure, shared React context, 3D rendering pipeline, and data flow
- **[API Documentation](docs/API_DOCUMENTATION.md)** — Express REST endpoints, parameters, validation, and responses
- **[Testing & Quality Verification](docs/TESTING.md)** — Automated simulation test suites, build/lint commands, API checks, and manual QA checklist

---

## Project Overview & Problem Solved

Conventional **fixed-time traffic signals** follow rigid timers regardless of how many vehicles are actually waiting. When one road has a long queue while the cross-street is nearly empty, fixed timing wastes green time, increases average waiting time, lengthens queues, and frustrates both drivers and pedestrians.

**TRAFFIQ AI** addresses this problem by providing:
1. A realistic, **deterministic 3D traffic simulation** modeling two connected four-way Indian left-hand-drive intersections (`INT-A` Benz Circle and `INT-B` MG Road Link).
2. An **explainable adaptive signal controller** that scores live queues, waiting times, arrival rates, carriageway density, waiting pedestrians, starvation timers, and downstream link spillback.
3. A **fair Fixed-Time vs Adaptive benchmark** that replays identical road geometry, random seeds, and pre-generated vehicle/pedestrian arrival schedules.
4. A **unified control center** covering monitoring, 3D simulation, emergency priority drills, violation review demos, analytics, and downloadable CSV/JSON/PDF reports.

---

## Key Features

| Feature | Status in Repository | Data Source |
|---|---|---|
| **3D Traffic Simulation** | Implemented (`Three.js`) with **Standard / Eco 3D** mode for Windows laptops | Live deterministic simulation engine (`TrafficNetworkEngine`) |
| **Adaptive Traffic Signal Optimization** | Implemented (rule-based demand-weighted scoring with safety interlocks) | Live approach queues, waits, arrival rates, density, pedestrians |
| **Fixed-Time vs Adaptive Comparison** | Implemented (identical seed, geometry, and pre-generated arrival schedules) | Computed headless simulations (`comparison.ts` / `analyticsEngine.ts`) |
| **Connected Intersections** | Implemented (`INT-A` Benz Circle & `INT-B` MG Road Link with spillback penalty) | Shared persistent `TrafficNetworkEngine` |
| **Emergency Vehicle Priority Simulation** | Implemented (Ambulance, Police, Fire & Rescue with yellow/all-red clearance & pedestrian protection) | Live simulation + fictional demo incident history |
| **Traffic Analytics & Reports** | Implemented (Recharts dashboards + real CSV, JSON, and client-side PDF exports via `jsPDF`) | Stored sessions in `data/analytics_sessions.json` + in-memory demo logs |
| **AI Vehicle Detection (Local CV)** | Optional local Python microservice (`cv_service/` — OpenCV + YOLO + ByteTrack) | Shows `"Computer Vision Service Not Connected"` until started locally; zero fake detections |
| **Traffic Violations & Challan Demo** | Implemented (manual review workflow, fictional vehicle registry, draft/issued demo challan previews) | Strictly synthetic `DEMO_DATA` |
| **Live Traffic Monitoring & Smart Routes** | Implemented (corridor live sync panel, 6 demo camera feeds, local video playback, regional schematic) | Live engine snapshot + synthetic demo feeds |

---

## Technology Stack

Actually used in this repository (from `package.json` and `cv_service/requirements.txt`):

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4
- **3D Rendering:** Three.js (`OrbitControls`, `RoomEnvironment`, procedural Canvas textures, cached vehicle geometries/materials, software-WebGL detection, Eco 3D mode)
- **Charts & UI:** Recharts, Lucide React, Framer Motion
- **Reports & Exports:** `jsPDF` + `jspdf-autotable` (PDF reports in browser), CSV & JSON downloads
- **Backend Server:** Node.js + Express 4 (`tsx server.ts` serves REST APIs and Vite middleware in development)
- **Persistence:** `data/analytics_sessions.json` for stored simulation sessions; in-memory arrays for demo cameras, violations, challans, and emergency history; browser `localStorage` for UI preferences
- **Testing:** `tsx` executing all **5** deterministic simulation test suites in `src/simulation/__tests__/` (`npm test`)
- **Optional Local CV Backend (`cv_service/`):** Python 3.10–3.12, FastAPI, Uvicorn, OpenCV, NumPy, Ultralytics YOLO11n, `lapx`/`lap` (ByteTrack), RapidOCR + Tesseract OCR, optional PyTorch CUDA for NVIDIA GPUs (`cv_service/.env` auto-loaded)
- **Optional Authentication & AI Briefing:** Standalone Google Identity Services OAuth 2.0 (`/api/auth/*`) + signed HttpOnly cookie with optional Demo Operator session in Demo Mode; optional Gemini AI Traffic Briefing (`/api/ai/*`, configurable `GEMINI_MODEL`, default `gemini-2.5-flash`). Neither requires any key to run the core platform.

---

## Architecture Overview

```text
Browser (React 19 + Vite + Tailwind CSS v4)
 ├── TrafficSimulationProvider (single shared state)
 │    ├── Persistent TrafficNetworkEngine (INT-A & INT-B, vehicles, pedestrians, signals)
 │    └── Shared Analytics Sessions Store (Overview, Analytics, Reports)
 ├── 13 Routed Modules inside ControlShell (URL hash sync, breadcrumbs, Back button)
 │    ├── Three.js TrafficNetworkSceneController (attaches to shared engine)
 │    └── Client-side CSV / JSON / PDF Export (jsPDF)
 └── REST calls (/api/*)
          │
          ▼
Express Backend (server.ts, port 3000)
 ├── Serves built frontend (production) or Vite dev middleware (development)
 ├── Persists analytics sessions in data/analytics_sessions.json
 ├── Holds demo cameras, violations, challans, emergencies, routes in memory
 └── Optional proxy (/api/cv/*) ──► Local Python CV Service (http://127.0.0.1:8001)
```

For the full folder tree and data-flow diagram, see [docs/PROJECT_ARCHITECTURE.md](docs/PROJECT_ARCHITECTURE.md).

---

## Screenshots

> Replace the placeholders below with genuine screenshots captured from your running local application before publishing publicly.

- **Cinematic Introduction:** `<!-- TODO: Add screenshot docs/screenshots/intro.png -->`
- **Overview Dashboard:** `<!-- TODO: Add screenshot docs/screenshots/overview.png -->`
- **3D Traffic Simulation (Daylight / Dusk / Eco Mode):** `<!-- TODO: Add screenshot docs/screenshots/simulation-3d.png -->`
- **Fixed-Time vs Adaptive Comparison:** `<!-- TODO: Add screenshot docs/screenshots/comparison.png -->`
- **Emergency Response Console:** `<!-- TODO: Add screenshot docs/screenshots/emergency.png -->`
- **Traffic Analytics & PDF/CSV Reports:** `<!-- TODO: Add screenshot docs/screenshots/analytics.png -->`
- **AI Vehicle Detection (Local CV Setup / Active Output):** `<!-- TODO: Add screenshot docs/screenshots/cv-detection.png -->`

---

## Installation Requirements

- **Operating System:** Windows 10/11 (also works on macOS/Linux)
- **Node.js:** Version 20 or 22 LTS recommended (`node -v`)
- **npm:** Bundled with Node.js (`npm -v`)
- **Editor (recommended):** [Visual Studio Code](https://code.visualstudio.com/)
- **Browser:** Modern Chrome, Edge, or Firefox with WebGL enabled
- **Optional (only for real local MP4 vehicle detection):** Python 3.10 or 3.11 (64-bit). An NVIDIA GPU with CUDA speeds up inference, with automatic CPU fallback.

---

## Quick Start (Windows + VS Code)

Open the project folder in **VS Code**, open the integrated terminal (`Ctrl + ~`), and run:

```powershell
# 1. Install Node.js dependencies
npm install

# 2. Start the full-stack development server (Express + Vite on port 3000)
npm run dev
```

Then open **http://localhost:3000** in your browser.

### Other Useful Commands

```powershell
# Run TypeScript type check
npm run lint

# Run all 5 deterministic simulation test suites
npm test

# Build the production frontend bundle
npm run build

# Start the server in production mode (serves dist/)
npm start
```

For full beginner steps (including installing Node.js, fixing PowerShell permissions, and setting up the optional Python CV backend), see [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Optional Environment Variables

Copy `.env.example` to `.env` for local configuration:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port for the Express web server |
| `NODE_ENV` | `development` | Set to `production` to serve the built `dist/` bundle |
| `APP_MODE` | `live` | Set to `demo` to load sample cameras, violations, challans, alerts, emergencies, routes, operators & seeded analytics |
| `ENABLE_DEMO_DATA` | `false` | Set to `true` to enable synthetic demo data (OR-ed with `APP_MODE=demo`) |
| `DISABLE_HMR` | `false` | Set to `true` in Google AI Studio; keep `false` locally in VS Code |
| `CV_SERVICE_URL` | *(unset)* | URL of the optional Python FastAPI OpenCV/YOLO/OCR backend (local example: `http://127.0.0.1:8001`) |
| `CV_API_KEY` | *(unset)* | Shared secret header (`X-CV-API-Key`) for securing a deployed `cv_service/` |
| `GEMINI_API_KEY` | *(unset)* | Optional Gemini API key for the AI Traffic Briefing widget (`/api/ai/*`) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Optional override for the Gemini model used by `/api/ai/*` |
| `GOOGLE_CLIENT_ID` | *(unset)* | Optional Google Identity Services OAuth 2.0 Web Client ID for real **Sign in with Google** (`/api/auth/*`) |
| `SESSION_SECRET` | *(auto-generated)* | Secret key for signing HttpOnly auth session cookies (use a long random string in production) |

> **Demo Operator Sign-In:** When `APP_MODE=demo` and `GOOGLE_CLIENT_ID` is not set, you can click **Sign In → Continue (Demo)** in the header to test signed-in operator workflows immediately without creating any cloud project.

Never commit real secrets, API keys, or `.env` files containing private values to GitHub.

---

## How to Use Each Major Feature

1. **Cinematic Introduction:** Wait for the opening sequence or click **Skip Intro**. You can also preview a local `.mp4` right inside the intro screen or place one at `public/videos/city-traffic-intro.mp4`.
2. **Overview Dashboard:** View the synchronized live simulation status bar, switch between the 6 demo camera reference scenes, step demo signal phases, inspect Recharts trends, and check the stored adaptive wait-time delta.
3. **Live Traffic Monitoring:** Compare live `INT-A` and `INT-B` phases, queues, density, and pedestrians; click **Live Engine: Running / Paused** to pause or resume; filter the demo camera wall; or load a local video file for in-browser playback.
4. **3D Traffic Simulation:** Orbit/pan/zoom the two-intersection corridor. Use the bottom control dock (press `H` to hide/show) for:
   - **Controls:** Pause/Resume, Reset, Seed, Volume presets (`low`/`medium`/`high`/`custom`), Camera presets, Daylight/Dusk, **Standard / Eco 3D** quality mode, speed, density, arrival rates, and Min/Max green sliders.
   - **Scenarios:** Apply 6 traffic presets, block/reopen lanes, trigger pedestrian crossing requests, or dispatch simulated Ambulance/Police/Fire vehicles.
   - **Signal Logic:** Inspect live weighted demand scores and run an instant 180s same-seed Fixed vs Adaptive comparison.
   - **Event Log & Live State:** Filter events and view active vehicle speeds, turns, destinations, and wait times.
5. **Signal Comparison:** Run fair side-by-side Fixed-Time vs Adaptive experiments on identical seeds and arrival schedules.
6. **AI Vehicle Detection:** Check local CV backend status. When connected locally (`cv_service/`), upload an `.mp4` (max 100 MB), configure counting line & confidence, analyze frames, and optionally send measured arrival rates to the 3D simulation. When disconnected, use the clearly labelled **Demo Bounding Boxes** tab to inspect simulated overlays.
7. **Traffic Violations & Challan Demonstration:** Filter synthetic violation records, perform manual review actions (`Pending Review`, `Needs Evidence`, `Verified Demo`, `Dismissed`), create fictional draft challans strictly from verified demo violations, and export CSV/JSON previews.
8. **Emergency Response:** Dispatch simulated Ambulance, Police, or Fire and Rescue units along defined routes, watch route highlighting and safe preemption across both the schematic and 3D simulation, pause priority, or end an event.
9. **Smart Route Monitoring:** Click any Andhra Pradesh schematic corridor to view synthetic travel-time estimates and alternate bypass routes.
10. **Traffic Analytics & Reports:** Run and store new simulation comparison sessions (saved in `data/analytics_sessions.json`), inspect charts, and export CSV, JSON, or multi-section PDF reports.
11. **Administration & Settings:** Add/toggle simulated camera nodes, review fictional operator roles, adjust default speed, toggle **Eco 3D** mode for older Windows laptops, replay the intro, or reset demo data.

---

## Troubleshooting

- **`npm` or `node` is not recognized (Windows):** Install Node.js LTS from [nodejs.org](https://nodejs.org/), close and reopen VS Code, and check `node -v`.
- **Port `3000` already in use:** Stop the other terminal process (`Ctrl + C`) or run on another port in PowerShell: `$env:PORT = "3001"; npm run dev`.
- **3D Simulation feels slow on a Windows laptop:** Switch to **Eco 3D** inside the bottom control dock or under **Settings → 3D rendering quality** (disables shadows and caps pixel ratio at `1×`).
- **3D canvas shows "WebGL preview unavailable":** Enable hardware acceleration in Chrome/Edge settings or update your graphics driver. The rest of the dashboard and simulation tests continue working normally.
- **`Computer Vision Service Not Connected`:** This is expected if you have not started the optional local Python backend (`cv_service/`). Follow the Python setup in [docs/INSTALLATION.md](docs/INSTALLATION.md).
- **PowerShell script execution blocked when activating `.venv`:** Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` once in PowerShell, or use Command Prompt (`cmd`) with `.venv\Scripts\activate.bat`.
- **Default intro video is a static image:** `public/videos/city-traffic-intro.mp4` is intentionally not bundled in the repository. Add your own `.mp4` there or use the upload preview inside the intro screen.

---

## Current Limitations

- **Optional local CV only:** Real MP4 object detection/tracking requires running Python (`cv_service/`) locally and downloading official YOLO weights separately; it does not run in a Node-only environment.
- **Approximate CV density:** When the local CV service runs, density is estimated from bounding-box frame occupancy rather than camera-calibrated lane geometry.
- **In-memory demo records:** Changes made to cameras, violations, challans, and emergency history reset when the server restarts (stored analytics comparison sessions persist in `data/analytics_sessions.json`).
- **Two-intersection corridor scope:** The 3D traffic engine simulates two connected four-way intersections (`INT-A` and `INT-B`) rather than a full city road graph.
- **Synthetic demonstration data:** No real CCTV feeds, vehicle plates, owner identities, or government enforcement systems are connected.

---

## Future Improvements

- Persistent SQL/NoSQL database storage for cameras, violations, challans, and emergency logs.
- Optional real-time RTSP/camera stream support through the local CV backend with camera calibration for accurate lane density.
- Multi-corridor road networks beyond two intersections with coordinated green-wave offsets.
- User authentication and role-based access control for real control-room deployments.
- Automated headless browser end-to-end tests (e.g., Playwright) alongside the existing deterministic simulation test suites.

---

## Team Contributions (IGNITE 2026)

> Fill in your actual team member names, roles, and contributions below before publishing.

| Team Member | Role | Contributions |
|---|---|---|
| `[Team Member 1 Name]` | `[Role, e.g., Lead Developer]` | `[Contributions]` |
| `[Team Member 2 Name]` | `[Role, e.g., Simulation & Algorithm]` | `[Contributions]` |
| `[Team Member 3 Name]` | `[Role, e.g., Frontend / UI]` | `[Contributions]` |
| `[Team Member 4 Name]` | `[Role, e.g., CV & Testing]` | `[Contributions]` |

---

## License

No `LICENSE` file is currently present in this repository. Before redistributing or publishing publicly as open source, add an explicit `LICENSE` file (for example, MIT or Apache-2.0) and update this section to match.
