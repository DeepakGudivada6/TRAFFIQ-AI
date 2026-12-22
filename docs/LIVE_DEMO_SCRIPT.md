# 5-Minute Live Demonstration Script — TRAFFIQ AI

A reliable, timed **5-minute live demo script** matched to the exact pages, tabs, and buttons in the current **TRAFFIQ AI** application.

> **Before starting the timer:** Open `http://localhost:3000` in Chrome/Edge, click **Skip Intro** (or start right on the intro screen if your team wants 5 seconds of visual polish), and verify **Eco 3D** vs **Standard 3D** runs smoothly on your laptop. Keep a second browser tab ready on `Traffic Analytics` as a fast backup.

---

## Timing Overview

| Time | Segment | Page / Module |
|---|---|---|
| `0:00–0:30` | Introduce TRAFFIQ AI | Cinematic Intro → **Overview** |
| `0:30–1:15` | Dashboard & 3D Simulation | **Overview** → **3D Traffic Simulation** |
| `1:15–2:15` | Live Traffic Density & Scenario Changes | **3D Traffic Simulation** (Bottom Dock) |
| `2:15–3:15` | Fair Fixed-Time vs Adaptive Comparison | **3D Signal Logic** or **Signal Comparison** |
| `3:15–4:00` | Emergency Vehicle Priority | **Emergency Response** ↔ **3D Traffic Simulation** |
| `4:00–4:40` | Analytics, Honest Metrics & Reports | **Traffic Analytics** → **Reports** |
| `4:40–5:00` | Impact, Limitations & Future Scope | **AI Vehicle Detection** (10s optional) + Closing |

---

## 0:00–0:30 — Introduce TRAFFIQ AI
- **Where to click:**
  - Start on the **Cinematic Introduction** (click **Skip Intro** after ~3 seconds) → lands on **Overview**.
- **What to show:**
  - Point to the live synchronized engine strip at the top and the stored adaptive wait-time delta card (`11.6%` mean across 4 stored 180s simulations).
- **What to say:**
  > "This is **TRAFFIQ AI**, built for IGNITE 2026 Problem Statement 10. It simulates two connected four-way Indian intersections with an explainable, rule-based adaptive signal controller, runs locally with zero paid API keys, and benchmarks fairly against a traditional Fixed-Time baseline. Notice we clearly separate live simulation, stored benchmarks, and synthetic demo camera feeds."

---

## 0:30–1:15 — Show Dashboard & 3D Simulation
- **Where to click:**
  1. Briefly point at **Overview** (demo camera switcher + Recharts trend chart).
  2. Click **3D Traffic Simulation** in the left sidebar.
  3. Orbit/zoom gently around **`INT-A` (Benz Circle)** and **`INT-B` (MG Road Link)**; mention **Standard 3D / Eco 3D** button in the dock if on a laptop.
- **What to show:**
  - Mixed traffic (cars, motorcycles, buses, trucks, pedestrians) following left-hand-drive lanes, stopping behind red stop lines, and traveling across the `76m` connecting link.
- **What to say:**
  > "Here is our persistent Three.js corridor linking two intersections—INT-A and INT-B. Every page in the app shares this exact simulation engine, so switching views never resets traffic. You can see mixed vehicles obeying red lines, forming queues without overlapping, and crossing when their phase turns green."

---

## 1:15–2:15 — Demonstrate Traffic Density Changes
- **Where to click:**
  1. In the **3D Traffic Simulation** bottom dock (press `H` if collapsed), open the **Scenarios** tab.
  2. Click **`Evening Rush Hour`** (heavy `1.9×` E–W flow across the connecting link) — optionally bump speed to **`2×`** in the top bar so judges see queues build quickly.
  3. Wait ~10–12 seconds so queues visibly grow.
  4. Click **`Pedestrian-Heavy`** (or trigger a **Pedestrian Request** button) to show crosswalk demand and protected `WALK` / `CLEAR` signals.
  5. *(Optional if time permits)* Briefly click **`Lane Blockage`** to show vehicles stopping and merging around a closed lane (`INT-A West · Inner (L1)` / `Link A→B · Outer (L2)`).
  6. Open the **Signal Logic** tab to show the **live demand score breakdown** updating every second.
- **What to say:**
  > "Watch what happens when I trigger *Evening Rush Hour*—East-West arrivals jump to 1.9×. When we open *Signal Logic*, you can see the exact rule-based math driving the controller: live queue count, wait time, arrival rate, density, fairness bonus, and downstream spillback penalty. Now when I trigger a pedestrian wave, all vehicle lanes wait safely until every pedestrian clears the crosswalk."

---

## 2:15–3:15 — Compare Fixed-Time vs Adaptive (Same Scenario)
- **Where to click:**
  1. Click **Signal Comparison** in the left sidebar (OR click **`Compare Fixed vs Adaptive (180s)`** inside the **3D Signal Logic** tab).
  2. Choose an asymmetric rush-hour preset (such as **E-W Arterial Rush** or **N-S Peak Surge**) and run/display the comparison with the **exact same seed and duration (`180s`)**.
  3. Point to the schedule fingerprint / identical vehicle count, then highlight:
     - **Average Vehicle Waiting Time**
     - **Average & Maximum Queue Length**
     - **Throughput (`veh/hr`)**
     - **Pedestrian Wait Time** (mention any tradeoff honestly!)
- **What to say:**
  > "To keep this scientifically fair, both controllers replay the **exact same seed, road geometry, and pre-generated arrival schedule**. In our stored 180-second *E-W Arterial Rush* run (`seed 202612`), Adaptive cut average vehicle wait from **40.6s down to 29.8s**—a **26.6% reduction**—and raised throughput by **11.7%** with zero safety conflicts. In *N-S Peak Surge*, wait dropped **14.3%**, though pedestrian average wait rose slightly from 18.1s to 19.6s—and we show that tradeoff openly."

*(Fallback if the live comparison run feels slow during Q&A: jump directly to **Traffic Analytics**, where all 4 seeded `180s` sessions are already precomputed and saved in `data/analytics_sessions.json`!)*

---

## 3:15–4:00 — Demonstrate Emergency Vehicle Priority
- **Where to click:**
  1. Click **Emergency Response** in the left sidebar.
  2. Select **`Ambulance`** (or **`Fire & Rescue`**) and click dispatch on a corridor route (e.g., **`West→East A→B`**).
  3. Watch the highlighted route ribbon update on the live schematic—then click **3D Traffic Simulation** (or use the top bar alert link) to watch the **same live Ambulance** moving through `INT-A` and `INT-B`!
  4. When finished (or before moving on), click **`End Event`** so normal traffic resumes.
- **What to say:**
  > "Because Emergency Response shares the live simulation engine, dispatching an Ambulance here immediately injects it into the 3D corridor. Notice the signal **does not jump straight to green**—it runs mandatory yellow and all-red clearance, checks that the crosswalk and intersection box are empty, and then holds green until the Ambulance clears. Fixed-Time mode ignores priority so we can measure the difference fairly."

---

## 4:00–4:40 — Show Analytics & Real Exported Reports
- **Where to click:**
  1. Click **Traffic Analytics** in the left sidebar.
  2. Scroll slowly past the stored session selector showing all 4 `180s` scenarios (`Balanced Corridor`, `N-S Peak Surge`, `E-W Arterial Rush`, `High Pedestrian Load`) and the Recharts wait/queue/throughput/pedestrian charts.
  3. Click **Reports** in the left sidebar.
  4. Show the preview table and point to **`Download CSV`** and **`Download PDF`** (click **`Download CSV`** or open a pre-downloaded sample PDF so you don't lose browser focus!).
- **What to say:**
  > "Every comparison run can be stored in `data/analytics_sessions.json` and reviewed in Analytics and Reports. Across our four seeded 180-second scenarios, Adaptive averages **11.6% lower vehicle wait time** with zero safety conflicts—while honestly showing mixed results when traffic is already balanced or pedestrian-heavy. Users can export real PDF, CSV, and JSON reports directly from this page."

---

## 4:40–5:00 — Explain Impact, Optional CV & Future Scope
- **Where to click:**
  - *(Optional 5-second flash)* Click **AI Vehicle Detection** to show the honest **`Computer Vision Service Not Connected`** state (or live output **only if** you already started `cv_service/` beforehand!).
- **What to say:**
  > "To be completely transparent: camera scenes, violations, and challan previews are synthetic demos, and real MP4 detection runs through our optional local Python YOLO backend—never faked when offline. Going forward, we plan to scale beyond two intersections, add calibrated lane-geometry camera detection, persistent SQL/NoSQL storage, and hardware-in-the-loop signal testing. Thank you—we're happy to take your questions!"

---

## Quick Emergency Recovery During the Demo
- **If the 3D view lags on the presentation laptop:** Click **`Eco 3D`** right in the 3D bottom dock (or **Settings → 3D rendering quality**).
- **If WebGL fails completely on a projector PC:** Keep going smoothly using **Overview**, **Live Traffic Monitoring**, **Signal Comparison**, **Emergency Response** (uses an SVG schematic!), **Traffic Analytics**, and **Reports**—plus your backup screenshots.
- **If traffic looks stuck or chaotic after scenario switching:** Click **Reset** in the top simulation bar (takes `< 1 second`).
- **If you run behind schedule (cut to 3 minutes):** Skip the *Lane Blockage* toggle and the *AI Vehicle Detection* flash; prioritize **3D view → Evening Rush Hour → Signal Comparison numbers → Ambulance dispatch → Analytics chart**.
