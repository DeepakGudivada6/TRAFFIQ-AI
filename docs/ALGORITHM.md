# Adaptive Signal Algorithm — TRAFFIQ AI

> **Honest Disclosure:** The adaptive signal controller implemented in `src/simulation/signalControllers.ts` is a **transparent, deterministic, rule-based demand-weighted scoring algorithm**. It does **not** use machine learning, deep learning, or reinforcement learning. Every decision is mathematically explainable and logged with human-readable reasons.

---

## 1. Two Controllers Compared Fairly

Both controllers implement the same `SignalControllerStrategy` interface and share identical safety limits:

1. **`FixedTimeSignalController` (`mode: 'fixed'`):** Cycles deterministically (`NS_GREEN → NS_AMBER → ALL_RED_TO_EW → EW_GREEN → EW_AMBER → ALL_RED_TO_PED → [PED_WALK → PED_CLEAR → ALL_RED_TO_NS] → NS_GREEN`). Default green durations are `14s` for N–S and `14s` for E–W, regardless of traffic queues.
2. **`AdaptiveSignalController` (`mode: 'adaptive'`):** Evaluates live approach metrics every `1.0s` (after minimum green) to decide whether to extend the active green phase in `3s` increments, switch axes safely, serve pedestrians, or grant emergency priority.

---

## 2. Safety Limits & Default Timing Parameters

Defined in `DEFAULT_SIGNAL_TIMING_CONFIG` and clamped by `sanitizeSignalConfig()` so unsafe values can never be set:

| Parameter | Default | Hard Minimum / Rule | Purpose |
|---|---:|---|---|
| `fixedNsGreenSec` / `fixedEwGreenSec` | `14s` / `14s` | Fixed baseline | Conventional timer-based reference |
| `minGreenSec` | `9s` | `>= 4s` | Prevents flickering; lets queued cars start safely |
| `maxGreenSec` | `28s` | `>= minGreenSec + 2s` | Bounds maximum cross-street & pedestrian wait |
| `amberSec` | `3s` | `>= 2.5s` (`HARD_MIN_AMBER_SEC`) | Mandatory yellow warning before every red switch |
| `allRedSec` | `2s` | `>= 1.5s` (`HARD_MIN_ALL_RED_SEC`) | Mandatory intersection clearance buffer |
| `minPedWalkSec` | `10s` | `>= 10s` (`HARD_MIN_PED_WALK_SEC`) | Protected WALK phase (all vehicle signals RED) |
| `pedClearSec` | `6s` | `>= 6s` (`HARD_MIN_PED_CLEAR_SEC`) | Flashing clearance so crosswalks empty safely |
| `starvationThresholdSec` | `60s` | `>= maxGreenSec` | Prevents a low-volume approach from waiting forever |
| `switchHysteresis` | `1.45×` | `>= 1.0×` | Prevents rapid switching when demand is nearly balanced |

### Transparent Scoring Weights

| Weight | Default | Used For |
|---|---:|---|
| `wQueue` | `3.0` | Vehicles stopped/queued on the axis (`N+S` or `E+W`) |
| `wWait` | `0.35` | Vehicle-weighted average waiting time (`sec`) |
| `wArrival` | `0.25` | Rolling 30s measured arrival rate (`veh/min`) |
| `wDensity` | `1.8` | Average carriageway occupancy (`density × 10`) |
| `wDownstreamPenalty` | `4.0` | Penalty if the connected outgoing link exceeds `0.68` density |
| `wPedCount` | `2.6` | Waiting pedestrian count |
| `wPedWait` | `0.22` | Maximum kerbside pedestrian waiting time (`sec`) |

---

## 3. Exact Demand Score Formula (`computeDemandScores`)

For each vehicle axis (`NS` using approaches `N` + `S`, or `EW` using approaches `E` + `W`):

```text
queueTerm         = (queueA + queueB) × 3.0
waitTerm          = avgWaitSec × 0.35
arrivalTerm       = (arrivalRateA + arrivalRateB) × 0.25
densityTerm       = ((densityA + densityB) / 2) × 10 × 1.8

fairnessBonus:
  If totalVeh > 0 and timeSinceGreen >= starvationThresholdSec (60s):
      12 + min(20, (timeSinceGreen - 60) × 0.8)        [starvationTriggered = true]
  Else if totalVeh > 0 and timeSinceGreen > 60 × 0.78 (46.8s):
      (timeSinceGreen - 46.8) × 0.25
  Else:
      0

downstreamPenalty:
  If maxDownstreamLinkDensity > 0.68:
      ((maxDownstreamLinkDensity - 0.68) / 0.32) × 4.0
  Else:
      0

totalScore = max(0, queueTerm + waitTerm + arrivalTerm + densityTerm + fairnessBonus - downstreamPenalty)
```

### Pedestrian Demand Score
```text
pedCountTerm = waitingPedestrians × 2.6
pedWaitTerm  = (waitingPedestrians > 0) ? maxPedWaitSec × 0.22 : 0
pedFairness  = (waitingPedestrians > 0 && maxPedWaitSec >= 32) ? 14 : 0
PED.totalScore = pedCountTerm + pedWaitTerm + pedFairness
```

---

## 4. Simple Worked Numerical Example

Suppose at an intersection right after an `ALL_RED` clearance interval:

- **North–South (`NS`):** 6 queued vehicles (`4 N + 2 S`), average wait `18.0s`, arrival rate `12.0 veh/min`, average density `0.35`, waited `22s` since last green, downstream link density `0.40`.
  - `queueTerm` = `6 × 3.0` = `18.0`
  - `waitTerm` = `18.0 × 0.35` = `6.3`
  - `arrivalTerm` = `12.0 × 0.25` = `3.0`
  - `densityTerm` = `0.35 × 10 × 1.8` = `6.3`
  - `fairnessBonus` = `0` (`22s < 46.8s`)
  - `downstreamPenalty` = `0` (`0.40 <= 0.68`)
  - **`NS totalScore` = `18.0 + 6.3 + 3.0 + 6.3 = 33.6`**

- **East–West (`EW`):** 2 queued vehicles (`1 E + 1 W`), average wait `8.0s`, arrival rate `4.0 veh/min`, average density `0.15`, waited `10s`, downstream link density `0.84` (congested connecting link!).
  - `queueTerm` = `2 × 3.0` = `6.0`
  - `waitTerm` = `8.0 × 0.35` = `2.8`
  - `arrivalTerm` = `4.0 × 0.25` = `1.0`
  - `densityTerm` = `0.15 × 10 × 1.8` = `2.7`
  - `fairnessBonus` = `0`
  - `downstreamPenalty` = `((0.84 - 0.68) / 0.32) × 4.0` = `0.5 × 4.0` = `2.0`
  - **`EW totalScore` = `6.0 + 2.8 + 1.0 + 2.7 - 2.0 = 10.5`**

**Controller Decision:**
1. `NS` wins (`33.6 > 10.5`), and `EW` is penalized by `-2.0` because its outgoing connecting road is heavily occupied.
2. Initial green target for `NS`:
   ```text
   initialTarget = clamp(minGreen=9, maxGreen=28, round(9 + 33.6 × 0.4))
                 = clamp(9, 28, round(22.44))
                 = 22 seconds
   ```
3. **Hysteresis Example:** If `EW` were currently green (`score = 10.5`), `NS` must beat `max(8, 10.5 × 1.45) = 15.225` (and `EW` must have been green for at least `minGreen + 3 = 12s`). Because `33.6 > 15.225`, the controller switches `EW` safely through `EW_AMBER (3s)` → `ALL_RED (2s)` → `NS_GREEN`.

---

## 5. Decision Priority Order & Safe Signal Transitions

During an active green phase (`NS_GREEN` or `EW_GREEN`), the adaptive controller checks rules strictly in this order:

1. **Emergency Vehicle Priority (Safe Preemption):**
   - If an emergency unit approaches on the **opposing** axis, end the active green once `phaseElapsed >= min(5s, minGreenSec)` — **never skipping yellow or all-red**.
   - If an emergency unit is on the **active** axis, extend green smoothly (`phaseElapsed + 3s`) until it clears the intersection box.
2. **Minimum Green Protection (`phaseElapsed < minGreenSec`):** Never cut off normal traffic earlier than `minGreenSec`.
3. **Maximum Green Cap (`phaseElapsed >= maxGreenSec`):** Always transition to yellow so no street or crosswalk is trapped.
4. **Pedestrian Urgency:** End green safely if pedestrians are waiting and either an explicit crossing request is active, `maxPedWaitSec >= 48s`, or `>= 7` pedestrians have waited `>= 38s` while the active queue is `< 8` vehicles.
5. **Starvation Prevention:** If the opposing axis has waiting vehicles and `timeSinceGreen >= 60s` (`starvationTriggered`), yield safely.
6. **Early Yield (Queue Cleared):** If the active axis has `0` queued vehicles and `density < 0.08` while others are waiting, yield early.
7. **Hysteresis Switch:** Switch if the opposing score beats `max(8, activeScore × 1.45)` after `minGreenSec + 3s`.
8. **Dynamic Extension:** Otherwise extend active green in smooth `3s` increments up to `maxGreenSec`.

### Hard Safety Interlock at Every `ALL_RED` Boundary
Before **any** new green phase (including emergency priority) or pedestrian `WALK` phase can begin:
- If `crossingPedestrians > 0` **or** `inBoxVehicles > 0`, `safetyHoldActive` turns `true` and **all signals stay RED** until both counts reach zero.
- Conflicting vehicle green phases (`NS_GREEN` and `EW_GREEN` simultaneously) and vehicle-vs-pedestrian conflicts are structurally impossible because the controller tracks a single `IntersectionPhaseState`.

---

## 6. Fair Comparison Formula (`src/simulation/comparison.ts`)

Both controllers run on the **same road geometry**, **same random seed**, **same duration**, and **same pre-generated vehicle/pedestrian arrival schedules**:

- **Lower-is-better metrics** (wait time, queue length, pedestrian wait):
  ```text
  pctChange = ((Fixed - Adaptive) / Fixed) × 100
  ```
  Positive `%` = Adaptive reduced wait/queue (improvement). Negative `%` = Adaptive was higher (honestly reported!).
- **Higher-is-better metrics** (completed vehicles, throughput, completed pedestrian crossings):
  ```text
  pctChange = ((Adaptive - Fixed) / Fixed) × 100
  ```
- Zero denominators safely return `null` (`N/A`).
