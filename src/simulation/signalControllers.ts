import type { SignalPhase } from '../types/traffic';
import type { CardinalDir, IntersectionId } from './network';

export type SignalControlMode = 'fixed' | 'adaptive';

export type IntersectionPhaseState =
  | 'NS_GREEN'
  | 'NS_AMBER'
  | 'ALL_RED_TO_EW'
  | 'EW_GREEN'
  | 'EW_AMBER'
  | 'ALL_RED_TO_PED'
  | 'PED_WALK'
  | 'PED_CLEAR'
  | 'ALL_RED_TO_NS';

export type PedestrianSignal = 'DONT_WALK' | 'WALK' | 'CLEAR';

export interface ApproachMetrics {
  approach: CardinalDir;
  roadId: string;
  queueLength: number;
  totalVehicles: number;
  arrivalRatePerMin: number; // Measured over rolling 30s simulation window
  avgWaitSec: number;
  maxWaitSec: number;
  density: number; // [0..1] carriageway occupancy ratio
  pedestrianWaiting: number;
  currentPhase: SignalPhase;
  timeSinceLastGreenSec: number;
  downstreamLinkDensity: number; // Density on connected outgoing link (0 if outer exit)
}

export interface AxisDemandScore {
  target: 'NS' | 'EW' | 'PED';
  queueCount: number;
  avgWaitSec: number;
  maxWaitSec: number;
  arrivalRatePerMin: number;
  density: number;
  pedWaiting: number;
  queueTerm: number;
  waitTerm: number;
  arrivalTerm: number;
  densityTerm: number;
  fairnessBonus: number;
  downstreamPenalty: number;
  totalScore: number;
  starvationTriggered: boolean;
}

export interface ControllerDecision {
  intersectionId: IntersectionId;
  controllerType: SignalControlMode;
  simTimeSec: number;
  selectedPhase: IntersectionPhaseState;
  previousPhase: IntersectionPhaseState;
  durationSec: number;
  reason: string;
  scores: {
    NS: AxisDemandScore;
    EW: AxisDemandScore;
    PED: AxisDemandScore;
  };
  constraintsApplied: string[];
}

export interface ControllerState {
  id: IntersectionId;
  phaseState: IntersectionPhaseState;
  phaseElapsed: number;
  phaseTargetDuration: number;
  safetyHoldActive: boolean;
  evalCooldown: number;
  timeSinceGreenNS: number;
  timeSinceGreenEW: number;
  timeSincePedWalk: number;
  extensionsCount: number;
  lastDecision: ControllerDecision | null;
  decisionLog: ControllerDecision[];
}

export interface SignalTimingConfig {
  // Fixed baseline timings
  fixedNsGreenSec: number;
  fixedEwGreenSec: number;
  // Adaptive constraints
  minGreenSec: number;
  maxGreenSec: number;
  amberSec: number;
  allRedSec: number;
  minPedWalkSec: number;
  pedClearSec: number;
  starvationThresholdSec: number;
  switchHysteresis: number; // e.g. 1.22 => opposing score must beat active by 22%
  // Transparent demand weights (explainable linear scoring model)
  wQueue: number;
  wWait: number;
  wArrival: number;
  wDensity: number;
  wPedCount: number;
  wPedWait: number;
  wDownstreamPenalty: number;
}

export interface SignalUpdateInput {
  simTimeSec: number;
  approachMetrics: Record<CardinalDir, ApproachMetrics>;
  waitingPedestrians: number;
  maxPedWaitSec: number;
  crossingPedestrians: number;
  inBoxVehicles: number;
  emergencyAxis?: 'NS' | 'EW' | null;
  pedRequestActive?: boolean;
}

export interface SignalControllerStrategy {
  readonly mode: SignalControlMode;
  readonly label: string;
  createInitialState(id: IntersectionId): ControllerState;
  update(state: ControllerState, input: SignalUpdateInput, dt: number): void;
}

export const HARD_MIN_PED_WALK_SEC = 10;
export const HARD_MIN_PED_CLEAR_SEC = 6;
export const HARD_MIN_AMBER_SEC = 2.5;
export const HARD_MIN_ALL_RED_SEC = 1.5;

export const DEFAULT_SIGNAL_TIMING_CONFIG: SignalTimingConfig = {
  fixedNsGreenSec: 14,
  fixedEwGreenSec: 14,
  minGreenSec: 9,
  maxGreenSec: 28,
  amberSec: 3,
  allRedSec: 2,
  minPedWalkSec: HARD_MIN_PED_WALK_SEC,
  pedClearSec: HARD_MIN_PED_CLEAR_SEC,
  starvationThresholdSec: 60,
  switchHysteresis: 1.45,
  wQueue: 3.0,
  wWait: 0.35,
  wArrival: 0.25,
  wDensity: 1.8,
  wPedCount: 2.6,
  wPedWait: 0.22,
  wDownstreamPenalty: 4.0,
};

export function sanitizeSignalConfig(
  patch: Partial<SignalTimingConfig> = {},
): SignalTimingConfig {
  const merged: SignalTimingConfig = { ...DEFAULT_SIGNAL_TIMING_CONFIG, ...patch };
  merged.minGreenSec = Math.max(4, merged.minGreenSec);
  merged.maxGreenSec = Math.max(merged.minGreenSec + 2, merged.maxGreenSec);
  merged.amberSec = Math.max(HARD_MIN_AMBER_SEC, merged.amberSec);
  merged.allRedSec = Math.max(HARD_MIN_ALL_RED_SEC, merged.allRedSec);
  merged.minPedWalkSec = Math.max(HARD_MIN_PED_WALK_SEC, merged.minPedWalkSec);
  merged.pedClearSec = Math.max(HARD_MIN_PED_CLEAR_SEC, merged.pedClearSec);
  merged.starvationThresholdSec = Math.max(merged.maxGreenSec, merged.starvationThresholdSec);
  merged.switchHysteresis = Math.max(1.0, merged.switchHysteresis);
  return merged;
}

export function getSignalForAxis(state: IntersectionPhaseState, axis: 'NS' | 'EW'): SignalPhase {
  if (axis === 'NS') {
    if (state === 'NS_GREEN') return 'GREEN';
    if (state === 'NS_AMBER') return 'AMBER';
    return 'RED';
  }
  if (state === 'EW_GREEN') return 'GREEN';
  if (state === 'EW_AMBER') return 'AMBER';
  return 'RED';
}

export function getPedSignal(state: IntersectionPhaseState): PedestrianSignal {
  if (state === 'PED_WALK') return 'WALK';
  if (state === 'PED_CLEAR') return 'CLEAR';
  return 'DONT_WALK';
}

function round1(n: number): number {
  return Number(n.toFixed(1));
}

function pushDecision(state: ControllerState, decision: ControllerDecision) {
  state.lastDecision = decision;
  state.decisionLog.unshift(decision);
  if (state.decisionLog.length > 16) {
    state.decisionLog.length = 16;
  }
}

function updateAxisTimers(state: ControllerState, dt: number) {
  const ns = getSignalForAxis(state.phaseState, 'NS');
  const ew = getSignalForAxis(state.phaseState, 'EW');
  const ped = getPedSignal(state.phaseState);

  if (ns === 'GREEN') state.timeSinceGreenNS = 0;
  else state.timeSinceGreenNS += dt;

  if (ew === 'GREEN') state.timeSinceGreenEW = 0;
  else state.timeSinceGreenEW += dt;

  if (ped === 'WALK') state.timeSincePedWalk = 0;
  else state.timeSincePedWalk += dt;
}

/**
 * Computes transparent weighted traffic-demand scores for North-South, East-West,
 * and Pedestrian phases based strictly on live approach metrics.
 */
export function computeDemandScores(
  state: ControllerState,
  input: SignalUpdateInput,
  cfg: SignalTimingConfig,
): { NS: AxisDemandScore; EW: AxisDemandScore; PED: AxisDemandScore } {
  const buildAxis = (
    target: 'NS' | 'EW',
    dirs: readonly [CardinalDir, CardinalDir],
    timeSinceGreen: number,
  ): AxisDemandScore => {
    const a = input.approachMetrics[dirs[0]];
    const b = input.approachMetrics[dirs[1]];
    const queueCount = a.queueLength + b.queueLength;
    const totalVeh = a.totalVehicles + b.totalVehicles;
    const arrivalRatePerMin = a.arrivalRatePerMin + b.arrivalRatePerMin;
    const density = (a.density + b.density) * 0.5;
    const maxWaitSec = Math.max(a.maxWaitSec, b.maxWaitSec);
    const avgWaitSec =
      totalVeh > 0
        ? (a.avgWaitSec * a.totalVehicles + b.avgWaitSec * b.totalVehicles) / totalVeh
        : 0;
    const pedWaiting = a.pedestrianWaiting + b.pedestrianWaiting;
    const linkDensity = Math.max(a.downstreamLinkDensity, b.downstreamLinkDensity);

    const queueTerm = queueCount * cfg.wQueue;
    const waitTerm = avgWaitSec * cfg.wWait;
    const arrivalTerm = arrivalRatePerMin * cfg.wArrival;
    const densityTerm = density * 10 * cfg.wDensity;

    // Anti-starvation fairness bonus grows once an axis waits past threshold with waiting vehicles.
    // Note: uses axis red elapsed time (timeSinceGreen) so recently-discharged approaches don't falsely spike.
    const starvationTriggered =
      totalVeh > 0 && timeSinceGreen >= cfg.starvationThresholdSec;
    const fairnessBonus = starvationTriggered
      ? 12 + Math.min(20, (timeSinceGreen - cfg.starvationThresholdSec) * 0.8)
      : totalVeh > 0 && timeSinceGreen > cfg.starvationThresholdSec * 0.78
        ? (timeSinceGreen - cfg.starvationThresholdSec * 0.78) * 0.25
        : 0;

    // Connected-intersection spillback penalty: gently discourage feeding a nearly full link road
    const downstreamPenalty =
      linkDensity > 0.68 ? ((linkDensity - 0.68) / 0.32) * cfg.wDownstreamPenalty : 0;

    const totalScore = Math.max(
      0,
      queueTerm + waitTerm + arrivalTerm + densityTerm + fairnessBonus - downstreamPenalty,
    );

    return {
      target,
      queueCount,
      avgWaitSec: round1(avgWaitSec),
      maxWaitSec: round1(maxWaitSec),
      arrivalRatePerMin: round1(arrivalRatePerMin),
      density: Number(density.toFixed(2)),
      pedWaiting,
      queueTerm: round1(queueTerm),
      waitTerm: round1(waitTerm),
      arrivalTerm: round1(arrivalTerm),
      densityTerm: round1(densityTerm),
      fairnessBonus: round1(fairnessBonus),
      downstreamPenalty: round1(downstreamPenalty),
      totalScore: round1(totalScore),
      starvationTriggered,
    };
  };

  const pedWaitTerm = input.waitingPedestrians > 0 ? input.maxPedWaitSec * cfg.wPedWait : 0;
  const pedCountTerm = input.waitingPedestrians * cfg.wPedCount;
  const pedStarving = input.waitingPedestrians > 0 && input.maxPedWaitSec >= 32;
  const pedFairness = pedStarving ? 14 : 0;

  return {
    NS: buildAxis('NS', ['N', 'S'], state.timeSinceGreenNS),
    EW: buildAxis('EW', ['E', 'W'], state.timeSinceGreenEW),
    PED: {
      target: 'PED',
      queueCount: 0,
      avgWaitSec: round1(input.maxPedWaitSec),
      maxWaitSec: round1(input.maxPedWaitSec),
      arrivalRatePerMin: 0,
      density: 0,
      pedWaiting: input.waitingPedestrians,
      queueTerm: round1(pedCountTerm),
      waitTerm: round1(pedWaitTerm),
      arrivalTerm: 0,
      densityTerm: 0,
      fairnessBonus: round1(pedFairness),
      downstreamPenalty: 0,
      totalScore: round1(pedCountTerm + pedWaitTerm + pedFairness),
      starvationTriggered: pedStarving,
    },
  };
}

function dominantApproachLabel(
  input: SignalUpdateInput,
  axis: 'NS' | 'EW',
): string {
  const [d1, d2]: [CardinalDir, CardinalDir] = axis === 'NS' ? ['N', 'S'] : ['E', 'W'];
  const m1 = input.approachMetrics[d1];
  const m2 = input.approachMetrics[d2];
  const names: Record<CardinalDir, string> = {
    N: 'North',
    S: 'South',
    E: 'East',
    W: 'West',
  };
  if (m1.queueLength === m2.queueLength) {
    return axis === 'NS' ? 'North-South' : 'East-West';
  }
  return m1.queueLength > m2.queueLength
    ? `${names[d1]} (${axis})`
    : `${names[d2]} (${axis})`;
}

// ---------------------------------------------------------------------------
// 1. Conventional Fixed-Time Baseline Controller
// ---------------------------------------------------------------------------

export class FixedTimeSignalController implements SignalControllerStrategy {
  public readonly mode: SignalControlMode = 'fixed';
  public readonly label = 'Fixed-Time Baseline';
  public config: SignalTimingConfig;

  constructor(partial: Partial<SignalTimingConfig> = {}) {
    this.config = sanitizeSignalConfig(partial);
  }

  public createInitialState(id: IntersectionId): ControllerState {
    const startPhase: IntersectionPhaseState = id === 'INT_A' ? 'NS_GREEN' : 'EW_GREEN';
    const dur = id === 'INT_A' ? this.config.fixedNsGreenSec : this.config.fixedEwGreenSec;
    return {
      id,
      phaseState: startPhase,
      phaseElapsed: 0,
      phaseTargetDuration: dur,
      safetyHoldActive: false,
      evalCooldown: 0,
      timeSinceGreenNS: id === 'INT_A' ? 0 : 12,
      timeSinceGreenEW: id === 'INT_B' ? 0 : 12,
      timeSincePedWalk: 0,
      extensionsCount: 0,
      lastDecision: null,
      decisionLog: [],
    };
  }

  public update(state: ControllerState, input: SignalUpdateInput, dt: number): void {
    state.phaseElapsed += dt;
    updateAxisTimers(state, dt);
    state.safetyHoldActive = false;

    if (state.phaseElapsed < state.phaseTargetDuration) {
      return;
    }

    const prev = state.phaseState;
    const scores = computeDemandScores(state, input, this.config);
    const cfg = this.config;

    const record = (next: IntersectionPhaseState, duration: number, reason: string, extraConstraints: string[] = []) => {
      state.phaseState = next;
      state.phaseElapsed = 0;
      state.phaseTargetDuration = duration;
      pushDecision(state, {
        intersectionId: state.id,
        controllerType: 'fixed',
        simTimeSec: round1(input.simTimeSec),
        selectedPhase: next,
        previousPhase: prev,
        durationSec: duration,
        reason,
        scores,
        constraintsApplied: [`FIXED_CYCLE`, `AMBER=${cfg.amberSec}s`, `ALL_RED=${cfg.allRedSec}s`, `PED_MIN=${cfg.minPedWalkSec}s`, ...extraConstraints],
      });
    };

    switch (prev) {
      case 'NS_GREEN':
        record('NS_AMBER', cfg.amberSec, 'Fixed-time schedule ended North-South green; entering mandatory yellow clearance.');
        break;
      case 'NS_AMBER':
        record('ALL_RED_TO_EW', cfg.allRedSec, 'All-red clearance before switching from North-South to East-West.');
        break;
      case 'ALL_RED_TO_EW':
        if (input.crossingPedestrians > 0 || input.inBoxVehicles > 0) {
          state.safetyHoldActive = true;
          return;
        }
        record('EW_GREEN', cfg.fixedEwGreenSec, `Fixed-time cycle selected East-West green for ${cfg.fixedEwGreenSec}s regardless of live demand.`);
        break;
      case 'EW_GREEN':
        record('EW_AMBER', cfg.amberSec, 'Fixed-time schedule ended East-West green; entering mandatory yellow clearance.');
        break;
      case 'EW_AMBER':
        record('ALL_RED_TO_PED', cfg.allRedSec, 'All-red clearance after East-West phase before evaluating pedestrian crossing.');
        break;
      case 'ALL_RED_TO_PED':
        if (input.inBoxVehicles > 0 || input.crossingPedestrians > 0) {
          state.safetyHoldActive = true;
          return;
        }
        if (input.waitingPedestrians > 0) {
          record(
            'PED_WALK',
            cfg.minPedWalkSec,
            `Fixed-time pedestrian phase activated for ${cfg.minPedWalkSec}s (${input.waitingPedestrians} waiting). All vehicle signals locked RED.`,
            ['NO_CONFLICT'],
          );
        } else {
          record('NS_GREEN', cfg.fixedNsGreenSec, `No pedestrians waiting; fixed-time cycle returned to North-South green (${cfg.fixedNsGreenSec}s).`);
        }
        break;
      case 'PED_WALK':
        record('PED_CLEAR', cfg.pedClearSec, `Pedestrian walk ended; ${cfg.pedClearSec}s clearance active so crosswalks empty safely.`);
        break;
      case 'PED_CLEAR':
        record('ALL_RED_TO_NS', cfg.allRedSec, 'All-red safety buffer after pedestrian clearance.');
        break;
      case 'ALL_RED_TO_NS':
        if (input.crossingPedestrians > 0) {
          state.safetyHoldActive = true;
          return;
        }
        record('NS_GREEN', cfg.fixedNsGreenSec, `Fixed-time cycle selected North-South green for ${cfg.fixedNsGreenSec}s regardless of live demand.`);
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Dynamic Demand-Weighted Adaptive Controller (Explainable, No External AI)
// ---------------------------------------------------------------------------

export class AdaptiveSignalController implements SignalControllerStrategy {
  public readonly mode: SignalControlMode = 'adaptive';
  public readonly label = 'Adaptive Demand-Weighted';
  public config: SignalTimingConfig;

  constructor(partial: Partial<SignalTimingConfig> = {}) {
    this.config = sanitizeSignalConfig(partial);
  }

  public createInitialState(id: IntersectionId): ControllerState {
    const startPhase: IntersectionPhaseState = id === 'INT_A' ? 'NS_GREEN' : 'EW_GREEN';
    return {
      id,
      phaseState: startPhase,
      phaseElapsed: 0,
      phaseTargetDuration: this.config.minGreenSec + 2,
      safetyHoldActive: false,
      evalCooldown: 1.0,
      timeSinceGreenNS: id === 'INT_A' ? 0 : 14,
      timeSinceGreenEW: id === 'INT_B' ? 0 : 14,
      timeSincePedWalk: 0,
      extensionsCount: 0,
      lastDecision: null,
      decisionLog: [],
    };
  }

  public update(state: ControllerState, input: SignalUpdateInput, dt: number): void {
    state.phaseElapsed += dt;
    state.evalCooldown = Math.max(0, state.evalCooldown - dt);
    updateAxisTimers(state, dt);
    state.safetyHoldActive = false;

    const cfg = this.config;
    const prev = state.phaseState;
    const scores = computeDemandScores(state, input, cfg);

    const record = (
      next: IntersectionPhaseState,
      duration: number,
      reason: string,
      extraConstraints: string[] = [],
    ) => {
      state.phaseState = next;
      state.phaseElapsed = 0;
      state.phaseTargetDuration = duration;
      state.evalCooldown = 1.0;
      state.extensionsCount = 0;
      pushDecision(state, {
        intersectionId: state.id,
        controllerType: 'adaptive',
        simTimeSec: round1(input.simTimeSec),
        selectedPhase: next,
        previousPhase: prev,
        durationSec: round1(duration),
        reason,
        scores,
        constraintsApplied: [
          `MIN_GREEN=${cfg.minGreenSec}s`,
          `MAX_GREEN=${cfg.maxGreenSec}s`,
          `AMBER=${cfg.amberSec}s`,
          `PED_MIN=${cfg.minPedWalkSec}s`,
          'NO_CONFLICT',
          ...extraConstraints,
        ],
      });
    };

    // Active green phase evaluation (dynamic extension vs switching with hysteresis)
    if (prev === 'NS_GREEN' || prev === 'EW_GREEN') {
      const activeAxis: 'NS' | 'EW' = prev === 'NS_GREEN' ? 'NS' : 'EW';
      const otherAxis: 'NS' | 'EW' = activeAxis === 'NS' ? 'EW' : 'NS';
      const activeScore = scores[activeAxis];
      const otherScore = scores[otherAxis];
      const pedScore = scores.PED;
      const amberNext: IntersectionPhaseState = activeAxis === 'NS' ? 'NS_AMBER' : 'EW_AMBER';

      // Constraint 0: Safe Emergency Vehicle Priority (only after minimum 5s safe green; NEVER skips yellow/all-red!)
      if (input.emergencyAxis && input.emergencyAxis !== activeAxis) {
        if (state.phaseElapsed >= Math.min(5, cfg.minGreenSec)) {
          record(
            amberNext,
            cfg.amberSec,
            `Emergency vehicle approaching ${input.emergencyAxis}; ending ${activeAxis} green via mandatory yellow and all-red clearance.`,
            ['EMERGENCY_PRIORITY', 'SAFE_CLEARANCE'],
          );
          return;
        }
      }
      if (input.emergencyAxis === activeAxis) {
        // Hold active green safely until emergency vehicle clears intersection box
        state.phaseTargetDuration = Math.max(state.phaseTargetDuration, state.phaseElapsed + 3);
        return;
      }

      // Constraint 1: NEVER switch before minimum green duration
      if (state.phaseElapsed < cfg.minGreenSec) {
        return;
      }

      // Constraint 2: ALWAYS yield once maximum green duration reached
      if (state.phaseElapsed >= cfg.maxGreenSec) {
        record(
          amberNext,
          cfg.amberSec,
          `${activeAxis} reached maximum green (${cfg.maxGreenSec}s); switching to yellow to bound cross-street and pedestrian wait.`,
          ['MAX_GREEN_CAP'],
        );
        return;
      }

      // Evaluate extension vs switch every 1.0s to prevent rapid oscillation
      if (state.evalCooldown > 0 && state.phaseElapsed < state.phaseTargetDuration) {
        return;
      }
      state.evalCooldown = 1.0;

      const activeEmpty = activeScore.queueCount === 0 && activeScore.density < 0.08;
      const pedUrgent =
        input.waitingPedestrians > 0 &&
        (Boolean(input.pedRequestActive) ||
          input.maxPedWaitSec >= 48 ||
          (input.waitingPedestrians >= 7 && input.maxPedWaitSec >= 38 && activeScore.queueCount < 8));
      const otherStarving = otherScore.starvationTriggered;
      const otherClearlyHigher =
        otherScore.totalScore > Math.max(8, activeScore.totalScore * cfg.switchHysteresis) &&
        state.phaseElapsed >= Math.min(cfg.maxGreenSec, cfg.minGreenSec + 3);

      if (pedUrgent) {
        record(
          amberNext,
          cfg.amberSec,
          input.pedRequestActive
            ? `Pedestrian crossing request received (${input.waitingPedestrians} waiting); ending ${activeAxis} green safely via yellow and all-red.`
            : `Ending ${activeAxis} green at ${round1(state.phaseElapsed)}s to serve ${input.waitingPedestrians} waiting pedestrians (max wait ${round1(input.maxPedWaitSec)}s).`,
          [input.pedRequestActive ? 'PED_REQUEST' : 'PED_PRIORITY'],
        );
        return;
      }

      if (otherStarving) {
        record(
          amberNext,
          cfg.amberSec,
          `Ending ${activeAxis} green at ${round1(state.phaseElapsed)}s to prevent starvation on ${otherAxis} (waited ${round1(otherAxis === 'NS' ? state.timeSinceGreenNS : state.timeSinceGreenEW)}s).`,
          ['ANTI_STARVATION'],
        );
        return;
      }

      if (activeEmpty && (otherScore.totalScore > 1.5 || input.waitingPedestrians > 0)) {
        record(
          amberNext,
          cfg.amberSec,
          `${activeAxis} queue cleared (${activeScore.density.toFixed(2)} density); yielding early after ${round1(state.phaseElapsed)}s minimum green.`,
          ['QUEUE_CLEARED'],
        );
        return;
      }

      if (otherClearlyHigher) {
        record(
          amberNext,
          cfg.amberSec,
          `Switching from ${activeAxis} (score ${activeScore.totalScore}) because ${otherAxis} demand (${otherScore.totalScore}) exceeds hysteresis threshold (${cfg.switchHysteresis}x).`,
          [`HYSTERESIS=${cfg.switchHysteresis}x`],
        );
        return;
      }

      // Keep unused reference clean without altering demand model
      void pedScore;

      // Otherwise extend green in smooth 3s increments up to maxGreenSec
      if (state.phaseElapsed >= state.phaseTargetDuration - 0.1) {
        const nextTarget = Math.min(cfg.maxGreenSec, state.phaseElapsed + 3);
        state.phaseTargetDuration = nextTarget;
        state.extensionsCount += 1;
        pushDecision(state, {
          intersectionId: state.id,
          controllerType: 'adaptive',
          simTimeSec: round1(input.simTimeSec),
          selectedPhase: prev,
          previousPhase: prev,
          durationSec: round1(nextTarget),
          reason: `Extended ${activeAxis} green to ${round1(nextTarget)}s (max ${cfg.maxGreenSec}s): active queue ${activeScore.queueCount} veh, score ${activeScore.totalScore} vs ${otherAxis} ${otherScore.totalScore}.`,
          scores,
          constraintsApplied: [`MIN_GREEN=${cfg.minGreenSec}s`, `MAX_GREEN=${cfg.maxGreenSec}s`, 'EXTEND_ACTIVE'],
        });
      }
      return;
    }

    // Non-green transition states wait strictly for their mandatory clearance durations
    if (state.phaseElapsed < state.phaseTargetDuration) {
      return;
    }

    if (prev === 'NS_AMBER') {
      record('ALL_RED_TO_EW', cfg.allRedSec, 'Mandatory all-red clearance after North-South yellow before selecting next eligible movement.');
      return;
    }

    if (prev === 'EW_AMBER') {
      record('ALL_RED_TO_PED', cfg.allRedSec, 'Mandatory all-red clearance after East-West yellow before selecting next eligible movement.');
      return;
    }

    if (prev === 'PED_WALK') {
      record('PED_CLEAR', cfg.pedClearSec, `Minimum pedestrian walk (${cfg.minPedWalkSec}s) complete; starting ${cfg.pedClearSec}s clearance interval.`);
      return;
    }

    if (prev === 'PED_CLEAR') {
      record('ALL_RED_TO_NS', cfg.allRedSec, 'Mandatory all-red buffer after pedestrian clearance before releasing vehicles.');
      return;
    }

    // ALL_RED selection points: enforce hard safety hold first!
    if (input.crossingPedestrians > 0 || input.inBoxVehicles > 0) {
      state.safetyHoldActive = true;
      return;
    }

    // Priority 1 (after box & crosswalks are completely clear): Approaching emergency vehicle
    if (input.emergencyAxis) {
      const nextPhase: IntersectionPhaseState =
        input.emergencyAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN';
      record(
        nextPhase,
        Math.max(cfg.minGreenSec, 12),
        `Emergency vehicle corridor granted on ${input.emergencyAxis} after verifying zero crossing pedestrians and an empty intersection box.`,
        ['EMERGENCY_PRIORITY', 'PED_SAFETY_VERIFIED'],
      );
      return;
    }

    // Check pedestrian crossing eligibility at normal cycle boundary (ALL_RED_TO_PED),
    // explicit pedestrian crossing request, or max wait threshold — never override safety interlocks.
    const canServePed =
      input.waitingPedestrians > 0 &&
      (Boolean(input.pedRequestActive) || prev !== 'ALL_RED_TO_NS');
    const pedShouldGo =
      canServePed &&
      (Boolean(input.pedRequestActive) ||
        input.maxPedWaitSec >= 42 ||
        (prev === 'ALL_RED_TO_PED' && state.timeSincePedWalk >= 32));

    if (pedShouldGo) {
      const pedDur = cfg.minPedWalkSec;
      record(
        'PED_WALK',
        pedDur,
        input.pedRequestActive
          ? `Manual pedestrian crossing request served for ${pedDur}s (${input.waitingPedestrians} waiting). All vehicle signals locked RED.`
          : `Pedestrian phase selected for ${pedDur}s (${input.waitingPedestrians} waiting, max wait ${round1(input.maxPedWaitSec)}s, score ${scores.PED.totalScore}). All vehicle signals locked RED.`,
        ['PED_SAFETY_LOCK', ...(input.pedRequestActive ? ['PED_REQUEST'] : [])],
      );
      return;
    }

    // Choose highest-demand eligible vehicle axis (with anti-starvation priority)
    let chosenAxis: 'NS' | 'EW';
    let rationale: string;
    const extraTags: string[] = [];

    if (scores.NS.starvationTriggered && !scores.EW.starvationTriggered) {
      chosenAxis = 'NS';
      extraTags.push('ANTI_STARVATION');
      rationale = `${dominantApproachLabel(input, 'NS')} selected to prevent starvation (waited ${round1(state.timeSinceGreenNS)}s vs threshold ${cfg.starvationThresholdSec}s).`;
    } else if (scores.EW.starvationTriggered && !scores.NS.starvationTriggered) {
      chosenAxis = 'EW';
      extraTags.push('ANTI_STARVATION');
      rationale = `${dominantApproachLabel(input, 'EW')} selected to prevent starvation (waited ${round1(state.timeSinceGreenEW)}s vs threshold ${cfg.starvationThresholdSec}s).`;
    } else if (scores.NS.totalScore > scores.EW.totalScore) {
      chosenAxis = 'NS';
      const linkNote =
        scores.EW.downstreamPenalty > 0
          ? `; E/W penalized -${scores.EW.downstreamPenalty} due to congested connecting link`
          : '';
      rationale = `${dominantApproachLabel(input, 'NS')} selected because its weighted queue demand (${scores.NS.queueCount} veh) and average wait (${scores.NS.avgWaitSec}s) are highest (score ${scores.NS.totalScore} vs E/W ${scores.EW.totalScore}${linkNote}).`;
    } else if (scores.EW.totalScore > scores.NS.totalScore) {
      chosenAxis = 'EW';
      const linkNote =
        scores.NS.downstreamPenalty > 0
          ? `; N/S penalized -${scores.NS.downstreamPenalty} due to congested connecting link`
          : '';
      rationale = `${dominantApproachLabel(input, 'EW')} selected because its weighted queue demand (${scores.EW.queueCount} veh) and average wait (${scores.EW.avgWaitSec}s) are highest (score ${scores.EW.totalScore} vs N/S ${scores.NS.totalScore}${linkNote}).`;
    } else {
      // Exact tie: alternate to whichever axis waited longer
      chosenAxis = state.timeSinceGreenNS >= state.timeSinceGreenEW ? 'NS' : 'EW';
      rationale = `Balanced demand (${scores.NS.totalScore} vs ${scores.EW.totalScore}); selecting ${chosenAxis} because it waited longer (${round1(Math.max(state.timeSinceGreenNS, state.timeSinceGreenEW))}s).`;
    }

    const chosenScore = scores[chosenAxis];
    const initialTarget = Math.max(
      cfg.minGreenSec,
      Math.min(cfg.maxGreenSec, Math.round(cfg.minGreenSec + chosenScore.totalScore * 0.4)),
    );
    const nextPhase: IntersectionPhaseState = chosenAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN';

    record(nextPhase, initialTarget, `${rationale} Subject to pedestrian and phase safety constraints.`, extraTags);
  }
}
