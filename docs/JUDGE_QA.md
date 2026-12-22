# Judge Q&A Preparation — TRAFFIQ AI (IGNITE 2026)

24 likely judge questions with **clear, beginner-friendly, 100% honest answers** grounded in the actual **TRAFFIQ AI** source code and verified simulation results.

---

### 1. What problem are you solving?
Traditional fixed-time traffic signals waste green time on empty roads while opposite lanes, pedestrians, and emergency vehicles wait needlessly. **TRAFFIQ AI** lets traffic planners simulate connected four-way intersections, apply an explainable adaptive signal controller, safely prioritize emergency vehicles, and benchmark improvements fairly against fixed-time signals.

### 2. How does your adaptive signal algorithm work?
Every `1.0s` (after minimum green of `9s`), it computes a demand score for both the North–South and East–West axes using live approach data:
- **Queued vehicles** (`× 3.0`)
- **Vehicle-weighted average wait time** (`× 0.35`)
- **Rolling 30s arrival rate** (`× 0.25`)
- **Carriageway density** (`density × 10 × 1.8`)
- **Fairness bonus** if an axis waits too long (starvation threshold `60s`)
- **Minus a downstream spillback penalty** (up to `4.0`) if the outgoing connecting link exceeds `0.68` density

It then decides whether to extend green in `3s` steps (up to `28s`), switch safely, serve pedestrians, or clear for an emergency unit.

### 3. Is this genuine AI / Machine Learning or rule-based optimization?
To be completely honest: the **adaptive signal controller is deterministic, rule-based demand-weighted optimization** — it is **not** machine learning or reinforcement learning. We chose rule-based scoring intentionally because traffic control is safety-critical: every phase decision must be predictable, testable, and explainable to city engineers. *(The only ML model in the repository is the optional local Python YOLO object detector inside `cv_service/` for analyzing uploaded MP4 videos.)*

### 4. How do you calculate waiting time?
Whenever a vehicle's speed drops below **`0.35 m/s`** (stopped/queued), the simulation accumulates its waiting time. **Average Vehicle Waiting Time** is the mean stopped wait time across all completed, active, and backlog vehicles during the session. Pedestrian waiting time tracks kerbside seconds waited before a protected `WALK` phase begins.

### 5. How do you prevent conflicting green signals (like both N–S and E–W green)?
It is structurally impossible because each intersection stores a **single phase state** (`IntersectionPhaseState`)—never independent conflicting lights. On top of that, `sanitizeSignalConfig()` enforces hard minimum safety limits (`>= 2.5s` amber, `>= 1.5s` all-red, `>= 10s` pedestrian `WALK`, `>= 6s` pedestrian clearance). Before **any** new green phase starts from `ALL_RED`, the engine checks `crossingPedestrians === 0` and `inBoxVehicles === 0`. If anything remains inside the junction, **all signals stay RED** (`safetyHoldActive = true`).

### 6. How is your Fixed-Time vs Adaptive comparison fair?
Both controllers run headlessly through the **exact same road geometry, same random seed, same duration (`180s`), and same pre-generated vehicle/pedestrian arrival schedule** (verified by a matching `scheduleFingerprint`). Neither controller sees different traffic. We use the exact formulas:
- Lower-is-better (wait, queue): `((Fixed − Adaptive) / Fixed) × 100`
- Higher-is-better (throughput, completed): `((Adaptive − Fixed) / Fixed) × 100`

### 7. Does Adaptive always beat Fixed-Time?
**No — and we report that honestly.** Across our 4 stored `180s` sessions:
- **E-W Arterial Rush** (`seed 202612`): Wait dropped **`40.6s → 29.8s` (`+26.6%`)**, throughput **`+11.7%`**.
- **N-S Peak Surge** (`seed 202611`): Wait dropped **`44.8s → 38.4s` (`+14.3%`)**, throughput **`+5.1%`** (pedestrian wait rose slightly `18.1s → 19.6s`).
- **Balanced Corridor** (`seed 202610`): Wait dropped **`33.1s → 31.7s` (`+4.2%`)**, throughput was slightly lower (`1900 → 1860 veh/hr`, `-2.1%`).
- **High Pedestrian Load** (`seed 202613`): Wait barely changed (**`+1.2%`**) with slightly lower completed trips (`80 → 77`) and `+4.9%` longer pedestrian wait.

Overall mean wait reduction is **`11.6%`**, showing adaptive signals help **most when traffic is uneven**.

### 8. How does emergency vehicle priority work?
We support simulated **Ambulance**, **Police**, and **Fire and Rescue** dispatches along 4 routes. In **Adaptive mode**, if an emergency unit approaches an opposing red axis, the controller ends the active green safely after `min(5s, minGreenSec)` — **never skipping yellow (`3s`) or all-red (`2s`) clearance**, and still waiting for pedestrians/in-box vehicles to clear. Once green, it extends in `3s` increments until the emergency unit exits. In **Fixed-Time mode**, priority is ignored for fair contrast.

### 9. Does this prevent a low-traffic side street from waiting forever (starvation)?
Yes. Our controller tracks how long each axis has waited since its last green. At **`78%` of `starvationThresholdSec` (`46.8s`)**, a gentle fairness bonus begins climbing. At **`60s`**, `starvationTriggered` activates (`+12` to `+32` bonus points) and forces the active green phase to yield safely after minimum green.

### 10. Why do you have a "switch hysteresis" of `1.45×`?
Without hysteresis, if N–S scored `20.1` and E–W scored `20.0`, the signal would constantly flip back and forth—wasting time in yellow and all-red intervals. Requiring the opposing axis to beat `max(8, activeScore × 1.45)` (after `minGreen + 3 = 12s`) prevents needless flickering.

### 11. What is the "downstream spillback penalty"?
Our two intersections (`INT-A` and `INT-B`) are connected by a `76m` corridor link. If the connecting road is already jammed (`linkDensity > 0.68`), our formula subtracts up to **`4.0` points** from the feeding approach's score. That discourages pushing more cars into a road that has nowhere to put them (gridlock prevention).

### 12. Does the application use real live traffic data or government cameras?
**No.** All camera scenes, Overview counts, regional route times, violation logs, vehicle registry entries, and demo challan previews are **synthetic demonstration data**. It does **not** connect to live CCTV networks, municipal signal hardware, or government e-challan databases.

### 13. How does your AI Vehicle Detection page work if you don't use cloud APIs?
We built an **optional local Python microservice** (`cv_service/`) using FastAPI, OpenCV, Ultralytics YOLO, and ByteTrack. When started locally on `http://127.0.0.1:8001` with official YOLO weights downloaded, it analyzes uploaded `.mp4` videos (up to `100 MB`), counts line-crossings by class (`Car`, `Motorcycle`, `Bus`, `Truck`), and can send measured arrival rates to the 3D simulation. When that local service is offline, the app clearly shows **`Computer Vision Service Not Connected`** — it **never** fakes detections.

### 14. Are the Traffic Violations and Challans real enforcement tools?
**No.** They are strictly **synthetic workflow demonstrations** (`DEMO_DATA`) showing how a human operator could review flagged items (`Pending Review` → `Needs Evidence` → `Verified Demo` → `Dismissed`) and generate a fictional draft challan preview only after manual verification. No automated fines are issued.

### 15. What happens if the internet is unavailable during the demo?
The **entire core web app runs locally** (`npm run dev` on `http://localhost:3000`) with **zero internet connection, zero cloud APIs, and zero API keys required**. The 3D simulation, adaptive controller, comparison engine, emergency drills, analytics, and CSV/JSON/PDF exports all work completely offline. *(Only installing packages for the first time or downloading YOLO weights for the optional Python CV service requires internet.)*

### 16. Do you need a Gemini API key or any paid cloud API?
**No.** `@google/genai` and `dotenv` remain in `package.json` only from the base project template, but the running application never calls Gemini or any paid API and requires no secret environment variables.

### 17. What makes this different from an ordinary traffic simulation?
1. **Explainable adaptive math** displayed live every second inside the UI (`Signal Logic` tab).
2. **Hard safety interlocks** verified by automated tests (zero conflicting greens or pedestrian collisions).
3. **One persistent shared engine** synchronized across Overview, Monitoring, 3D Simulation, and Emergency Response.
4. **Scientific same-seed benchmarking** showing honest positive *and* negative tradeoffs.
5. **Optional real local CV bridge** (`cv_service/`) that feeds measured MP4 arrival rates directly into the simulator.

### 18. Why only two intersections (`INT-A` and `INT-B`)?
Two connected four-way intersections (`76m` spacing) are the smallest realistic network that proves **multi-junction spillback**, **inter-intersection routing**, **corridor emergency preemption**, and smooth **browser 3D performance** on standard student laptops. The architecture uses a shared network model so it can be extended to more junctions later.

### 19. How do you prove the simulation and safety rules actually work?
We include **4 deterministic automated test suites** (`npm test`) covering **29 checks** across `trafficEngine.test.ts`, `signalControllers.test.ts`, `scenarios.test.ts`, and `comparison.test.ts` — testing red-line stopping, zero vehicle overlaps, determinism, min/max green, amber/all-red clearance, pedestrian holds, anti-starvation, hysteresis, lane blockages, emergency priority, and formula accuracy. All **29/29 checks pass**.

### 20. How does the app handle Indian mixed traffic?
Our simulation models **left-hand-drive** lanes and spawns mixed vehicle types (**Cars, Motorcycles, Buses, Trucks, and Emergency units**) plus pedestrians across zebra crossings. The 3D scene also includes Indian urban context labels (`Benz Circle`, `MG Road Link`, regional schematic corridors in Andhra Pradesh).

### 21. What are the biggest current limitations of your project?
1. Limited to **two connected intersections** (not a city-wide road network).
2. **Simulated traffic/camera data** instead of calibrated live road sensors.
3. **Optional local CV** estimates density from 2D bounding-box occupancy rather than calibrated lane geometry, and requires manual Python setup.
4. Only stored analytics sessions persist to disk (`data/analytics_sessions.json`); cameras, violations, challans, and emergency history live in server memory and reset on restart.
5. No user authentication/login yet.

### 22. How could this be deployed in a real city?
In stages—never straight onto live streets:
1. Replace demo records with a persistent database and role-based authentication.
2. Connect calibrated edge cameras (or inductive loop sensors) to send verified lane counts instead of raw video.
3. Expand the controller to multi-corridor green waves with field-calibrated timing limits.
4. Run **shadow mode** (logging recommendations without controlling lights) and **hardware-in-the-loop testing** inside certified traffic controllers before any real-world deployment.

### 23. What if your 3D view is slow on a normal Windows laptop during judging?
We built a dedicated **Eco 3D** mode (inside the 3D bottom dock and **Settings**) that disables shadows and caps pixel ratio at `1×`. We also fixed GPU geometry/material caching (`vehicles.ts`) and lowered the default shadow map from `2048×2048` to `1024×1024` so memory stays stable.

### 24. Where are the analytics stored, and can judges inspect the raw numbers?
Yes. All 4 baseline `180s` sessions and any new runs saved in **Traffic Analytics** are stored transparently in **`data/analytics_sessions.json`**. Judges can inspect exact inputs, seeds, schedule fingerprints, and metrics—or export them directly as **CSV, JSON, or PDF** from the **Reports** page.
