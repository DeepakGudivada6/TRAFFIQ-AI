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

export interface ApproachVehicleTypeBreakdown {
  Car: number;
  Motorcycle: number;
  Bus: number;
  Truck: number;
  Emergency: number;
}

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
  /** Weighted Passenger Car Unit (PCU) equivalent of waiting vehicles on this approach. */
  pcuEquivalent?: number;
  /** Live counts by vehicle class on this approach (including upstream backlog). */
  vehicleTypes?: ApproachVehicleTypeBreakdown;
  /** Per-approach demand score computed by the adaptive model. */
  demandScore?: number;
  /** Estimated vehicles per second that can safely discharge from this approach (2 lanes). */
  dischargeRateVehPerSec?: number;
  /** Pending vehicles held upstream just outside the visible road length. */
  backlogCount?: number;
}

export interface AxisDemandScore {
  target: 'NS' | 'EW' | 'PED';
  queueCount: number;
  pcuEquivalent: number;
  avgWaitSec: number;
  maxWaitSec: number;
  arrivalRatePerMin: number;
  density: number;
  pedWaiting: number;
  queueTerm: number;
  waitTerm: number;
  arrivalTerm: number;
  densityTerm: number;
  vehicleTypeTerm: number;
  fairnessBonus: number;
  downstreamPenalty: number;
  emergencyBonus: number;
  totalScore: number;
  starvationTriggered: boolean;
  estimatedClearableVeh: number;
  calculatedGreenSec: number;
}

export interface ControllerDecision {
  intersectionId: IntersectionId;
  controllerType: SignalControlMode;
  simTimeSec: number;
  selectedPhase: IntersectionPhaseState;
  previousPhase: IntersectionPhaseState;
  durationSec: number;
  estimatedClearableVehicles: number;
  reason: string;
  scores: {
    NS: AxisDemandScore;
    EW: AxisDemandScore;
    PED: AxisDemandScore;
  };
  approachScores: Record<CardinalDir, number>;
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
  /** Number of completed full signal cycles (NS->EW or EW->NS). */
  completedCycles: number;
  /** Total green/walk seconds served per axis. */
  greenTimeSecByAxis: { NS: number; EW: number; PED: number };
  /** Total green seconds served per cardinal approach. */
  greenTimeSecByApproach: Record<CardinalDir, number>;
  /** Tracks which vehicle axis was most recently granted green for cycle accounting. */
  lastServedAxis: 'NS' | 'EW';
  /** Number of consecutive opposing phases served while waiting with queue. */
  nsSkippedCycles: number;
  ewSkippedCycles: number;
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
  /** Configurable pedestrian walking speed (m/s) used to compute safe crossing time. */
  pedWalkSpeedMps: number;
  /** Crosswalk length (m) used with pedWalkSpeedMps to compute clearance time. */
  crosswalkLengthMeters: number;
  starvationThresholdSec: number;
  switchHysteresis: number; // e.g. 1.25 => opposing score must beat active by 25%
  // Transparent demand weights (explainable linear scoring model)
  wQueue: number;
  wWait: number;
  wArrival: number;
  wDensity: number;
  wVehicleType: number;
  wPedCount: number;
  wPedWait: number;
  wDownstreamPenalty: number;
  /** Base saturation discharge rate per lane (veh/sec) for passenger cars. */
  baseSaturationFlowPerLaneVehPerSec: number;
  /** Startup lost time per green phase (sec). */
  startupLostTimeSec: number;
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

export const VEHICLE_PCU_WEIGHTS: Record<keyof ApproachVehicleTypeBreakdown, number> = {
  Motorcycle: 0.5,
  Car: 1.0,
  Bus: 2.2,
  Truck: 2.0,
  Emergency: 3.0,
};

export const DEFAULT_SIGNAL_TIMING_CONFIG: SignalTimingConfig = {
  fixedNsGreenSec: 14,
  fixedEwGreenSec: 14,
  minGreenSec: 9,
  maxGreenSec: 30,
  amberSec: 3,
  allRedSec: 2,
  minPedWalkSec: HARD_MIN_PED_WALK_SEC,
  pedClearSec: HARD_MIN_PED_CLEAR_SEC,
  pedWalkSpeedMps: 1.35,
  crosswalkLengthMeters: 20.6,
  starvationThresholdSec: 50,
  switchHysteresis: 1.38,
  wQueue: 3.0,
  wWait: 0.35,
  wArrival: 0.25,
  wDensity: 1.8,
  wVehicleType: 0.9,
  wPedCount: 2.6,
  wPedWait: 0.22,
  wDownstreamPenalty: 4.0,
  baseSaturationFlowPerLaneVehPerSec: 0.52, // ~1870 veh/hr/lane nominal car discharge
  startupLostTimeSec: 2.2,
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
  merged.pedWalkSpeedMps = Math.max(0.8, Math.min(2.2, merged.pedWalkSpeedMps));
  merged.crosswalkLengthMeters = Math.max(10, merged.crosswalkLengthMeters);
  merged.starvationThresholdSec = Math.max(merged.maxGreenSec, merged.starvationThresholdSec);
  merged.switchHysteresis = Math.max(1.0, merged.switchHysteresis);
  merged.baseSaturationFlowPerLaneVehPerSec = Math.max(0.25, merged.baseSaturationFlowPerLaneVehPerSec);
  merged.startupLostTimeSec = Math.max(0.5, merged.startupLostTimeSec);
  return merged;
}

/** Computes minimum safe pedestrian walk time based on crosswalk width & walking speed. */
export function computePedWalkDuration(
  cfg: SignalTimingConfig,
  waitingPedestrians = 0,
): number {
  const walkCrossSec = cfg.crosswalkLengthMeters / Math.max(0.8, cfg.pedWalkSpeedMps);
  // Allow extra startup buffer if a large group is waiting on the curb
  const groupBuffer = Math.min(4, Math.max(0, waitingPedestrians - 4) * 0.45);
  return Math.max(cfg.minPedWalkSec, Math.round(Math.min(24, walkCrossSec * 0.72 + groupBuffer)));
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

  if (ns === 'GREEN') {
    state.timeSinceGreenNS = 0;
    state.greenTimeSecByAxis.NS += dt;
    state.greenTimeSecByApproach.N += dt;
    state.greenTimeSecByApproach.S += dt;
  } else {
    state.timeSinceGreenNS += dt;
  }

  if (ew === 'GREEN') {
    state.timeSinceGreenEW = 0;
    state.greenTimeSecByAxis.EW += dt;
    state.greenTimeSecByApproach.E += dt;
    state.greenTimeSecByApproach.W += dt;
  } else {
    state.timeSinceGreenEW += dt;
  }

  if (ped === 'WALK') {
    state.timeSincePedWalk = 0;
    state.greenTimeSecByAxis.PED += dt;
  } else {
    state.timeSincePedWalk += dt;
  }
}

function recordCycleTransition(state: ControllerState, nextPhase: IntersectionPhaseState) {
  if (nextPhase === 'NS_GREEN' && state.lastServedAxis === 'EW') {
    state.completedCycles += 1;
    state.lastServedAxis = 'NS';
    state.nsSkippedCycles = 0;
  } else if (nextPhase === 'EW_GREEN' && state.lastServedAxis === 'NS') {
    state.lastServedAxis = 'EW';
    state.ewSkippedCycles = 0;
  }
}

/** Calculates per-approach weighted demand score using queue, PCU vehicle types, wait, arrival, and density. */
export function computeSingleApproachScore(
  m: ApproachMetrics,
  cfg: SignalTimingConfig,
): number {
  const pcu = m.pcuEquivalent ?? m.queueLength;
  const queueTerm = Math.max(m.queueLength, m.totalVehicles * 0.8) * cfg.wQueue;
  const waitTerm = m.avgWaitSec * cfg.wWait;
  const arrivalTerm = m.arrivalRatePerMin * cfg.wArrival;
  const densityTerm = m.density * 10 * cfg.wDensity;
  const vehicleTypeTerm = Math.max(0, pcu - m.queueLength) * cfg.wVehicleType;
  const penalty =
    m.downstreamLinkDensity > 0.68
      ? ((m.downstreamLinkDensity - 0.68) / 0.32) * cfg.wDownstreamPenalty
      : 0;
  return round1(Math.max(0, queueTerm + waitTerm + arrivalTerm + densityTerm + vehicleTypeTerm - penalty));
}

/**
 * Computes effective discharge capacity (vehicles/sec) for a 2-lane approach
 * adjusted by actual vehicle class mix (motorcycles pass faster; buses/trucks slower).
 */
export function estimateApproachDischargeRate(
  m: ApproachMetrics,
  cfg: SignalTimingConfig,
): number {
  const baseTwoLane = cfg.baseSaturationFlowPerLaneVehPerSec * 2;
  const totalVeh = Math.max(1, m.totalVehicles);
  const pcu = m.pcuEquivalent ?? totalVeh;
  const avgPcuFactor = Math.max(0.65, Math.min(2.2, pcu / totalVeh));
  return Number((baseTwoLane / avgPcuFactor).toFixed(2));
}

/**
 * Dynamically calculates an appropriate green duration from actual demand,
 * queue size, arrival rate, vehicle discharge capacity, and configurable min/max bounds.
 * Does NOT assume the entire queue always clears — accounts for passable vehicles during green.
 */
export function computeDynamicGreenDuration(
  axisScore: AxisDemandScore,
  dominantApproach: ApproachMetrics,
  cfg: SignalTimingConfig,
): { greenSec: number; estimatedClearableVeh: number } {
  const dischargeRate =
    dominantApproach.dischargeRateVehPerSec ?? estimateApproachDischargeRate(dominantApproach, cfg);
  const arrivalRatePerSec = dominantApproach.arrivalRatePerMin / 60;
  // Account for vehicles arriving while the queue discharges (net clearance rate)
  const netRate = Math.max(0.22, dischargeRate - Math.min(dischargeRate * 0.45, arrivalRatePerSec));

  const effectiveQueue = Math.max(
    dominantApproach.queueLength,
    dominantApproach.totalVehicles * 0.85,
  );
  // Estimate green needed to clear the critical (heavier) approach of the axis
  const physicalClearSec =
    effectiveQueue > 0 ? cfg.startupLostTimeSec + effectiveQueue / netRate : cfg.minGreenSec;
  // Blend physical clearance time with demand/wait pressure so opposing low-demand approaches stay short
  const pressureAdjust = Math.min(8, axisScore.avgWaitSec * 0.12) + (axisScore.starvationTriggered ? 3 : 0);
  const rawGreen = physicalClearSec * 0.78 + Math.min(6, axisScore.totalScore * 0.05) + pressureAdjust * 0.35;

  const greenSec = Math.max(
    cfg.minGreenSec,
    Math.min(cfg.maxGreenSec, Math.round(rawGreen)),
  );

  // Estimate how many vehicles can actually pass safely during this green phase
  const effectiveGreen = Math.max(0, greenSec - cfg.startupLostTimeSec);
  const maxPassable = Math.floor(effectiveGreen * dischargeRate);
  const estimatedClearableVeh = Math.min(
    Math.max(axisScore.queueCount, dominantApproach.totalVehicles),
    maxPassable,
  );

  return { greenSec, estimatedClearableVeh };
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
    const pcuA = a.pcuEquivalent ?? a.queueLength;
    const pcuB = b.pcuEquivalent ?? b.queueLength;
    const pcuEquivalent = pcuA + pcuB;
    const arrivalRatePerMin = a.arrivalRatePerMin + b.arrivalRatePerMin;
    const density = (a.density + b.density) * 0.5;
    const maxWaitSec = Math.max(a.maxWaitSec, b.maxWaitSec);
    const avgWaitSec =
      totalVeh > 0
        ? (a.avgWaitSec * a.totalVehicles + b.avgWaitSec * b.totalVehicles) / totalVeh
        : 0;
    const pedWaiting = a.pedestrianWaiting + b.pedestrianWaiting;
    const linkDensity = Math.max(a.downstreamLinkDensity, b.downstreamLinkDensity);

    // Use the heavier of waiting queue count or 80% of total approach vehicles (includes upstream backlog)
    const effectiveCount = Math.max(queueCount, totalVeh * 0.8);
    const queueTerm = effectiveCount * cfg.wQueue;
    const waitTerm = avgWaitSec * cfg.wWait;
    const arrivalTerm = arrivalRatePerMin * cfg.wArrival;
    const densityTerm = density * 10 * cfg.wDensity;
    const vehicleTypeTerm = Math.max(0, pcuEquivalent - queueCount) * cfg.wVehicleType;

    // Anti-starvation fairness bonus grows once an axis waits past threshold with waiting vehicles.
    const starvationTriggered =
      totalVeh > 0 && timeSinceGreen >= cfg.starvationThresholdSec;
    const fairnessBonus = starvationTriggered
      ? 14 + Math.min(24, (timeSinceGreen - cfg.starvationThresholdSec) * 0.9)
      : totalVeh > 0 && timeSinceGreen > cfg.starvationThresholdSec * 0.72
        ? (timeSinceGreen - cfg.starvationThresholdSec * 0.72) * 0.3
        : 0;

    // Connected-intersection spillback penalty: gently discourage feeding a nearly full link road
    const downstreamPenalty =
      linkDensity > 0.68 ? ((linkDensity - 0.68) / 0.32) * cfg.wDownstreamPenalty : 0;

    const emergencyBonus = input.emergencyAxis === target ? 100 : 0;

    const totalScore = Math.max(
      0,
      queueTerm +
        waitTerm +
        arrivalTerm +
        densityTerm +
        vehicleTypeTerm +
        fairnessBonus +
        emergencyBonus -
        downstreamPenalty,
    );

    const dominant = a.totalVehicles >= b.totalVehicles ? a : b;
    const baseScore: AxisDemandScore = {
      target,
      queueCount,
      pcuEquivalent: round1(pcuEquivalent),
      avgWaitSec: round1(avgWaitSec),
      maxWaitSec: round1(maxWaitSec),
      arrivalRatePerMin: round1(arrivalRatePerMin),
      density: Number(density.toFixed(2)),
      pedWaiting,
      queueTerm: round1(queueTerm),
      waitTerm: round1(waitTerm),
      arrivalTerm: round1(arrivalTerm),
      densityTerm: round1(densityTerm),
      vehicleTypeTerm: round1(vehicleTypeTerm),
      fairnessBonus: round1(fairnessBonus),
      downstreamPenalty: round1(downstreamPenalty),
      emergencyBonus,
      totalScore: round1(totalScore),
      starvationTriggered,
      estimatedClearableVeh: 0,
      calculatedGreenSec: cfg.minGreenSec,
    };
    const { greenSec, estimatedClearableVeh } = computeDynamicGreenDuration(baseScore, dominant, cfg);
    baseScore.calculatedGreenSec = greenSec;
    baseScore.estimatedClearableVeh = estimatedClearableVeh;
    return baseScore;
  };

  const pedWaitTerm = input.waitingPedestrians > 0 ? input.maxPedWaitSec * cfg.wPedWait : 0;
  const pedCountTerm = input.waitingPedestrians * cfg.wPedCount;
  const pedStarving = input.waitingPedestrians > 0 && input.maxPedWaitSec >= 32;
  const pedFairness = pedStarving ? 14 : 0;
  const pedDur = computePedWalkDuration(cfg, input.waitingPedestrians);

  return {
    NS: buildAxis('NS', ['N', 'S'], state.timeSinceGreenNS),
    EW: buildAxis('EW', ['E', 'W'], state.timeSinceGreenEW),
    PED: {
      target: 'PED',
      queueCount: 0,
      pcuEquivalent: 0,
      avgWaitSec: round1(input.maxPedWaitSec),
      maxWaitSec: round1(input.maxPedWaitSec),
      arrivalRatePerMin: 0,
      density: 0,
      pedWaiting: input.waitingPedestrians,
      queueTerm: round1(pedCountTerm),
      waitTerm: round1(pedWaitTerm),
      arrivalTerm: 0,
      densityTerm: 0,
      vehicleTypeTerm: 0,
      fairnessBonus: round1(pedFairness),
      downstreamPenalty: 0,
      emergencyBonus: 0,
      totalScore: round1(pedCountTerm + pedWaitTerm + pedFairness),
      starvationTriggered: pedStarving,
      estimatedClearableVeh: input.waitingPedestrians,
      calculatedGreenSec: pedDur,
    },
  };
}

/** Computes per-approach demand map { N, S, E, W } for UI telemetry and logging. */
export function computeApproachScoreMap(
  input: SignalUpdateInput,
  cfg: SignalTimingConfig,
): Record<CardinalDir, number> {
  return {
    N: computeSingleApproachScore(input.approachMetrics.N, cfg),
    S: computeSingleApproachScore(input.approachMetrics.S, cfg),
    E: computeSingleApproachScore(input.approachMetrics.E, cfg),
    W: computeSingleApproachScore(input.approachMetrics.W, cfg),
  };
}

/** Predicts the next eligible phase that the controller will select after current clearance. */
export function predictNextPhase(
  state: ControllerState,
  input: SignalUpdateInput,
  cfg: SignalTimingConfig,
  mode: SignalControlMode,
): IntersectionPhaseState {
  if (mode === 'fixed') {
    switch (state.phaseState) {
      case 'NS_GREEN':
      case 'NS_AMBER':
      case 'ALL_RED_TO_EW':
        return 'EW_GREEN';
      case 'EW_GREEN':
      case 'EW_AMBER':
      case 'ALL_RED_TO_PED':
        return input.waitingPedestrians > 0 ? 'PED_WALK' : 'NS_GREEN';
      case 'PED_WALK':
      case 'PED_CLEAR':
      case 'ALL_RED_TO_NS':
        return 'NS_GREEN';
    }
  }
  if (input.emergencyAxis) {
    return input.emergencyAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN';
  }
  const scores = computeDemandScores(state, input, cfg);
  if (
    input.waitingPedestrians > 0 &&
    (Boolean(input.pedRequestActive) ||
      input.maxPedWaitSec >= 42 ||
      (state.timeSincePedWalk >= 32 && state.phaseState !== 'PED_WALK' && state.phaseState !== 'PED_CLEAR'))
  ) {
    return 'PED_WALK';
  }
  if (scores.NS.starvationTriggered && !scores.EW.starvationTriggered) return 'NS_GREEN';
  if (scores.EW.starvationTriggered && !scores.NS.starvationTriggered) return 'EW_GREEN';
  if (scores.NS.totalScore > scores.EW.totalScore) return 'NS_GREEN';
  if (scores.EW.totalScore > scores.NS.totalScore) return 'EW_GREEN';
  return state.timeSinceGreenNS >= state.timeSinceGreenEW ? 'NS_GREEN' : 'EW_GREEN';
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
      completedCycles: 0,
      greenTimeSecByAxis: { NS: 0, EW: 0, PED: 0 },
      greenTimeSecByApproach: { N: 0, S: 0, E: 0, W: 0 },
      lastServedAxis: id === 'INT_A' ? 'NS' : 'EW',
      nsSkippedCycles: 0,
      ewSkippedCycles: 0,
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
    const approachScores = computeApproachScoreMap(input, this.config);
    const cfg = this.config;

    const record = (next: IntersectionPhaseState, duration: number, reason: string, extraConstraints: string[] = []) => {
      recordCycleTransition(state, next);
      state.phaseState = next;
      state.phaseElapsed = 0;
      state.phaseTargetDuration = duration;
      const estClear =
        next === 'NS_GREEN'
          ? scores.NS.estimatedClearableVeh
          : next === 'EW_GREEN'
            ? scores.EW.estimatedClearableVeh
            : next === 'PED_WALK'
              ? input.waitingPedestrians
              : 0;
      pushDecision(state, {
        intersectionId: state.id,
        controllerType: 'fixed',
        simTimeSec: round1(input.simTimeSec),
        selectedPhase: next,
        previousPhase: prev,
        durationSec: duration,
        estimatedClearableVehicles: estClear,
        reason,
        scores,
        approachScores,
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
      completedCycles: 0,
      greenTimeSecByAxis: { NS: 0, EW: 0, PED: 0 },
      greenTimeSecByApproach: { N: 0, S: 0, E: 0, W: 0 },
      lastServedAxis: id === 'INT_A' ? 'NS' : 'EW',
      nsSkippedCycles: 0,
      ewSkippedCycles: 0,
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
    const approachScores = computeApproachScoreMap(input, cfg);

    const record = (
      next: IntersectionPhaseState,
      duration: number,
      reason: string,
      extraConstraints: string[] = [],
    ) => {
      recordCycleTransition(state, next);
      state.phaseState = next;
      state.phaseElapsed = 0;
      state.phaseTargetDuration = duration;
      state.evalCooldown = 1.0;
      state.extensionsCount = 0;
      const estClear =
        next === 'NS_GREEN'
          ? scores.NS.estimatedClearableVeh
          : next === 'EW_GREEN'
            ? scores.EW.estimatedClearableVeh
            : next === 'PED_WALK'
              ? input.waitingPedestrians
              : 0;
      pushDecision(state, {
        intersectionId: state.id,
        controllerType: 'adaptive',
        simTimeSec: round1(input.simTimeSec),
        selectedPhase: next,
        previousPhase: prev,
        durationSec: round1(duration),
        estimatedClearableVehicles: estClear,
        reason,
        scores,
        approachScores,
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
          estimatedClearableVehicles: activeScore.estimatedClearableVeh,
          reason: `Extended ${activeAxis} green to ${round1(nextTarget)}s (max ${cfg.maxGreenSec}s): active queue ${activeScore.queueCount} veh (~${activeScore.estimatedClearableVeh} passable), score ${activeScore.totalScore} vs ${otherAxis} ${otherScore.totalScore}.`,
          scores,
          approachScores,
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
      const pedDur = computePedWalkDuration(cfg, input.waitingPedestrians);
      record(
        'PED_WALK',
        pedDur,
        input.pedRequestActive
          ? `Manual pedestrian crossing request served for ${pedDur}s (${input.waitingPedestrians} waiting, walk speed ${cfg.pedWalkSpeedMps} m/s). All vehicle signals locked RED.`
          : `Pedestrian phase selected for ${pedDur}s (${input.waitingPedestrians} waiting, max wait ${round1(input.maxPedWaitSec)}s, score ${scores.PED.totalScore}). All vehicle signals locked RED.`,
        ['PED_SAFETY_LOCK', `WALK_SPEED=${cfg.pedWalkSpeedMps}mps`, ...(input.pedRequestActive ? ['PED_REQUEST'] : [])],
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
      rationale = `${dominantApproachLabel(input, 'NS')} selected: queue ${scores.NS.queueCount} veh (PCU ${scores.NS.pcuEquivalent}), wait ${scores.NS.avgWaitSec}s, score ${scores.NS.totalScore} vs E/W ${scores.EW.totalScore}${linkNote}.`;
    } else if (scores.EW.totalScore > scores.NS.totalScore) {
      chosenAxis = 'EW';
      const linkNote =
        scores.NS.downstreamPenalty > 0
          ? `; N/S penalized -${scores.NS.downstreamPenalty} due to congested connecting link`
          : '';
      rationale = `${dominantApproachLabel(input, 'EW')} selected: queue ${scores.EW.queueCount} veh (PCU ${scores.EW.pcuEquivalent}), wait ${scores.EW.avgWaitSec}s, score ${scores.EW.totalScore} vs N/S ${scores.NS.totalScore}${linkNote}.`;
    } else {
      // Exact tie: alternate to whichever axis waited longer
      chosenAxis = state.timeSinceGreenNS >= state.timeSinceGreenEW ? 'NS' : 'EW';
      rationale = `Balanced demand (${scores.NS.totalScore} vs ${scores.EW.totalScore}); selecting ${chosenAxis} because it waited longer (${round1(Math.max(state.timeSinceGreenNS, state.timeSinceGreenEW))}s).`;
    }

    const chosenScore = scores[chosenAxis];
    const initialTarget = chosenScore.calculatedGreenSec;
    const nextPhase: IntersectionPhaseState = chosenAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN';

    record(
      nextPhase,
      initialTarget,
      `${rationale} Dynamic green=${initialTarget}s (est. ${chosenScore.estimatedClearableVeh} veh passable).`,
      [...extraTags, 'DYNAMIC_DISCHARGE'],
    );
  }
}
