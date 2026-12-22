# API Documentation — TRAFFIQ AI

The Express server (`server.ts`, default port `3000`) exposes REST endpoints consumed by the React frontend.

> **Important:**
> - **No API keys or authentication tokens** are used because this is a local demonstration platform with synthetic records.
> - Demo collections (`cameras`, `violations`, `challans`, `emergencies`, `routes`, `operators`) are stored **in memory** and reset on server restart or `POST /api/reset`.
> - Stored comparison sessions (`analyticsSessions`) persist to **`data/analytics_sessions.json`**.
> - `/api/cv/*` endpoints optionally proxy to the local Python service at `CV_SERVICE_URL` (default `http://127.0.0.1:8001`).

---

## 1. Core & Overview

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Health check (`{ ok: true, mode: "SIMULATED_DEMO", timestamp }`) |
| `GET` | `/api/overview` | Aggregated KPI summary, hourly flow, alerts, cameras, and `adaptiveDelayReductionPct` computed from stored analytics sessions |
| `POST` | `/api/reset` | Resets in-memory demo collections (cameras, violations, challans, emergencies, routes, alerts) to defaults |
| `GET` | `/api/operators` | Fictional demo control-room operator roles |
| `GET` | `/api/routes` | Synthetic Andhra Pradesh corridor travel-time data |

---

## 2. Cameras (Simulated Registry)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/cameras` | Lists all simulated camera nodes |
| `POST` | `/api/cameras` | Adds a new demo camera node (`name`, `city`, `intersection`, `corridor`) |
| `PATCH` | `/api/cameras/:id` | Updates demo camera fields (`status`, `signalMode`, signal phase, etc.) |

---

## 3. Violations & Demo Challans (`DEMO_DATA`)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/demo-registry` | Lists fictional demo vehicle registry entries and sample fine schedule |
| `GET` | `/api/violations` | Lists synthetic violation records (supports filtering in UI) |
| `POST` | `/api/violations` | Logs a fictional demo violation record |
| `PATCH` | `/api/violations/:id` | Updates review status (`Pending Review`, `Needs Evidence`, `Verified Demo`, `Dismissed`), reviewer name, and remarks |
| `GET` | `/api/challans` | Lists fictional demo challan previews |
| `POST` | `/api/challans` | Creates a `DEMO_DRAFT` challan from a verified demo violation (`violationId`, `issuedByOfficer`, `remarks`) |
| `PATCH` | `/api/challans/:id` | Updates demo challan status (`DEMO_DRAFT`, `DEMO_ISSUED`, `DEMO_CANCELLED`) |

---

## 4. Emergency Response (`DEMO_DATA`)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/emergencies` | Lists fictional emergency corridor event history |
| `POST` | `/api/emergencies` | Logs a simulated emergency dispatch (`category`, `incidentTitle`, `origin`, `destination`, `routeKey`, `corridorNodes`, `baselineEtaMin`, `greenCorridorEtaMin`) |
| `POST` | `/api/emergencies/:id/status` | Updates emergency corridor status (`Active Simulation`, `Paused`, `Completed`, `Ended`) |

---

## 5. Analytics & Stored Simulation Sessions

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/analytics` | Legacy summary endpoint with hourly flow & seeded metrics |
| `GET` | `/api/analytics/sessions` | Returns all stored Fixed-Time vs Adaptive sessions from `data/analytics_sessions.json` plus emergency summary |
| `POST` | `/api/analytics/sessions` | Runs a deterministic same-seed Fixed vs Adaptive session server-side (or accepts a validated pre-computed `session` object with ID matching `^SIM-[A-Z0-9_-]{4,80}$`) and persists it (max 40 stored). Supports: `scenarioId`, `scenarioLabel`, `seed` (`1..999999999`), `durationSec` (`60..600`), `vehicleArrivalRatePerMin` (`2..30`), `pedestrianArrivalRatePerMin` (`0..35`), `nsArrivalMultiplier` (`0.2..3.0`), `ewArrivalMultiplier` (`0.2..3.0`), `densityMultiplier` (`0.4..2.0`), `includeEmergencyDrill`, `emergencyCategory` |
| `DELETE` | `/api/analytics/sessions/:id` | Deletes a stored simulation session by `sessionId` |
| `GET` | `/api/analytics/export-csv` | Downloads a formula-safe CSV export for a stored session (`?sessionId=...`) |

---

## 6. Reports Export

| Method | Endpoint | Query Parameters | Description |
|---|---|---|---|
| `GET` | `/api/reports/export` | `type=overview\|analytics\|violations`, `format=csv\|json` | Downloads a formula-safe CSV or formatted JSON report attachment |

> **Note:** Full multi-section **PDF reports** are generated directly inside the browser using `jsPDF` and `jspdf-autotable` (`src/utils/pdfReport.ts`), requiring no backend PDF binary or paid API.

---

## 7. Optional Local Computer Vision Proxy (`/api/cv/*`)

All CV endpoints work cleanly even when `cv_service/` is offline:

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/cv/status` | Probes `CV_SERVICE_URL` (default `http://127.0.0.1:8001`). When offline, returns HTTP 200 with `serviceOnline: false`, `serviceConfigured: false`, and `statusLabel: "Computer Vision Service Not Connected"` |
| `GET` | `/api/cv/sample-videos` | Safely lists valid `.mp4` files located in `public/videos/` (path-traversal safe) |
| `POST` | `/api/cv/analyze` | Raw binary MP4 upload (`video/mp4` or `application/octet-stream`, max **100 MB**). Validates ISO BMFF/MP4 magic signature (returns HTTP 400 on invalid files). Query params: `conf`, `lineY`, `sampleFps`, `maxFrames`. Returns HTTP 503 if local CV backend is offline |
| `POST` | `/api/cv/analyze-sample` | Analyzes a named `.mp4` from `public/videos/` via the local CV backend |
| `POST` | `/api/cv/analyze-violations` | Raw MP4 upload (max **100 MB**, magic-byte validated) forwarded to the local CV backend's `/analyze-violations` rule engine (`conf`, `stopLineY`, `signalState`, `expectedDir`, `cameraId`, `sampleFps`, `maxFrames`) |

---

## 8. Input Validation & Export Safety

- All numeric query/body parameters are clamped with `clampParam()` to safe ranges.
- Uploaded CV filenames are sanitized (`sanitizeCvFilename`) and sample video paths are confined inside `public/videos/`.
- CSV exports neutralize leading spreadsheet formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) on non-numeric string values while keeping numbers and signed percentages (`-4.2`, `+11.6%`) intact.
