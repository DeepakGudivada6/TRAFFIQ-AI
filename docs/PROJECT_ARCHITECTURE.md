# Project Architecture — TRAFFIQ AI

This document describes how the actual TRAFFIQ AI codebase is organized and how data moves between the browser, the shared simulation engine, the Express backend, and the optional local Python computer vision service.

---

## 1. High-Level System Diagram

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Browser (React 19 + TypeScript)                      │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  TrafficSimulationProvider (src/context/TrafficSimulationContext) │  │
│  │  • Single persistent TrafficNetworkEngine (INT-A & INT-B)         │  │
│  │  • Background RAF loop ONLY when 3D scene is unmounted            │  │
│  │  • Shared analytics sessions store & mean wait reduction metric   │  │
│  └───────────────┬───────────────────────────────────┬───────────────┘  │
│                  │                                   │                  │
│                  ▼                                   ▼                  │
│  ┌──────────────────────────────┐    ┌──────────────────────────────┐   │
│  │ AppShell & ControlShell      │    │ 13 Routed Pages              │   │
│  │ • URL hash & Back history    │    │ • Overview, Monitoring       │   │
│  │ • Breadcrumbs & sidebar      │    │ • 3D Simulation (Three.js)   │   │
│  │ • Global sim control bar     │    │ • Signal Comparison          │   │
│  └──────────────┬───────────────┘    │ • AI Detection, Violations   │   │
│                 │                    │ • Challan Demo, Emergency    │   │
│                 │                    │ • Routes, Analytics, Reports │   │
│                 │                    │ • Administration, Settings   │   │
│                 │                    └──────────────┬───────────────┘   │
└─────────────────┼───────────────────────────────────┼───────────────────┘
                  │ REST fetch (/api/*)               │ CSV / JSON / PDF
                  ▼                                   ▼ (in-browser)
┌─────────────────────────────────────────────────────────────────────────┐
│                   Express Server (server.ts, port 3000)                 │
│                                                                         │
│  • Vite dev middleware (development) or static dist/ (production)       │
│  • data/analytics_sessions.json  ◄── Stored simulation comparisons      │
│  • In-memory demo stores         ◄── Cameras, violations, challans,     │
│                                      emergencies, routes, operators     │
│  • /api/cv/* proxy (optional)    ──► http://127.0.0.1:8001 (cv_service) │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Actual Repository Structure

```text
├── README.md                              # Project overview & quick start
├── package.json                           # Scripts, dependencies, test runner
├── server.ts                              # Express REST API + Vite middleware
├── index.html                             # HTML entry point
├── vite.config.ts                         # Vite 8 + React + Tailwind v4 config
├── tsconfig.json                          # TypeScript configuration
├── data/
│   └── analytics_sessions.json            # Stored deterministic simulation runs
├── public/
│   └── videos/
│       └── README.md                      # Instructions for optional local MP4s
├── docs/                                  # Project documentation (this folder)
├── cv_service/                            # Optional local Python OpenCV + YOLO API
│   ├── server.py                          # FastAPI server (default port 8001)
│   ├── detector.py                        # YOLO + ByteTrack counting logic
│   ├── violations.py                      # Rule-based video violation checks
│   ├── test_cli.py                        # CLI readiness check & video test tool
│   ├── requirements.txt                   # Open-source CPU dependencies
│   ├── requirements-windows-cuda.txt      # Windows NVIDIA CUDA notes/reqs
│   ├── start_windows.bat                  # Windows launcher
│   ├── start_unix.sh                      # Linux/macOS launcher
│   └── README.md                          # CV service setup guide
└── src/
    ├── main.tsx                           # React entry point
    ├── App.tsx                            # Root wrapper, routing, settings, state
    ├── index.css                          # Tailwind CSS v4 tokens & light theme
    ├── assets/images/                     # Reference corridor & fallback photos
    ├── context/
    │   └── TrafficSimulationContext.tsx   # Shared engine & analytics store
    ├── components/
    │   ├── intro/CinematicIntro.tsx       # 9s intro with fallback & MP4 upload
    │   ├── layout/ControlShell.tsx        # Sidebar, header, breadcrumbs, global bar
    │   └── ui/                            # AnimatedNumber, CameraViewport, ToastNotice
    ├── data/
    │   ├── demoData.ts                    # Seeded demo datasets (cameras, alerts, routes)
    │   ├── demoVehicleRegistry.ts         # Fictional demo vehicle records & fines
    │   └── mediaAssets.ts                 # Static image asset imports
    ├── pages/
    │   ├── OverviewPage.tsx               # Live sim bar, camera hero, KPIs, charts
    │   ├── MonitoringPage.tsx             # Live INT-A/INT-B panel, camera wall, player
    │   ├── Simulation3DPage.tsx           # Interactive Three.js 3D corridor + dock
    │   ├── ComparisonPage.tsx             # Fixed vs Adaptive benchmark workbench
    │   ├── DetectionPage.tsx              # Local CV upload/analysis + demo boxes tab
    │   ├── ViolationsPage.tsx             # Review queue, demo registry, capability matrix
    │   ├── ChallanDemoPage.tsx            # Fictional draft/issued challan previews
    │   ├── EmergencyPage.tsx              # Live schematic + shared emergency preemption
    │   ├── SmartRoutesPage.tsx            # Regional corridor schematic & bypasses
    │   ├── AnalyticsPage.tsx              # Session runner, charts, stored comparisons
    │   ├── ReportsPage.tsx                # Preview tables & CSV/JSON/PDF downloads
    │   ├── AdministrationPage.tsx         # Camera registry & fictional operator roles
    │   └── SettingsPage.tsx               # localStorage preferences & Eco 3D toggle
    ├── services/
    │   ├── api.ts                         # Frontend REST client with local fallback
    │   └── cvApi.ts                       # Local CV status, validation & analysis client
    ├── simulation/
    │   ├── network.ts                     # Geometry for connected INT-A & INT-B corridor
    │   ├── rng.ts                         # Seeded deterministic PRNG
    │   ├── signalControllers.ts           # Fixed-Time & Adaptive rule-based controllers
    │   ├── trafficEngine.ts               # Core vehicle, queue, ped, lane & emergency engine
    │   ├── intersectionEngine.ts          # Legacy single-intersection engine (retained)
    │   ├── comparison.ts                  # Fair same-seed benchmark harness
    │   ├── analyticsEngine.ts             # Full session runner & time-series aggregator
    │   └── __tests__/                     # 4 automated simulation verification suites
    ├── three/
    │   ├── TrafficNetworkScene.ts         # Main 2-intersection Three.js controller
    │   ├── IntersectionScene.ts           # Legacy single-intersection 3D scene
    │   ├── vehicles.ts                    # Composite Indian vehicles (cached meshes/mats)
    │   └── textures.ts                    # Procedural canvas textures (asphalt, signs, etc.)
    ├── types/
    │   ├── traffic.ts                     # Shared app, camera, violation, emergency types
    │   ├── analytics.ts                   # Stored session & comparison metric types
    │   └── cv.ts                          # Local CV status & analysis result types
    └── utils/
        ├── formatters.ts                  # Formatting, WebGL/software-GL detection
        └── pdfReport.ts                   # Browser-side CSV & multi-table jsPDF builder
```

---

## 3. Shared State & Synchronization

1. **Single Persistent Simulation Engine:**
   - `TrafficSimulationProvider` creates **one** `TrafficNetworkEngine` instance via `useRef`.
   - When the **3D Traffic Simulation** page is **unmounted**, a lightweight `requestAnimationFrame` loop inside the context steps `engine.advanceFrame(dt)` so Monitoring, Overview, Emergency Response, and the global bar stay alive.
   - When the **3D Traffic Simulation** page is **mounted**, `Simulation3DPage` sets `sceneAttached(true)` and passes the existing engine directly into `TrafficNetworkSceneController(..., sim.engine, localQuality)`. This prevents double-stepping and preserves every vehicle, queue, signal timer, blockage, and emergency unit across page switches.

2. **Single Shared Analytics Store:**
   - `TrafficSimulationProvider` loads `/api/analytics/sessions` once and exposes `sessions`, `emergencySummary`, `selectedSessionId`, `analyticsLoading`, `analyticsError`, `runAndSaveSession`, `removeSession`, and `adaptiveMeanWaitReductionPct`.
   - `OverviewPage`, `AnalyticsPage`, and `ReportsPage` read from this same store so metrics never contradict each other.

3. **Routing & Navigation:**
   - `src/App.tsx` maintains URL hash routing (`#overview`, `#simulation`, `#emergency`, etc.), a Back navigation stack, and `popstate`/`hashchange` listeners.
   - Every valid route matches `NAV_ITEMS` in `ControlShell.tsx` 1:1.

---

## 4. 3D Rendering Performance Pipeline

- **Shared GPU Pools (`src/three/vehicles.ts`):** Paint materials and `BoxGeometry` / `SphereGeometry` buffers are cached so vehicle spawns/despawns reuse existing GPU memory instead of leaking VRAM.
- **Zero Per-Frame Set Allocations (`src/three/TrafficNetworkScene.ts`):** `syncEntities()` reuses pre-allocated `Set`s and arrays, shares emergency route materials across road segments, and disposes `scene.environment` and route meshes on unmount.
- **Software-WebGL Detection:** Automatically disables antialiasing, shadows, and damping and uses paced rendering when running on SwiftShader/llvmpipe/WARP.
- **Eco 3D Mode:** User-selectable toggle (`Settings` and `3D Simulation` dock) that disables shadows, caps pixel ratio to `1×`, and turns off camera damping for smooth FPS on older Windows laptops.
- **Shadow Map Sizing:** Key directional shadow map uses `1024×1024` `PCFSoftShadowMap` in Standard mode to reduce GPU memory and fill-rate pressure on integrated graphics.

---

## 5. Data Storage Boundaries

| Data | Where Stored | Persists Across Restart? |
|---|---|---|
| Stored simulation sessions (Fixed vs Adaptive) | `data/analytics_sessions.json` | Yes |
| Demo cameras, violations, challans, emergency log | Express memory (`server.ts`) | No (resets on restart or **Reset Demo Data**) |
| User preferences (speed, Eco 3D, overlays) | Browser `localStorage` (`traffiq_ai_settings_v1`) | Yes (per browser) |
| Live 3D vehicles, queues & signals | `TrafficSimulationContext` (React memory) | No (resets on page refresh) |
| Uploaded CV MP4 videos | Temporary OS dir in `cv_service/` (deleted after analysis) | No |
