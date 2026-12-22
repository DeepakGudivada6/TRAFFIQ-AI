# TRAFFIQ AI

**Intelligent Mobility. Smarter Cities.**

TRAFFIQ AI is an intelligent traffic management and dynamic traffic signal optimization platform built for Indian smart cities (focused on Andhra Pradesh corridors). It serves as the Stage 1 foundation for **IGNITE 2026 Problem Statement 10: Dynamic Traffic Signal Optimization Using Simulated Traffic Conditions**.

> **Important Disclosure:** All statistics, camera reference frames, vehicle annotations, violation records, challan previews, and emergency corridors in this stage are **synthetic demonstration data**. The application does not connect to live CCTV feeds, government databases, e-challan issuance systems, real emergency dispatch services, or public traffic signals.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **3D Rendering:** Three.js (`OrbitControls`, `RoomEnvironment`, procedural Canvas textures, composite multi-part Indian vehicles, software-WebGL guard)
- **Data Visualization:** Recharts
- **Motion:** Framer Motion (respecting `prefers-reduced-motion`)
- **Icons:** Lucide React
- **Backend:** Express.js with REST endpoints serving synthetic in-memory demo data and Vite middleware in development
- **No Paid APIs:** Zero mandatory API keys or external paid services required

---

## Installation & Development

```bash
# 1. Install dependencies
npm install

# 2. Start the full-stack development server (Express + Vite on port 3000)
npm run dev

# 3. Type-check
npm run lint

# 4. Build the frontend bundle
npm run build

# 5. Start production mode
npm start
```

Open `http://localhost:3000` in a modern browser with WebGL support. If WebGL is unavailable or reduced motion is enabled, lightweight static fallbacks are used automatically.

---

## Project Architecture

```text
├── server.ts                          # Express backend API + Vite dev middleware
├── index.html                         # HTML entry & Google Fonts (Plus Jakarta Sans, DM Sans, JetBrains Mono)
├── src/
│   ├── App.tsx                        # Application shell, state orchestration, page routing, intro trigger
│   ├── index.css                      # Tailwind CSS v4 tokens, light-theme palette, reduced-motion styles
│   ├── types/
│   │   └── traffic.ts                 # Shared TypeScript interfaces and data models
│   ├── data/
│   │   ├── demoData.ts                # Synthetic Andhra Pradesh traffic datasets (client & server safe)
│   │   └── mediaAssets.ts             # Client-side generated photorealistic camera asset mapping
│   ├── services/
│   │   └── api.ts                     # REST client with graceful local fallback
│   ├── utils/
│   │   └── formatters.ts              # Formatting, WebGL/software-GL detection, reduced-motion helpers
│   ├── simulation/
│   │   └── intersectionEngine.ts      # Decoupled 4-way left-hand Indian traffic simulation engine
│   ├── three/
│   │   ├── textures.ts                # Procedural asphalt, yellow-black kerb, arrow, signage, and facade maps
│   │   ├── vehicles.ts                # Composite 3D Indian vehicles (cars, autos, bikes, buses, trucks, ambulance)
│   │   └── IntersectionScene.ts       # Reusable Three.js scene controller with damped camera presets
│   ├── components/
│   │   ├── intro/CinematicIntro.tsx   # Video-ready 9s opening sequence with static fallback & Skip Intro
│   │   ├── layout/ControlShell.tsx    # Responsive 12-section sidebar & top control bar
│   │   └── ui/                        # CameraViewport, AnimatedNumber, ToastNotice
│   └── pages/
│       ├── OverviewPage.tsx           # Dominant traffic-camera visual, KPI strip, signal status, charts, alerts
│       ├── MonitoringPage.tsx         # Camera wall, simulated cycling toggle, local video upload player
│       ├── Simulation3DPage.tsx       # Interactive 3D four-way Indian intersection + collapsible bottom dock
│       ├── DetectionPage.tsx          # Demo bounding-box workbench (no live CV claimed)
│       ├── ViolationsPage.tsx         # Synthetic violation queue with filters & status actions
│       ├── ChallanDemoPage.tsx        # Educational printable/exportable sample challan preview
│       ├── EmergencyPage.tsx          # Simulated green-corridor preemption workflow
│       ├── SmartRoutesPage.tsx        # Interactive regional corridor schematic & alternate routes
│       ├── AnalyticsPage.tsx          # Fixed vs. adaptive demo delay & vehicle composition charts
│       ├── ReportsPage.tsx            # Real CSV/JSON export endpoints + printable tables
│       ├── AdministrationPage.tsx     # In-memory camera node registry & demo operator roles
│       └── SettingsPage.tsx           # localStorage preferences, reduced motion, intro replay, data reset
```

---

## Current Implementation Status

1. **Video-Ready Cinematic Introduction (9s):** Automatically plays `/videos/city-traffic-intro.mp4` (`autoPlay`, `muted`, `loop`, `playsInline`, `object-cover`) when supplied under `public/videos/city-traffic-intro.mp4`, supports local MP4 previewing directly in the intro, and falls back cleanly to a static daylight aerial frame (no artificial pan/zoom and no hardcoded vehicle detection overlays) with subtle framing accents (4–6s), **TRAFFIQ AI** title reveal (6–8s), smooth fade into the dashboard (8–9s), **Skip Intro**, and reduced-motion support. Actual computer-vision vehicle tracking is not implemented in the introduction.
2. **Professional Light Theme Control Center:** Soft white canvas (`#F7F9FC`), crisp white panels (`#FFFFFF`), pale blue-grey secondary surfaces (`#EEF3F8`), teal (`#0D9488`), royal blue (`#2563EB`), and amber (`#F59E0B`) accents with dark charcoal typography and all 12 functional navigation sections.
3. **Overview Dashboard:** Dominated by photorealistic Indian smart-city intersection scenes, 6-camera switcher strip, toggleable simulated detection overlays, animated counters, realistic signal lamp phase stepper, colourful Recharts analytics, congestion overview bars, and recent incidents table.
4. **Live Traffic Monitoring:** Camera wall with city/status filtering, simulated cycling toggle, honest `SIMULATED` reference labeling, and real local video upload playback (`MP4`, `WebM`, `MOV`) ready for future computer vision integration.
5. **Interactive 3D Four-Way Indian Intersection Simulation:** Daylight default mood (plus Dusk toggle), left-hand traffic drive, composite multi-part Indian vehicles, yellow-black medians, zebra crossings, overhead green signage, animated signals, real queue physics, aerial/CCTV/ground/corner camera views, and a collapsible bottom control dock (`H` shortcut).
6. **Full REST API Foundation:** `/api/overview`, `/api/cameras`, `/api/violations`, `/api/emergencies`, `/api/routes`, `/api/analytics`, `/api/operators`, `/api/reports/export`, `/api/reset`.
7. **Operational Demonstration Modules:** Detection Annotations, Violations, Printable/JSON Challan Previews, Emergency Green Corridors, Smart Route Monitoring, Traffic Analytics, Reports, Administration, and `localStorage`-persisted Settings.

---

## Known Limitations & Next Stages

- **No Live Computer Vision Yet:** Bounding boxes and classification counts are synthetic demo annotations. Uploaded videos play locally without running an object-detection model. Next stage: integrate a real browser or backend inference pipeline (e.g., ONNX/YOLO/RT-DETR).
- **In-Memory Backend State:** Changes made in Administration, Violations, and Emergency Response reset when the server restarts or when **Reset Demo Data** is pressed.
- **Simplified 3D Road Geometry:** Stage 1 models a single signalized four-way junction with straight movements. Next stage: turning movements, pedestrian crossing animations, multi-intersection green-wave coordination, and reinforcement-learning / queue-optimization signal controllers.
- **Non-Production Scope:** Intentionally excludes real government databases, actual challan issuance, personal vehicle registration details, or live public-road signal control.
