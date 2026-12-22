# Features Guide — TRAFFIQ AI

Every module in TRAFFIQ AI is listed below with its **actual implementation status** and **data source** so nothing simulated is ever presented as live real-world infrastructure.

---

## Data Source Legend

- **LIVE SIMULATION:** Computed in real time by the shared `TrafficNetworkEngine` in the browser.
- **STORED SIMULATION:** Computed by running identical Fixed-Time vs Adaptive simulations and saved to `data/analytics_sessions.json`.
- **DEMO DATA:** Strictly fictional synthetic records used to demonstrate workflows (camera cards, violation queue, vehicle registry, challans, regional schematic, operator roles).
- **OPTIONAL LOCAL CV:** Connects to the local Python FastAPI backend (`cv_service/`) on `http://127.0.0.1:8001`. Requires manual local installation.

---

## 1. Cinematic Introduction (`CinematicIntro.tsx`)
- **Status:** Implemented (`DEMO DATA` / optional local MP4).
- Plays `/videos/city-traffic-intro.mp4` automatically if present; otherwise displays a clean daylight aerial fallback image (`intro_daylight_drone_fallback_*.jpg`).
- Includes local MP4 upload preview right inside the intro screen, **Skip Intro**, and reduced-motion support.

## 2. Overview Dashboard (`OverviewPage.tsx`)
- **Status:** Implemented (`LIVE SIMULATION` + `STORED SIMULATION` + `DEMO DATA`).
- Displays a live engine snapshot bar (`t`, active/queued vehicles, average wait, throughput, `INT-A` / `INT-B` phases, emergency jump link).
- Features a 6-camera reference switcher, toggleable synthetic bounding boxes, manual phase-step lamp card, Recharts trend & vehicle class charts, congestion bars, and recent advisories.
- Displays the **mean wait-time delta** computed directly from stored Fixed-Time vs Adaptive simulation sessions (no hardcoded percentage).

## 3. Live Traffic Monitoring (`MonitoringPage.tsx`)
- **Status:** Implemented (`LIVE SIMULATION` + `DEMO DATA`).
- Shows a live synchronized panel for **INT-A (Benz Circle)** and **INT-B (MG Road Link)** with phases, queues, density, pedestrian signals/counts, and emergency priority badges.
- **Live Engine: Running / Paused** button directly toggles the shared simulation engine.
- Camera wall supports city/status filters, status toggles, and a local in-browser video player (`MP4`, `WebM`, `MOV`) that keeps files strictly on your device.

## 4. 3D Traffic Simulation (`Simulation3DPage.tsx`)
- **Status:** Implemented (`LIVE SIMULATION`, Three.js).
- Models two connected four-way Indian left-hand-drive intersections with composite multi-part cars, motorcycles, auto-rickshaws, buses, trucks, and emergency vehicles (Ambulance, Police, Fire & Rescue), plus animated pedestrians, zebra crossings, lane blockages, turning indicators, brake lights, and emergency route ribbons.
- Uses **one persistent engine** shared with Overview, Monitoring, and Emergency Response — switching pages does not reset the simulation.
- Bottom collapsible dock (`H` shortcut):
  - **Controls:** Pause/Resume, Reset, Seed, Volume presets, 6 camera presets, Daylight/Dusk, **Standard / Eco 3D** quality toggle, Speed (`0.5×–4×`), Density, Veh/m, Ped/m, Min Green, Max Green.
  - **Scenarios:** 6 presets (`Normal`, `Morning Rush`, `Evening Rush`, `Heavy Congestion`, `Lane Blockage`, `Pedestrian Heavy`), lane block/reopen toggles, pedestrian crossing request buttons, emergency vehicle dispatch.
  - **Signal Logic:** Live approach metrics, weighted demand score table, human-readable controller reasoning, and 180s same-seed comparison runner.
  - **Event Log & Live State:** Filterable event timeline and live active vehicle table.

## 5. Signal Comparison (`ComparisonPage.tsx`)
- **Status:** Implemented (`STORED SIMULATION` / deterministic runner).
- Runs **Fixed-Time Baseline** and **Adaptive Demand-Weighted** controllers under identical road geometry, random seeds, durations, and pre-generated vehicle/pedestrian arrival schedules.
- Compares average waiting time, average/max queue length, throughput, total completed vehicles, pedestrian wait time, and completed crossings.

## 6. AI Vehicle Detection (`DetectionPage.tsx`)
- **Status:** **Optional Local CV** (`cv_service/`) + clearly separated **Demo Boxes** tab.
- **Local Video Analysis (Real CV):** Checks `http://127.0.0.1:8001` via `/api/cv/status`. When offline, clearly displays **`Computer Vision Service Not Connected`** and provides setup commands — it **never** generates fake detections. When running locally with YOLO weights installed, analyzes uploaded `.mp4` videos (max 100 MB), tracks vehicles with ByteTrack, counts line crossings (`Car`, `Motorcycle`, `Bus`, `Truck`), renders annotated frames, exports JSON/CSV, and can send measured arrival rates to the 3D simulation.
- **Demo Annotations Tab:** Shows synthetic reference bounding boxes for visual explanation, explicitly marked as simulated.

## 7. Traffic Violations (`ViolationsPage.tsx`)
- **Status:** Implemented (`DEMO DATA`).
- Provides a synthetic violation queue with category/status filters, evidence reference metadata, and a manual review workflow (`Pending Review`, `Needs Evidence`, `Verified Demo`, `Dismissed`).
- Includes a fictional demo vehicle registry and capability matrix.
- Optional real video violation-rule endpoint (`/api/cv/analyze-violations`) proxies to `cv_service/` when running locally.

## 8. Challan Demonstration (`ChallanDemoPage.tsx`)
- **Status:** Implemented (`DEMO DATA`).
- Generates strictly fictional `DEMO_DRAFT` / `DEMO_ISSUED` / `DEMO_CANCELLED` previews only from manually verified demo violations.
- Supports printable view, JSON export, and formula-safe CSV export. Not connected to any government portal.

## 9. Emergency Response (`EmergencyPage.tsx`)
- **Status:** Implemented (`LIVE SIMULATION` + `DEMO DATA` incident log).
- Uses the **shared persistent engine** (same vehicles, signals, and safety interlocks as the 3D view).
- Supports dispatching **Ambulance**, **Police**, or **Fire and Rescue** along selectable corridor routes, highlighting active routes in both the SVG schematic and 3D scene, pausing priority, triggering pedestrian tests, and ending active events.
- Adaptive mode grants priority **only** via mandatory yellow and all-red clearance after checking that no pedestrians remain crossing and the intersection box is clear. Fixed-Time mode intentionally ignores priority for fair contrast.

## 10. Smart Route Monitoring (`SmartRoutesPage.tsx`)
- **Status:** Implemented (`DEMO DATA`).
- Displays a schematic regional corridor map for Andhra Pradesh with synthetic travel-time estimates, congestion statuses, and suggested alternate corridors.

## 11. Traffic Analytics (`AnalyticsPage.tsx`)
- **Status:** Implemented (`STORED SIMULATION`).
- Reads from the shared analytics store. Lets users run and save new deterministic comparison sessions (stored in `data/analytics_sessions.json`), delete custom sessions, filter by intersection/strategy, and inspect Recharts visualizations covering wait time, queues, throughput, congestion, pedestrian waits, and vehicle class breakdown (including Emergency).

## 12. Reports (`ReportsPage.tsx`)
- **Status:** Implemented (`STORED SIMULATION` + `DEMO DATA` violations).
- Previews Fixed vs Adaptive comparison tables, time-series intervals, intersection summaries, and synthetic violation logs.
- Downloads real **PDF** reports (generated client-side via `jsPDF` + `jspdf-autotable`), **CSV** spreadsheets, and **JSON** payloads directly in the browser, plus print view.
- Displays clear error and loading/empty notices if stored sessions are unavailable while keeping synthetic violation exports working.

## 13. Administration & Settings (`AdministrationPage.tsx`, `SettingsPage.tsx`)
- **Status:** Implemented (`DEMO DATA` / browser `localStorage`).
- **Administration:** Add simulated camera nodes and toggle status/timing labels in server memory; inspect fictional control-room roles (no login/credentials).
- **Settings:** Save default overview overlays, auto-cycle preference, disclosure bar visibility, reduced motion override, default simulation speed, and **3D Rendering Quality (Standard / Eco)**. Includes **Replay Introduction** and **Reset Demo Data**.

---

## Global Navigation & Controls (`ControlShell.tsx`)
- Responsive collapsible sidebar with active-route highlight across all 13 pages.
- Top bar with **Back** button, clickable breadcrumbs (`Control Center / Section / Page`), and URL hash sync.
- Persistent simulation control strip showing running/paused state, simulation time, active/queued vehicles, controller mode, active emergency alert button, `INT-A`/`INT-B` selector, **Pause/Resume**, **Reset**, and speed multiplier (`0.5×–4×`).
