import type { SignalPhase, VehicleClass } from '../types/traffic';

export type ApproachDir = 'N' | 'S' | 'E' | 'W';
export type SignalControlMode = 'Adaptive Demo' | 'Fixed Timing';

export interface SimVehicle {
  id: number;
  kind: VehicleClass;
  variant: number;
  approach: ApproachDir; // travel direction originates from N, S, E, or W
  lane: 0 | 1; // 0 = inner lane, 1 = outer lane (Indian left-hand drive)
  s: number; // progress coordinate along approach (-58 to +58), stop line is at -12
  speed: number;
  maxSpeed: number;
  length: number;
  x: number;
  z: number;
  heading: number; // radians for rotation.y (0 = +Z)
  braking: boolean;
  waitTimeSec: number;
}

export interface SimulationMetrics {
  nsPhase: SignalPhase;
  ewPhase: SignalPhase;
  phaseRemainingSec: number;
  controlMode: SignalControlMode;
  nsQueue: number;
  ewQueue: number;
  totalPassed: number;
  avgWaitSec: number;
  activeCount: number;
  emergencyActive: boolean;
  countsByClass: Record<VehicleClass, number>;
}

const STOP_LINE = -12.5;
const SPAWN_POS = -58;
const DESPAWN_POS = 58;

// Indian left-hand traffic lane centers (width of carriageway half = ~8.4m)
const LANE_OFFSETS = [2.1, 5.4];

function lengthForKind(kind: VehicleClass): number {
  switch (kind) {
    case 'Bus':
      return 8.8;
    case 'Truck':
      return 7.6;
    case 'Emergency':
      return 5.4;
    case 'Car':
      return 4.3;
    case 'Auto-Rickshaw':
      return 2.7;
    case 'Motorcycle':
      return 2.0;
  }
}

function maxSpeedForKind(kind: VehicleClass): number {
  switch (kind) {
    case 'Bus':
      return 9.5;
    case 'Truck':
      return 8.2;
    case 'Emergency':
      return 14.5;
    case 'Car':
      return 12.0;
    case 'Auto-Rickshaw':
      return 8.8;
    case 'Motorcycle':
      return 11.4;
  }
}

function pickRandomClass(includeEmergency: boolean): VehicleClass {
  if (includeEmergency && Math.random() < 0.04) return 'Emergency';
  const r = Math.random();
  if (r < 0.34) return 'Car';
  if (r < 0.65) return 'Motorcycle';
  if (r < 0.82) return 'Auto-Rickshaw';
  if (r < 0.92) return 'Bus';
  return 'Truck';
}

/**
 * Decoupled, extensible four-way Indian left-hand-drive traffic simulation engine.
 * Designed so more advanced queue/RL signal optimizers can replace updateSignal().
 */
export class IntersectionSimEngine {
  public vehicles: SimVehicle[] = [];
  public controlMode: SignalControlMode = 'Adaptive Demo';
  public densityMultiplier = 1.0; // 0.4 to 1.6
  public paused = false;

  private nextId = 1;
  private spawnTimer = 0;
  private nsPhase: SignalPhase = 'GREEN';
  private ewPhase: SignalPhase = 'RED';
  private phaseTimer = 14;
  private cycleStep: 'NS_GREEN' | 'NS_AMBER' | 'EW_GREEN' | 'EW_AMBER' = 'NS_GREEN';
  private totalPassed = 0;
  private cumulativeWait = 0;
  private waitSamples = 0;
  private emergencyCooldown = 0;

  constructor() {
    this.seedInitialVehicles();
  }

  private seedInitialVehicles() {
    const approaches: ApproachDir[] = ['N', 'S', 'E', 'W'];
    for (const approach of approaches) {
      for (const lane of [0, 1] as const) {
        for (let k = 0; k < 2; k++) {
          const kind = k === 0 && lane === 1 && approach === 'N' ? 'Bus' : pickRandomClass(false);
          const s = -18 - k * 14 - Math.random() * 6;
          this.vehicles.push(this.createVehicle(approach, lane, kind, s));
        }
      }
    }
  }

  private createVehicle(
    approach: ApproachDir,
    lane: 0 | 1,
    kind: VehicleClass,
    s: number,
  ): SimVehicle {
    const v: SimVehicle = {
      id: this.nextId++,
      kind,
      variant: this.nextId,
      approach,
      lane,
      s,
      speed: maxSpeedForKind(kind) * 0.75,
      maxSpeed: maxSpeedForKind(kind),
      length: lengthForKind(kind),
      x: 0,
      z: 0,
      heading: 0,
      braking: false,
      waitTimeSec: 0,
    };
    this.applyWorldPose(v);
    return v;
  }

  private applyWorldPose(v: SimVehicle) {
    const offset = LANE_OFFSETS[v.lane];
    // Left-hand traffic in India: oncoming vehicles stay on their LEFT side
    if (v.approach === 'N') {
      // Travelling South (+Z), left side is +X
      v.x = offset;
      v.z = v.s;
      v.heading = 0;
    } else if (v.approach === 'S') {
      // Travelling North (-Z), left side is -X
      v.x = -offset;
      v.z = -v.s;
      v.heading = Math.PI;
    } else if (v.approach === 'W') {
      // Travelling East (+X), left side is -Z
      v.x = v.s;
      v.z = -offset;
      v.heading = Math.PI / 2;
    } else {
      // Travelling West (-X), left side is +Z
      v.x = -v.s;
      v.z = offset;
      v.heading = -Math.PI / 2;
    }
  }

  public forceEmergencyWave() {
    const v = this.createVehicle('N', 0, 'Emergency', SPAWN_POS);
    const blocked = this.vehicles.some(
      (o) => o.approach === 'N' && o.lane === 0 && o.s < SPAWN_POS + 10,
    );
    if (!blocked) {
      this.vehicles.push(v);
    }
    this.cycleStep = 'NS_GREEN';
    this.nsPhase = 'GREEN';
    this.ewPhase = 'RED';
    this.phaseTimer = 14;
    this.emergencyCooldown = 10;
  }

  public reset() {
    this.vehicles = [];
    this.totalPassed = 0;
    this.cumulativeWait = 0;
    this.waitSamples = 0;
    this.cycleStep = 'NS_GREEN';
    this.nsPhase = 'GREEN';
    this.ewPhase = 'RED';
    this.phaseTimer = 14;
    this.seedInitialVehicles();
  }

  public step(rawDt: number): { spawned: SimVehicle[]; removedIds: number[] } {
    const spawned: SimVehicle[] = [];
    const removedIds: number[] = [];
    if (this.paused) return { spawned, removedIds };

    const dt = Math.min(rawDt, 0.08);
    if (this.emergencyCooldown > 0) this.emergencyCooldown = Math.max(0, this.emergencyCooldown - dt);

    // 1. Update signal phase
    this.phaseTimer -= dt;
    if (this.phaseTimer <= 0) {
      const { nsQueue, ewQueue } = this.computeQueues();
      if (this.cycleStep === 'NS_GREEN') {
        this.cycleStep = 'NS_AMBER';
        this.nsPhase = 'AMBER';
        this.ewPhase = 'RED';
        this.phaseTimer = 2.6;
      } else if (this.cycleStep === 'NS_AMBER') {
        this.cycleStep = 'EW_GREEN';
        this.nsPhase = 'RED';
        this.ewPhase = 'GREEN';
        this.phaseTimer =
          this.controlMode === 'Adaptive Demo'
            ? Math.min(18, Math.max(8, 8 + ewQueue * 1.4))
            : 12;
      } else if (this.cycleStep === 'EW_GREEN') {
        this.cycleStep = 'EW_AMBER';
        this.nsPhase = 'RED';
        this.ewPhase = 'AMBER';
        this.phaseTimer = 2.6;
      } else {
        this.cycleStep = 'NS_GREEN';
        this.nsPhase = 'GREEN';
        this.ewPhase = 'RED';
        this.phaseTimer =
          this.controlMode === 'Adaptive Demo'
            ? Math.min(18, Math.max(8, 8 + nsQueue * 1.4))
            : 12;
      }
    }

    // 2. Spawn vehicles periodically
    this.spawnTimer -= dt;
    const targetMax = Math.round(28 * this.densityMultiplier);
    if (this.spawnTimer <= 0 && this.vehicles.length < targetMax) {
      const approaches: ApproachDir[] = ['N', 'S', 'E', 'W'];
      const approach = approaches[Math.floor(Math.random() * approaches.length)];
      const lane = (Math.random() < 0.5 ? 0 : 1) as 0 | 1;
      const minClearance = this.vehicles.every(
        (v) => v.approach !== approach || v.lane !== lane || v.s > SPAWN_POS + 12,
      );
      if (minClearance) {
        const nv = this.createVehicle(approach, lane, pickRandomClass(false), SPAWN_POS);
        this.vehicles.push(nv);
        spawned.push(nv);
      }
      this.spawnTimer = Math.max(0.32, 0.95 / Math.max(0.3, this.densityMultiplier));
    }

    // 3. Move vehicles with stop-line & car-following queue physics
    const lanes: Record<string, SimVehicle[]> = {};
    for (const v of this.vehicles) {
      const key = `${v.approach}_${v.lane}`;
      if (!lanes[key]) lanes[key] = [];
      lanes[key].push(v);
    }

    for (const key of Object.keys(lanes)) {
      const laneVehicles = lanes[key].sort((a, b) => b.s - a.s); // front-most first
      for (let i = 0; i < laneVehicles.length; i++) {
        const v = laneVehicles[i];
        const phase = v.approach === 'N' || v.approach === 'S' ? this.nsPhase : this.ewPhase;
        const canProceed = phase === 'GREEN' || v.kind === 'Emergency';

        let targetSpeed = v.maxSpeed;
        let mustStop = false;

        // Check stop line if not yet past it
        if (!canProceed && v.s + v.length * 0.5 <= STOP_LINE + 0.6) {
          const distToLine = STOP_LINE - (v.s + v.length * 0.5);
          if (distToLine < 2.2) {
            targetSpeed = 0;
            mustStop = true;
          } else if (distToLine < 11) {
            targetSpeed = Math.min(targetSpeed, (distToLine / 11) * v.maxSpeed);
            mustStop = true;
          }
        }

        // Check leading vehicle headway
        if (i > 0) {
          const leader = laneVehicles[i - 1];
          const gap = leader.s - leader.length * 0.5 - (v.s + v.length * 0.5);
          const safeGap = 2.6;
          if (gap < safeGap) {
            targetSpeed = 0;
            mustStop = true;
          } else if (gap < safeGap + 8) {
            targetSpeed = Math.min(targetSpeed, leader.speed * ((gap - safeGap) / 8 + 0.15));
            mustStop = true;
          }
        }

        const accel = targetSpeed > v.speed ? 6.5 : 12.5;
        if (v.speed < targetSpeed) {
          v.speed = Math.min(targetSpeed, v.speed + accel * dt);
        } else {
          v.speed = Math.max(targetSpeed, v.speed - accel * dt);
        }

        v.braking = mustStop || v.speed < 0.8;
        if (v.speed < 0.5 && v.s < STOP_LINE) {
          v.waitTimeSec += dt;
        }
        v.s += v.speed * dt;
        this.applyWorldPose(v);
      }
    }

    // 4. Despawn vehicles past intersection
    const remaining: SimVehicle[] = [];
    for (const v of this.vehicles) {
      if (v.s > DESPAWN_POS) {
        removedIds.push(v.id);
        this.totalPassed += 1;
        this.cumulativeWait += v.waitTimeSec;
        this.waitSamples += 1;
      } else {
        remaining.push(v);
      }
    }
    this.vehicles = remaining;

    return { spawned, removedIds };
  }

  private computeQueues(): { nsQueue: number; ewQueue: number } {
    let nsQueue = 0;
    let ewQueue = 0;
    for (const v of this.vehicles) {
      if (v.s < STOP_LINE + 0.5 && v.speed < 1.8) {
        if (v.approach === 'N' || v.approach === 'S') nsQueue++;
        else ewQueue++;
      }
    }
    return { nsQueue, ewQueue };
  }

  public getMetrics(): SimulationMetrics {
    const { nsQueue, ewQueue } = this.computeQueues();
    const countsByClass: Record<VehicleClass, number> = {
      Car: 0,
      Motorcycle: 0,
      'Auto-Rickshaw': 0,
      Bus: 0,
      Truck: 0,
      Emergency: 0,
    };
    let emergencyActive = false;
    for (const v of this.vehicles) {
      countsByClass[v.kind] += 1;
      if (v.kind === 'Emergency') emergencyActive = true;
    }

    const avgWaitSec = this.waitSamples > 0 ? this.cumulativeWait / this.waitSamples : 14.2;

    return {
      nsPhase: this.nsPhase,
      ewPhase: this.ewPhase,
      phaseRemainingSec: Math.max(0, Math.ceil(this.phaseTimer)),
      controlMode: this.controlMode,
      nsQueue,
      ewQueue,
      totalPassed: this.totalPassed,
      avgWaitSec: Number(avgWaitSec.toFixed(1)),
      activeCount: this.vehicles.length,
      emergencyActive,
      countsByClass,
    };
  }
}
