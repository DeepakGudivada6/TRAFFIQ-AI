# Final Demo Safety Checklist — TRAFFIQ AI (IGNITE 2026)

Complete this checklist **the day before** and **15 minutes before** presenting to judges. Never improvise or rely on fragile internet connections during a 5-minute demo.

---

## 1. Day-Before Preparation
- [ ] **Automated verification passes cleanly** from project root:
  - [ ] `npm run lint` (`0` TypeScript errors)
  - [ ] `npm test` (`4/4` suites, `29/29` checks passed)
  - [ ] `npm run build` (completes without errors)
- [ ] **Keep a working local backup copy:**
  - [ ] Copy the tested project folder (including `node_modules` and `data/analytics_sessions.json`) onto the presentation laptop **and** a USB flash drive.
  - [ ] Verify you can start the app locally **with Wi-Fi turned OFF** (`npm run dev` → open `http://localhost:3000`).
- [ ] **Capture backup screenshots** into `docs/screenshots/` in case the projector PC has weak graphics or WebGL disabled:
  - [ ] Overview Dashboard (with `11.6%` stored wait delta visible)
  - [ ] 3D Traffic Simulation (Daylight view showing both intersections)
  - [ ] 3D Signal Logic tab (live weighted demand scores visible)
  - [ ] Signal Comparison (`E-W Arterial Rush`: `40.6s → 29.8s`, `+26.6%`)
  - [ ] Emergency Response Console (Ambulance route highlighted)
  - [ ] Traffic Analytics (4 stored `180s` sessions chart)
  - [ ] Reports page (CSV / PDF download buttons)
- [ ] **Pre-generate one sample PDF & CSV report** from the **Reports** page and save them on your Desktop as instant backup proof.
- [ ] **Prepare slides** using `docs/PRESENTATION_OUTLINE.md` (save both `.pptx` and a PDF backup).
- [ ] **Rehearse the 5-minute script** (`docs/LIVE_DEMO_SCRIPT.md`) twice with a stopwatch. Keep at least 15 seconds of buffer.
- [ ] **Decide on optional local CV:**
  - [ ] **If NOT showing live MP4 detection:** Do **not** scramble to install Python on demo day. Simply explain honestly that `cv_service/` is optional and the UI properly displays `Computer Vision Service Not Connected`.
  - [ ] **If showing live MP4 detection:** Pre-start `cv_service\start_windows.bat`, test one short `.mp4` clip end-to-end beforehand, and keep `http://127.0.0.1:8001/health` verified.

---

## 2. 15 Minutes Before Presenting
- [ ] Plug the laptop into power and set Windows power mode to **Best Performance**.
- [ ] Turn **Do Not Disturb** ON (silence notifications/popups).
- [ ] Close unnecessary browser tabs, Discord, Slack, and heavy background apps.
- [ ] Verify **no external API keys or internet dependency** are required for your chosen demo path.
- [ ] Start the server in VS Code terminal (`npm run dev`) and confirm `http://localhost:3000` loads.
- [ ] Test every page you will click during the live demo:
  - [ ] **Overview** (metrics & live bar render)
  - [ ] **Live Traffic Monitoring** (`INT-A` / `INT-B` live sync & `Live Engine: Running / Paused` toggle)
  - [ ] **3D Traffic Simulation** (smooth orbit/zoom; switch to **`Eco 3D`** if frame rate drops below ~30 FPS)
  - [ ] **3D Bottom Dock → Scenarios** (`Evening Rush Hour`, `Pedestrian-Heavy`, `Lane Blockage` buttons respond)
  - [ ] **3D Bottom Dock → Signal Logic** (live demand scores update every second)
  - [ ] **Signal Comparison** (stored/runnable comparison displays identical seed & metrics)
  - [ ] **Emergency Response** (`Ambulance` dispatch highlights route and shows up in **3D Simulation**; test **`End Event`**)
  - [ ] **Traffic Analytics** (all 4 stored `180s` sessions load cleanly)
  - [ ] **Reports** (preview table loads; **`Download CSV`** and **`Download PDF`** work)
  - [ ] **AI Vehicle Detection** (shows honest `Computer Vision Service Not Connected` unless `cv_service/` is intentionally running)
- [ ] Click **Reset** in the top simulation bar so traffic starts cleanly at the beginning of your demo.
- [ ] Set browser zoom to `100%` (or `90%` if projector resolution is `1366×768` so more of the 3D viewport and charts fit comfortably).

---

## 3. Honesty & Accuracy Rules During Presentation
- [ ] **Never** present synthetic camera scenes, violation records, or demo challans as live city enforcement data.
- [ ] **Never** call the rule-based adaptive signal algorithm "deep learning," "reinforcement learning," or "AI-trained model."
- [ ] **Always** quote real verified simulation numbers (e.g., `E-W Arterial Rush`: `40.6s → 29.8s`, `+26.6%`; 4-session mean: `11.6%` lower wait) and openly acknowledge tradeoffs (e.g., slightly higher pedestrian wait in `N-S Peak Surge` and `High Pedestrian Load`).
- [ ] **Always** clarify that real MP4 vehicle detection uses the **optional local Python backend (`cv_service/`)** and is separate from demo overlays.
- [ ] Keep **Team Member Names** updated on Slide 1 / Slide 14 and in `README.md`.

---

## 4. Instant Troubleshooting During Live Demo
| Problem | Instant Recovery |
|---|---|
| 3D simulation lags on projector | Click **`Eco 3D`** in the bottom dock (or Settings → 3D rendering quality). |
| WebGL unavailable on backup PC | Use **Overview**, **Monitoring**, **Signal Comparison**, **Emergency Response** (SVG map), **Analytics**, **Reports**, and backup screenshots. |
| Queues look messy from prior test | Click **Reset** in the top simulation bar. |
| Comparison takes too long live | Switch to **Traffic Analytics** — all 4 `180s` sessions are already stored! |
| Browser tab crashes / freezes | Refresh `http://localhost:3000` (all stored sessions persist in `data/analytics_sessions.json`). |
| Presenter forgets a formula/weight | Open **3D Signal Logic** tab or glance at printed `docs/JUDGE_QA.md`. |
