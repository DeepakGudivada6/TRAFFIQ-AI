# Testing & Quality Verification — TRAFFIQ AI

This document lists the automated test suites included in the repository, how to run them, verified results from the latest QA run, and a manual browser checklist for visual/interactive confirmation.

---

## 1. Automated Verification Commands

Run these from the project root in PowerShell or terminal:

```powershell
# 1. TypeScript type-check (zero errors expected)
npm run lint

# 2. All 4 deterministic simulation test suites
npm test

# 3. Production frontend build (Vite)
npm run build
```

---

## 2. Included Automated Test Suites (`src/simulation/__tests__/`)

All suites run via `tsx` as part of `npm test`:

### `trafficEngine.test.ts` (9 checks)
1. Deterministic replay: identical seed yields identical state.
2. Different seeds diverge deterministically.
3. Vehicles contain required fields and cover Cars, Motorcycles, Buses, Trucks.
4. Vehicles stop behind red signals and never cross red stop lines.
5. Queue formation behind stopped vehicle without overlapping.
6. Vehicles cross on green, execute turning moves, and travel between connected intersections.
7. Pedestrian crossing phase enforces minimum duration and safety interlock.
8. High-density stress test maintains zero overlaps and zero conflicts.
9. Pause, Resume, and Reset preserve invariants cleanly.

### `signalControllers.test.ts` (10 checks)
1. Sanitizer clamps unsafe minimums (ped walk, ped clear, amber, all-red, min/max green).
2. Adaptive controller enforces minimum green duration against extreme opposing demand.
3. Adaptive controller enforces maximum green cap even when active axis stays congested.
4. Mandatory yellow and all-red clearance transitions prevent conflicting greens.
5. Pedestrian safety hold prevents vehicle green while pedestrians remain in crosswalk.
6. Anti-starvation prioritizes low-volume approach exceeding threshold.
7. Weighted demand score reacts to queue length, waiting time, arrival rate, and link spillback.
8. Hysteresis prevents rapid switching between nearly balanced axes.
9. Fixed-Time baseline ignores demand and uses deterministic fixed schedule.
10. Both controllers share identical scenarios safely and emit readable explanations.

### `scenarios.test.ts` (5 checks)
1. Volume presets & live arrival rate updates.
2. Lane blockage stop, safe merge, and reopen.
3. Pedestrian crossing request & safe `WALK` service.
4. Emergency priority (Adaptive safe preemption vs Fixed-Time baseline).
5. All 6 scenario presets (`normal`, `morning_rush`, `evening_rush`, `heavy_congestion`, `lane_blockage`, `pedestrian_heavy`).

### `comparison.test.ts` (5 checks)
1. Lower-is-better formula `((Fixed - Adaptive) / Fixed) × 100` handles zero safely.
2. Higher-is-better formula `((Adaptive - Fixed) / Fixed) × 100` handles zero safely.
3. Pre-generated arrival schedule is strictly deterministic for identical inputs.
4. Rerunning identical comparison experiment yields bit-identical metrics.
5. All four scenario presets run cleanly, safely, and report honest measured metrics.

---

## 3. Latest Verified Automated Results

- **`npm run lint` (`tsc --noEmit`):** Passed (0 errors)
- **`npm run build` (`vite build`):** Passed
- **`npm test`:** All 4 suites passed (29/29 checks)
- **Live Backend API Check (port 3000):**
  - All 16 GET endpoints returned HTTP 200 (`/api/health`, `/api/overview`, `/api/cameras`, `/api/demo-registry`, `/api/violations`, `/api/challans`, `/api/emergencies`, `/api/routes`, `/api/analytics`, `/api/analytics/sessions`, `/api/analytics/export-csv`, `/api/operators`, `/api/reports/export` CSV & JSON, `/api/cv/status`, `/api/cv/sample-videos`).
  - Invalid non-MP4 upload to `POST /api/cv/analyze` rejected with HTTP 400.
  - Overview `adaptiveDelayReductionPct` (`11.6%`) verified equal to the mean `avg_vehicle_wait` percentage delta across the 4 stored sessions in `data/analytics_sessions.json`.
  - Both server CSV and client CSV (`buildSessionCsvContent`) matched stored session values with no stray formula quotes on numbers or percentages.

---

## 4. Manual Browser QA Checklist

Because automated Node checks do not click inside a real browser window, run this quick manual check on Windows after starting `npm run dev`:

- [ ] Cinematic intro loads cleanly (shows fallback image or uploaded MP4) and **Skip Intro** opens the Overview dashboard.
- [ ] Sidebar highlights active page; **Back** button and breadcrumbs work across all 13 routes.
- [ ] 3D Traffic Simulation renders smoothly; test **Standard 3D** and **Eco 3D** modes, **Daylight / Dusk**, camera presets, and pressing `H` to toggle the bottom dock.
- [ ] Switching from **3D Simulation → Monitoring → Emergency Response → 3D Simulation** keeps vehicles, timers, and dispatched emergency units synchronized without resetting.
- [ ] Click **Pause / Resume** in the global top bar and in Monitoring; verify simulation clock stops and resumes cleanly.
- [ ] **Traffic Analytics** runs a new session and saves it; **Reports** previews the same session and downloads CSV, JSON, and PDF files.
- [ ] **AI Vehicle Detection** shows `"Computer Vision Service Not Connected"` when `cv_service/` is offline and never generates fake detection results.
- [ ] Resize the browser window (desktop, tablet, narrow width) to confirm sidebar, charts, and bottom controls remain usable with no console errors.

---

## 5. Optional Local CV Backend Check

If you install `cv_service/` locally on Windows:

```powershell
cd cv_service
.venv\Scripts\python.exe test_cli.py --check
.venv\Scripts\python.exe test_cli.py --video ..\public\videos\sample_traffic.mp4 --line-y 0.62
```
