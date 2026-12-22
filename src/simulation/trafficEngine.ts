import type { EmergencyCategory, SignalPhase } from '../types/traffic';
import {
  CROSSWALKS,
  CROSSWALKS_BY_INT,
  ENTRY_ROAD_IDS,
  INTERSECTIONS,
  INTERSECTION_LIST,
  ROADS,
  TURN_CONNECTORS,
  VEHICLE_SPECS,
  allowedTurnsForLane,
  connectorKey,
  resolveExitSide,
  sampleConnectorPose,
  sampleRoadLanePose,
  type CardinalDir,
  type CrosswalkDef,
  type IntersectionId,
  type LaneIndex,
  type SimVehicleType,
  type TurnConnector,
  type TurnIntent,
  type Vec2,
} from './network';
import { SeededRng } from './rng';
import {
  AdaptiveSignalController,
  DEFAULT_SIGNAL_TIMING_CONFIG,
  FixedTimeSignalController,
  HARD_MIN_PED_CLEAR_SEC,
  HARD_MIN_PED_WALK_SEC,
  getPedSignal,
  getSignalForAxis,
  sanitizeSignalConfig,
  type ApproachMetrics,
  type ControllerDecision,
  type ControllerState,
  type IntersectionPhaseState,
  type PedestrianSignal,
  type SignalControlMode,
  type SignalControllerStrategy,
  type SignalTimingConfig,
} from './signalControllers';

export type {
  ApproachMetrics,
  ControllerDecision,
  IntersectionPhaseState,
  PedestrianSignal,
  SignalControlMode,
  SignalTimingConfig,
};

export type SimRunState = 'running' | 'paused' | 'stopped';
export type VehicleMotionState = 'approaching' | 'queued' | 'crossing' | 'exiting';
export type PedestrianState = 'waiting' | 'crossing' | 'arrived';

export type SimEventCategory =
  | 'signal'
  | 'lane'
  | 'pedestrian'
  | 'emergency'
  | 'volume'
  | 'scenario'
  | 'safety';

export interface SimEventEntry {
  id: number;
  simTimeSec: number;
  category: SimEventCategory;
  message: string;
}

export interface LaneBlockage {
  key: string; // `${roadId}:${lane}`
  roadId: string;
  lane: LaneIndex;
  s: number; // distance along road in meters
  position: Vec2;
  heading: number;
  reason: string;
  blockedAtSec: number;
}

export type TrafficVolumeLevel = 'low' | 'medium' | 'high' | 'custom';

export type SimScenarioId =
  | 'normal'
  | 'morning_rush'
  | 'evening_rush'
  | 'heavy_congestion'
  | 'lane_blockage'
  | 'pedestrian_heavy';

export interface SimScenarioDef {
  id: SimScenarioId;
  label: string;
  description: string;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  densityMultiplier: number;
  nsArrivalMultiplier: number;
  ewArrivalMultiplier: number;
  blockedLanes?: Array<{ roadId: string; lane: LaneIndex; reason: string }>;
  triggerPedWave?: boolean;
}

export const BLOCKABLE_LANES: ReadonlyArray<{
  roadId: string;
  lane: LaneIndex;
  label: string;
  intersectionId: IntersectionId;
}> = [
  { roadId: 'A_W_IN', lane: 0, label: 'INT-A West · Inner (L1)', intersectionId: 'INT_A' },
  { roadId: 'A_W_IN', lane: 1, label: 'INT-A West · Outer (L2)', intersectionId: 'INT_A' },
  { roadId: 'A_N_IN', lane: 0, label: 'INT-A North · Inner (L1)', intersectionId: 'INT_A' },
  { roadId: 'A_S_IN', lane: 0, label: 'INT-A South · Inner (L1)', intersectionId: 'INT_A' },
  { roadId: 'LINK_AB', lane: 0, label: 'Link A→B · Inner (L1)', intersectionId: 'INT_B' },
  { roadId: 'LINK_AB', lane: 1, label: 'Link A→B · Outer (L2)', intersectionId: 'INT_B' },
  { roadId: 'LINK_BA', lane: 0, label: 'Link B→A · Inner (L1)', intersectionId: 'INT_A' },
  { roadId: 'B_E_IN', lane: 0, label: 'INT-B East · Inner (L1)', intersectionId: 'INT_B' },
  { roadId: 'B_N_IN', lane: 0, label: 'INT-B North · Inner (L1)', intersectionId: 'INT_B' },
  { roadId: 'B_S_IN', lane: 0, label: 'INT-B South · Inner (L1)', intersectionId: 'INT_B' },
];

export const SIM_SCENARIO_PRESETS: readonly SimScenarioDef[] = [
  {
    id: 'normal',
    label: 'Normal Traffic',
    description: 'Balanced urban inflow with open lanes and moderate pedestrian demand.',
    vehicleArrivalRatePerMin: 8,
    pedestrianArrivalRatePerMin: 10,
    densityMultiplier: 1.0,
    nsArrivalMultiplier: 1.0,
    ewArrivalMultiplier: 1.0,
  },
  {
    id: 'morning_rush',
    label: 'Morning Rush Hour',
    description: 'Heavy North-South commuter surge (1.85x) entering both junctions.',
    vehicleArrivalRatePerMin: 12,
    pedestrianArrivalRatePerMin: 12,
    densityMultiplier: 1.2,
    nsArrivalMultiplier: 1.85,
    ewArrivalMultiplier: 0.6,
  },
  {
    id: 'evening_rush',
    label: 'Evening Rush Hour',
    description: 'Heavy East-West arterial flow (1.9x) along the central connecting link.',
    vehicleArrivalRatePerMin: 12,
    pedestrianArrivalRatePerMin: 14,
    densityMultiplier: 1.2,
    nsArrivalMultiplier: 0.55,
    ewArrivalMultiplier: 1.9,
  },
  {
    id: 'heavy_congestion',
    label: 'Heavy Congestion',
    description: 'High multi-approach arrival load testing queue dissipation and spillback penalty.',
    vehicleArrivalRatePerMin: 16,
    pedestrianArrivalRatePerMin: 12,
    densityMultiplier: 1.4,
    nsArrivalMultiplier: 1.15,
    ewArrivalMultiplier: 1.15,
  },
  {
    id: 'lane_blockage',
    label: 'Lane Blockage',
    description: 'Closes INT-A West Inner (L1) and Link A→B Outer (L2) to test safe merging and queue response.',
    vehicleArrivalRatePerMin: 10,
    pedestrianArrivalRatePerMin: 10,
    densityMultiplier: 1.05,
    nsArrivalMultiplier: 0.9,
    ewArrivalMultiplier: 1.35,
    blockedLanes: [
      { roadId: 'A_W_IN', lane: 0, reason: 'Simulated stalled vehicle' },
      { roadId: 'LINK_AB', lane: 1, reason: 'Road maintenance barrier' },
    ],
  },
  {
    id: 'pedestrian_heavy',
    label: 'Pedestrian-Heavy',
    description: 'High crosswalk demand with an immediate waiting wave at both intersections.',
    vehicleArrivalRatePerMin: 9,
    pedestrianArrivalRatePerMin: 24,
    densityMultiplier: 1.0,
    nsArrivalMultiplier: 1.0,
    ewArrivalMultiplier: 1.0,
    triggerPedWave: true,
  },
];

export interface SimVehicleEntity {
  id: string;
  numericId: number;
  type: SimVehicleType;
  variant: number;
  /** Current road ID (or intersection ID while turning/crossing). */
  currentRoad: string;
  /** Road link vehicle is currently on, or entering from if in connector. */
  roadId: string;
  /** Active intersection connector key when inside an intersection box, else null. */
  connectorKey: string | null;
  currentLane: LaneIndex;
  /** Arc-length progress along current road or connector (meters). */
  progress: number;
  speed: number; // m/s
  maxSpeed: number; // m/s
  length: number;
  width: number;
  destination: string;
  /** Turn intent at the upcoming intersection. */
  turnIntent: TurnIntent;
  /** Precomputed ordered road/exit route (e.g. ['A_W_IN', 'LINK_AB', 'B_N_OUT']). */
  route: string[];
  routeIndex: number;
  arrivalTime: number; // simulation clock seconds
  waitingTime: number; // cumulative seconds spent stopped (< 0.35 m/s)
  position: Vec2;
  prevPosition: Vec2;
  heading: number; // Three.js rotation.y
  prevHeading: number;
  braking: boolean;
  state: VehicleMotionState;
  intersectionsCrossed: number;
  usedConnectingLink: boolean;
  emergencyCategory?: EmergencyCategory;
  emergencyLabel?: string;
}

export type EmergencyOriginRoadId =
  | 'A_W_IN'
  | 'A_N_IN'
  | 'A_S_IN'
  | 'B_E_IN'
  | 'B_N_IN'
  | 'B_S_IN';

export interface EmergencyRouteDef {
  key: string;
  label: string;
  originRoadId: EmergencyOriginRoadId;
  route: string[];
  originLabel: string;
  destinationLabel: string;
  corridorNodes: string[];
  distanceMeters: number;
  baselineEtaSec: number;
}

export const EMERGENCY_ROUTE_OPTIONS: readonly EmergencyRouteDef[] = [
  {
    key: 'west_to_east',
    label: 'West Arterial → Central Link → East Bypass',
    originRoadId: 'A_W_IN',
    route: ['A_W_IN', 'LINK_AB', 'B_E_OUT'],
    originLabel: 'Benz Circle West Entry',
    destinationLabel: 'Govt. General Hospital (East)',
    corridorNodes: ['INT-A Benz Circle', 'Central Link A→B', 'INT-B MG Road Link'],
    distanceMeters: 184,
    baselineEtaSec: 46,
  },
  {
    key: 'east_to_west',
    label: 'East Bypass → Central Link → West Arterial',
    originRoadId: 'B_E_IN',
    route: ['B_E_IN', 'LINK_BA', 'A_W_OUT'],
    originLabel: 'MG Road East Bypass',
    destinationLabel: 'West Sector Trauma Hub',
    corridorNodes: ['INT-B MG Road Link', 'Central Link B→A', 'INT-A Benz Circle'],
    distanceMeters: 184,
    baselineEtaSec: 46,
  },
  {
    key: 'north_to_south_a',
    label: 'INT-A North (NH-16) → South Corridor',
    originRoadId: 'A_N_IN',
    route: ['A_N_IN', 'A_S_OUT'],
    originLabel: 'NH-16 North Approach',
    destinationLabel: 'South Corridor Exit (INT-A)',
    corridorNodes: ['INT-A Benz Circle (N→S)'],
    distanceMeters: 116,
    baselineEtaSec: 30,
  },
  {
    key: 'south_to_north_a',
    label: 'INT-A South → NH-16 North Exit',
    originRoadId: 'A_S_IN',
    route: ['A_S_IN', 'A_N_OUT'],
    originLabel: 'South Corridor Approach',
    destinationLabel: 'NH-16 Northbound (INT-A)',
    corridorNodes: ['INT-A Benz Circle (S→N)'],
    distanceMeters: 116,
    baselineEtaSec: 30,
  },
  {
    key: 'north_to_south_b',
    label: 'INT-B Civic Center → Station Road',
    originRoadId: 'B_N_IN',
    route: ['B_N_IN', 'B_S_OUT'],
    originLabel: 'Civic Center Approach',
    destinationLabel: 'Station Road Exit (INT-B)',
    corridorNodes: ['INT-B MG Road Link (N→S)'],
    distanceMeters: 116,
    baselineEtaSec: 30,
  },
  {
    key: 'south_to_north_b',
    label: 'INT-B Station Road → Civic Center',
    originRoadId: 'B_S_IN',
    route: ['B_S_IN', 'B_N_OUT'],
    originLabel: 'Station Road Approach',
    destinationLabel: 'Civic Center Exit (INT-B)',
    corridorNodes: ['INT-B MG Road Link (S→N)'],
    distanceMeters: 116,
    baselineEtaSec: 30,
  },
];

export type EmergencyRequestStatus =
  | 'NONE'
  | 'PAUSED'
  | 'FIXED_NO_PREEMPT'
  | 'PED_PROTECTED'
  | 'SAFE_CLEARANCE'
  | 'GRANTED_GREEN';

export interface EmergencyPriorityRequest {
  intersectionId: IntersectionId;
  intersectionName: string;
  requestedAxis: 'NS' | 'EW' | null;
  vehicleId: string | null;
  category: EmergencyCategory | null;
  distanceToLineMeters: number | null;
  queueAhead: number;
  crossingPedestrians: number;
  waitingPedestrians: number;
  currentPhaseState: IntersectionPhaseState;
  status: EmergencyRequestStatus;
}

export interface SimPedestrianEntity {
  id: string;
  numericId: number;
  intersectionId: IntersectionId;
  crosswalkId: string;
  fromCorner: 0 | 1;
  toCorner: 0 | 1;
  queueSlot: number;
  progress: number; // 0..length (meters along crosswalk)
  speed: number; // m/s (1.35..1.65)
  length: number;
  arrivalTime: number;
  waitingTime: number;
  state: PedestrianState;
  position: Vec2;
  prevPosition: Vec2;
  heading: number;
  shirtVariant: number;
}

export interface IntersectionSignalSnapshot {
  id: IntersectionId;
  name: string;
  phaseState: IntersectionPhaseState;
  phaseElapsedSec: number;
  phaseRemainingSec: number;
  nsPhase: SignalPhase;
  ewPhase: SignalPhase;
  pedestrianSignal: PedestrianSignal;
  nsQueue: number;
  ewQueue: number;
  waitingPedestrians: number;
  crossingPedestrians: number;
  pedWaitingBySide: Record<CardinalDir, number>;
  pedRequestActive: boolean;
  emergencyPriorityAxis: 'NS' | 'EW' | null;
  inBoxVehicles: number;
  safetyHoldActive: boolean;
  approachMetrics: Record<CardinalDir, ApproachMetrics>;
  latestDecision: ControllerDecision | null;
  decisionLog: ControllerDecision[];
}

export interface ScheduledVehicleArrival {
  seq: number;
  timeSec: number;
  roadId: string;
  lane: LaneIndex;
  type: SimVehicleType;
  turnIntent: TurnIntent;
  route: string[];
}

export interface ScheduledPedestrianArrival {
  seq: number;
  timeSec: number;
  intersectionId: IntersectionId;
  side: CardinalDir;
  fromCorner: 0 | 1;
  speed: number;
}

export interface ArrivalSchedule {
  seed: number;
  durationSec: number;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  densityMultiplier: number;
  nsArrivalMultiplier: number;
  ewArrivalMultiplier: number;
  vehicles: ScheduledVehicleArrival[];
  pedestrians: ScheduledPedestrianArrival[];
  vehicleClassCounts: Record<SimVehicleType, number>;
  fingerprint: string;
}

export interface SimulationConfig {
  seed: number;
  signalMode: SignalControlMode;
  speedMultiplier: number; // 0.25..4.0
  densityMultiplier: number; // 0.4..1.8
  vehicleArrivalRatePerMin: number; // per outer entry approach (2..45)
  pedestrianArrivalRatePerMin: number; // per intersection (0..40)
  nsArrivalMultiplier?: number; // multiplier for N/S outer approaches (default 1.0)
  ewArrivalMultiplier?: number; // multiplier for E/W outer approaches (default 1.0)
  // Timing & constraint parameters shared with both controllers
  nsGreenSec: number;
  ewGreenSec: number;
  amberSec: number;
  allRedSec: number;
  minPedWalkSec: number;
  pedClearSec: number;
  minGreenSec: number;
  maxGreenSec: number;
  starvationThresholdSec: number;
}

export interface SafetyViolationReport {
  vehicleOverlaps: string[];
  vehiclePedConflicts: string[];
  signalPhaseConflicts: string[];
  valid: boolean;
}

export interface TrafficMetricsSnapshot {
  simTimeSec: number;
  tickCount: number;
  seed: number;
  signalMode: SignalControlMode;
  controllerLabel: string;
  runState: SimRunState;
  activeVehicles: number;
  queuedVehicles: number;
  pendingEntryVehicles: number;
  completedVehicles: number;
  completedByType: Record<SimVehicleType, number>;
  connectedLinkActive: number;
  connectedLinkTripsCompleted: number;
  throughputPerHour: number;
  totalWaitSec: number;
  avgWaitSec: number;
  waitingPedestrians: number;
  crossingPedestrians: number;
  completedPedestrians: number;
  totalPedWaitSec: number;
  avgPedWaitSec: number;
  phaseTransitionCount: number;
  activeEmergencyCount: number;
  activeScenarioId: SimScenarioId;
  blockedLanes: LaneBlockage[];
  eventLog: SimEventEntry[];
  countsByType: Record<SimVehicleType, number>;
  intersections: Record<IntersectionId, IntersectionSignalSnapshot>;
  safetyOk: boolean;
  safetyIssueCount: number;
  emergencyPriorityPaused: boolean;
  emergencyRequests: EmergencyPriorityRequest[];
}

export interface ControllerBenchmarkResult {
  durationSec: number;
  seed: number;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  densityMultiplier: number;
  fixed: {
    avgWaitSec: number;
    completedVehicles: number;
    linkTripsCompleted: number;
    queuedVehiclesEnd: number;
    pedsCompleted: number;
    safetyOk: boolean;
  };
  adaptive: {
    avgWaitSec: number;
    completedVehicles: number;
    linkTripsCompleted: number;
    queuedVehiclesEnd: number;
    pedsCompleted: number;
    safetyOk: boolean;
  };
  waitReductionPct: number;
  throughputDelta: number;
}

export const FIXED_DT = 0.05; // 20 Hz deterministic simulation clock step
export const MIN_PED_CROSS_DURATION_SEC = HARD_MIN_PED_WALK_SEC;
export const MIN_PED_CLEAR_DURATION_SEC = HARD_MIN_PED_CLEAR_SEC;

export const DEFAULT_SIM_CONFIG: SimulationConfig = {
  seed: 202610,
  signalMode: 'adaptive',
  speedMultiplier: 1.0,
  densityMultiplier: 1.0,
  vehicleArrivalRatePerMin: 12,
  pedestrianArrivalRatePerMin: 10,
  nsArrivalMultiplier: 1.0,
  ewArrivalMultiplier: 1.0,
  nsGreenSec: DEFAULT_SIGNAL_TIMING_CONFIG.fixedNsGreenSec,
  ewGreenSec: DEFAULT_SIGNAL_TIMING_CONFIG.fixedEwGreenSec,
  amberSec: DEFAULT_SIGNAL_TIMING_CONFIG.amberSec,
  allRedSec: DEFAULT_SIGNAL_TIMING_CONFIG.allRedSec,
  minPedWalkSec: MIN_PED_CROSS_DURATION_SEC,
  pedClearSec: MIN_PED_CLEAR_DURATION_SEC,
  minGreenSec: DEFAULT_SIGNAL_TIMING_CONFIG.minGreenSec,
  maxGreenSec: DEFAULT_SIGNAL_TIMING_CONFIG.maxGreenSec,
  starvationThresholdSec: DEFAULT_SIGNAL_TIMING_CONFIG.starvationThresholdSec,
};

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function buildRouteWithRng(
  rng: SeededRng,
  startRoadId: string,
  lane: LaneIndex,
): { route: string[]; firstTurn: TurnIntent } {
  const route: string[] = [startRoadId];
  let currentRoadId = startRoadId;
  let firstTurn: TurnIntent = 'straight';
  const pickTurn = (ln: LaneIndex, roadId: string): TurnIntent => {
    const allowed = allowedTurnsForLane(ln);
    const straightProb = roadId === 'A_W_IN' || roadId === 'B_E_IN' ? 0.68 : 0.56;
    return rng.next() < straightProb ? allowed[0] : allowed[1];
  };

  for (let hop = 0; hop < 3; hop++) {
    const road = ROADS[currentRoadId];
    if (!road.toIntersection || !road.toApproach) break;
    const turn = pickTurn(lane, currentRoadId);
    if (hop === 0) firstTurn = turn;
    const exitSide = resolveExitSide(road.toApproach, turn);
    const nextRoadId = INTERSECTIONS[road.toIntersection].outgoing[exitSide];
    route.push(nextRoadId);
    currentRoadId = nextRoadId;
    if (ROADS[currentRoadId].isExit) break;
  }
  return { route, firstTurn };
}

function pickVehicleTypeWithRng(rng: SeededRng): SimVehicleType {
  const r = rng.next();
  let acc = 0;
  for (const type of ['Car', 'Motorcycle', 'Bus', 'Truck'] as SimVehicleType[]) {
    acc += VEHICLE_SPECS[type].spawnWeight;
    if (r <= acc) return type;
  }
  return 'Car';
}

/**
 * Pre-generates a completely deterministic vehicle and pedestrian arrival schedule
 * from the seed and demand settings. Using the exact same schedule guarantees that
 * Fixed-Time and Adaptive simulations see identical arrival times, lanes, vehicle
 * classes, routes, and pedestrian crossings regardless of queue backpressure.
 */
export function generateArrivalSchedule(
  params: {
    seed: number;
    durationSec: number;
    vehicleArrivalRatePerMin: number;
    pedestrianArrivalRatePerMin: number;
    densityMultiplier?: number;
    nsArrivalMultiplier?: number;
    ewArrivalMultiplier?: number;
  },
): ArrivalSchedule {
  const seed = Math.floor(params.seed) >>> 0;
  const durationSec = Math.max(20, params.durationSec);
  const densityMultiplier = params.densityMultiplier ?? 1.0;
  const nsMult = Math.max(0.1, params.nsArrivalMultiplier ?? 1.0);
  const ewMult = Math.max(0.1, params.ewArrivalMultiplier ?? 1.0);
  const rng = new SeededRng(seed ^ 0x9e3779b9);

  const vehicles: ScheduledVehicleArrival[] = [];
  const pedestrians: ScheduledPedestrianArrival[] = [];
  const vehicleClassCounts: Record<SimVehicleType, number> = {
    Car: 0,
    Motorcycle: 0,
    Bus: 0,
    Truck: 0,
    Emergency: 0,
  };

  let vSeq = 1;
  for (const roadId of ENTRY_ROAD_IDS) {
    const road = ROADS[roadId];
    const dirMult = road.toApproach === 'N' || road.toApproach === 'S' ? nsMult : ewMult;
    const ratePerSec =
      (Math.max(0, params.vehicleArrivalRatePerMin) / 60) * densityMultiplier * dirMult;
    if (ratePerSec <= 0) continue;
    const meanHeadway = 1 / ratePerSec;
    // Slight deterministic jitter (0.78x..1.22x) keeps arrivals realistic while preserving rate
    let t = rng.range(0.4, Math.min(4.0, meanHeadway));
    while (t < durationSec) {
      const lane: LaneIndex = rng.next() < 0.5 ? 0 : 1;
      const type = pickVehicleTypeWithRng(rng);
      const { route, firstTurn } = buildRouteWithRng(rng, roadId, lane);
      vehicles.push({
        seq: vSeq++,
        timeSec: Number(t.toFixed(2)),
        roadId,
        lane,
        type,
        turnIntent: firstTurn,
        route,
      });
      vehicleClassCounts[type] += 1;
      t += meanHeadway * rng.range(0.78, 1.22);
    }
  }
  vehicles.sort((a, b) => a.timeSec - b.timeSec || a.seq - b.seq);

  const pedRatePerSec = Math.max(0, params.pedestrianArrivalRatePerMin) / 60;
  const sides: readonly CardinalDir[] = ['N', 'S', 'E', 'W'];
  let pSeq = 1;
  if (pedRatePerSec > 0) {
    const meanPedHeadway = 1 / pedRatePerSec;
    for (const intDef of INTERSECTION_LIST) {
      let t = rng.range(0.8, Math.min(5.0, meanPedHeadway));
      while (t < durationSec) {
        const side = rng.pick(sides);
        const corner: 0 | 1 = rng.next() < 0.5 ? 0 : 1;
        const speed = Number(rng.range(1.4, 1.65).toFixed(2));
        pedestrians.push({
          seq: pSeq++,
          timeSec: Number(t.toFixed(2)),
          intersectionId: intDef.id,
          side,
          fromCorner: corner,
          speed,
        });
        t += meanPedHeadway * rng.range(0.8, 1.2);
      }
    }
  }
  pedestrians.sort((a, b) => a.timeSec - b.timeSec || a.seq - b.seq);

  const digestSource = [
    seed,
    durationSec,
    params.vehicleArrivalRatePerMin,
    params.pedestrianArrivalRatePerMin,
    densityMultiplier.toFixed(2),
    nsMult.toFixed(2),
    ewMult.toFixed(2),
    vehicles.length,
    pedestrians.length,
    ...vehicles.slice(0, 40).map((v) => `${v.timeSec}:${v.roadId}:${v.type[0]}:${v.lane}`),
    ...pedestrians.slice(0, 40).map((p) => `${p.timeSec}:${p.intersectionId}:${p.side}:${p.fromCorner}`),
  ].join('|');

  return {
    seed,
    durationSec,
    vehicleArrivalRatePerMin: params.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: params.pedestrianArrivalRatePerMin,
    densityMultiplier,
    nsArrivalMultiplier: nsMult,
    ewArrivalMultiplier: ewMult,
    vehicles,
    pedestrians,
    vehicleClassCounts,
    fingerprint: fnv1aHash(digestSource),
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Generates sample circle centers along a vehicle's oriented body for accurate
 * collision & intersection conflict checking (works cleanly for cars through buses).
 */
function bodyDiscs(
  x: number,
  z: number,
  heading: number,
  length: number,
  width: number,
): Array<{ x: number; z: number; r: number }> {
  const r = width * 0.44;
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  const half = Math.max(0, length * 0.5 - r);
  if (half < 0.25) {
    return [{ x, z, r }];
  }
  const steps = Math.max(2, Math.ceil(length / Math.max(1.4, width * 0.95)));
  const out: Array<{ x: number; z: number; r: number }> = [];
  for (let i = 0; i < steps; i++) {
    const f = steps === 1 ? 0 : -1 + (2 * i) / (steps - 1);
    const offset = f * half;
    out.push({ x: x + sinH * offset, z: z + cosH * offset, r });
  }
  return out;
}

function discsOverlap(
  a: Array<{ x: number; z: number; r: number }>,
  b: Array<{ x: number; z: number; r: number }>,
  padding = 0,
): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const dx = a[i].x - b[j].x;
      const dz = a[i].z - b[j].z;
      const minD = a[i].r + b[j].r + padding;
      if (dx * dx + dz * dz < minD * minD) return true;
    }
  }
  return false;
}

/**
 * Deterministic, fixed-timestep traffic simulation engine modeling two connected
 * four-way Indian left-hand-drive intersections with multi-lane queues, straight
 * and turning movements, safety-interlocked pedestrian crossing phases, and
 * swappable Fixed-Time Baseline vs. Adaptive Demand-Weighted signal controllers.
 */
export class TrafficNetworkEngine {
  public config: SimulationConfig;
  public runState: SimRunState = 'running';
  public simTimeSec = 0;
  public tickCount = 0;
  public vehicles: SimVehicleEntity[] = [];
  public pedestrians: SimPedestrianEntity[] = [];

  private rng: SeededRng;
  private accumulator = 0;
  private nextVehicleNum = 1;
  private nextPedNum = 1;
  private completedVehicles = 0;
  private completedByType: Record<SimVehicleType, number> = {
    Car: 0,
    Motorcycle: 0,
    Bus: 0,
    Truck: 0,
    Emergency: 0,
  };
  private completedLinkTrips = 0;
  private completedPedestrians = 0;
  private cumulativeVehicleWait = 0;
  private cumulativePedWait = 0;
  private phaseTransitionCount = 0;
  private lastPhaseByInt: Record<IntersectionId, IntersectionPhaseState> = {
    INT_A: 'NS_GREEN',
    INT_B: 'EW_GREEN',
  };
  private blockedLanes = new Map<string, LaneBlockage>();
  private pedRequestPending: Record<IntersectionId, boolean> = { INT_A: false, INT_B: false };
  private lastEmergencyAxisByInt: Record<IntersectionId, 'NS' | 'EW' | null> = {
    INT_A: null,
    INT_B: null,
  };
  private emergencyPriorityPaused = false;
  private activeScenarioId: SimScenarioId = 'normal';
  private eventLog: SimEventEntry[] = [];
  private nextEventId = 1;
  private schedule: ArrivalSchedule | null = null;
  private nextScheduledVehIdx = 0;
  private nextScheduledPedIdx = 0;
  private pendingEntryByRoad: Record<string, ScheduledVehicleArrival[]> = {};
  private spawnAccumByRoad: Record<string, number> = {};
  private pedSpawnAccumByInt: Record<IntersectionId, number> = { INT_A: 0, INT_B: 0 };
  private arrivalHistoryByRoad: Record<string, number[]> = {};
  private strategy: SignalControllerStrategy;
  private controllers: Record<IntersectionId, ControllerState>;
  private lastSafetyCheck: SafetyViolationReport = {
    vehicleOverlaps: [],
    vehiclePedConflicts: [],
    signalPhaseConflicts: [],
    valid: true,
  };

  constructor(partialConfig: Partial<SimulationConfig> = {}, schedule?: ArrivalSchedule) {
    this.config = {
      ...DEFAULT_SIM_CONFIG,
      ...partialConfig,
      minPedWalkSec: Math.max(
        MIN_PED_CROSS_DURATION_SEC,
        partialConfig.minPedWalkSec ?? DEFAULT_SIM_CONFIG.minPedWalkSec,
      ),
      pedClearSec: Math.max(
        MIN_PED_CLEAR_DURATION_SEC,
        partialConfig.pedClearSec ?? DEFAULT_SIM_CONFIG.pedClearSec,
      ),
    };
    this.schedule = schedule ?? null;
    this.rng = new SeededRng(this.config.seed);
    this.strategy = this.buildStrategy(this.config.signalMode);
    this.controllers = this.createInitialControllers();
    this.reset(this.config.seed, true);
  }

  private buildStrategy(mode: SignalControlMode): SignalControllerStrategy {
    const timing = sanitizeSignalConfig({
      fixedNsGreenSec: this.config.nsGreenSec,
      fixedEwGreenSec: this.config.ewGreenSec,
      amberSec: this.config.amberSec,
      allRedSec: this.config.allRedSec,
      minPedWalkSec: this.config.minPedWalkSec,
      pedClearSec: this.config.pedClearSec,
      minGreenSec: this.config.minGreenSec,
      maxGreenSec: this.config.maxGreenSec,
      starvationThresholdSec: this.config.starvationThresholdSec,
    });
    return mode === 'adaptive'
      ? new AdaptiveSignalController(timing)
      : new FixedTimeSignalController(timing);
  }

  private createInitialControllers(): Record<IntersectionId, ControllerState> {
    return {
      INT_A: this.strategy.createInitialState('INT_A'),
      INT_B: this.strategy.createInitialState('INT_B'),
    };
  }

  private pushEvent(category: SimEventCategory, message: string) {
    this.eventLog.unshift({
      id: this.nextEventId++,
      simTimeSec: Number(this.simTimeSec.toFixed(1)),
      category,
      message,
    });
    if (this.eventLog.length > 48) {
      this.eventLog.length = 48;
    }
  }

  public getEventLog(): SimEventEntry[] {
    return this.eventLog.slice();
  }

  public getBlockedLanes(): LaneBlockage[] {
    return Array.from(this.blockedLanes.values());
  }

  public isLaneBlocked(roadId: string, lane: LaneIndex): boolean {
    return this.blockedLanes.has(`${roadId}:${lane}`);
  }

  public blockLane(roadId: string, lane: LaneIndex, reason = 'Incident blockage'): boolean {
    const road = ROADS[roadId];
    if (!road || road.isExit) return false;
    const key = `${roadId}:${lane}`;
    if (this.blockedLanes.has(key)) return false;

    const s = Number((road.length * 0.54).toFixed(1));
    const pose = sampleRoadLanePose(roadId, lane, s);
    this.blockedLanes.set(key, {
      key,
      roadId,
      lane,
      s,
      position: { x: pose.x, z: pose.z },
      heading: pose.heading,
      reason,
      blockedAtSec: Number(this.simTimeSec.toFixed(1)),
    });
    this.pushEvent(
      'lane',
      `Lane blocked: ${roadId} Lane ${lane + 1} (${reason}). Upstream traffic is merging or queueing safely.`,
    );
    return true;
  }

  public reopenLane(roadId: string, lane: LaneIndex): boolean {
    const key = `${roadId}:${lane}`;
    if (!this.blockedLanes.delete(key)) return false;
    this.pushEvent('lane', `Lane reopened: ${roadId} Lane ${lane + 1}. Normal two-lane flow restored.`);
    return true;
  }

  public clearAllLaneBlockages() {
    if (this.blockedLanes.size === 0) return;
    this.blockedLanes.clear();
    this.pushEvent('lane', 'All lane blockages cleared across corridor.');
  }

  public triggerPedestrianRequest(
    intersectionId: IntersectionId,
    side?: CardinalDir,
    count = 3,
  ): number {
    const sides: readonly CardinalDir[] = side ? [side] : ['N', 'S', 'E', 'W'];
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const targetSide = sides[i % sides.length];
      const corner: 0 | 1 = (i % 2) as 0 | 1;
      if (this.spawnPedestrian(intersectionId, targetSide, corner)) {
        spawned += 1;
      }
    }
    this.pedRequestPending[intersectionId] = true;
    this.pushEvent(
      'pedestrian',
      `Pedestrian crossing request triggered at ${intersectionId} (${spawned} added to waiting queue; next safe phase will serve WALK).`,
    );
    return spawned;
  }

  public dispatchEmergencyVehicle(
    originRoadId: EmergencyOriginRoadId = 'A_W_IN',
    opts?: {
      category?: EmergencyCategory;
      route?: string[];
      label?: string;
    },
  ): SimVehicleEntity | null {
    const road = ROADS[originRoadId];
    if (!road) return null;
    const category: EmergencyCategory = opts?.category ?? 'Ambulance';
    const chosenLane: LaneIndex = !this.isLaneBlocked(originRoadId, 0)
      ? 0
      : !this.isLaneBlocked(originRoadId, 1)
        ? 1
        : 0;
    const defaultRoute =
      EMERGENCY_ROUTE_OPTIONS.find((r) => r.originRoadId === originRoadId)?.route ?? [
        originRoadId,
        originRoadId === 'A_W_IN' ? 'LINK_AB' : 'A_S_OUT',
      ];
    const route = opts?.route && opts.route.length >= 2 ? opts.route : defaultRoute;

    // Try standard entry point first, then slightly further along if entry is crowded
    const entryOffsets = [3.2, 10.0, 17.0];
    let unit: SimVehicleEntity | null = null;
    for (const s of entryOffsets) {
      unit = this.spawnVehicleAt(originRoadId, chosenLane, 'Emergency', s, true, {
        route,
        firstTurn: 'straight',
      });
      if (unit) break;
    }
    if (!unit) {
      this.pushEvent(
        'emergency',
        `${category} dispatch delayed on ${originRoadId}: approach entry is full.`,
      );
      return null;
    }
    unit.emergencyCategory = category;
    unit.emergencyLabel = opts?.label ?? `${category} Unit`;
    this.emergencyPriorityPaused = false;
    this.pushEvent(
      'emergency',
      `${category} ${unit.id} dispatched on ${originRoadId} → ${route[route.length - 1]}. ${
        this.config.signalMode === 'adaptive'
          ? 'Safe priority armed (yellow/all-red clearance & pedestrian protection enforced).'
          : 'Fixed-time mode active (no preemption).'
      }`,
    );
    return unit;
  }

  public setEmergencyPriorityPaused(paused: boolean) {
    if (this.emergencyPriorityPaused === paused) return;
    this.emergencyPriorityPaused = paused;
    this.pushEvent(
      'emergency',
      paused
        ? 'Emergency signal priority PAUSED by officer. Normal safe signal cycling resumed.'
        : 'Emergency signal priority RESUMED by officer with conflict & pedestrian interlocks active.',
    );
  }

  public isEmergencyPriorityPaused(): boolean {
    return this.emergencyPriorityPaused;
  }

  public endEmergencyVehicle(vehicleId?: string): number {
    const before = this.vehicles.length;
    if (vehicleId) {
      const target = this.vehicles.find((v) => v.id === vehicleId && v.type === 'Emergency');
      if (!target) return 0;
      this.vehicles = this.vehicles.filter((v) => v.id !== vehicleId);
      this.pushEvent(
        'emergency',
        `Emergency event ended for ${target.emergencyCategory ?? 'Emergency'} ${target.id}. Standard signal timing restored.`,
      );
    } else {
      this.vehicles = this.vehicles.filter((v) => v.type !== 'Emergency');
      if (before !== this.vehicles.length) {
        this.pushEvent(
          'emergency',
          `All simulated emergency events ended (${before - this.vehicles.length} unit cleared).`,
        );
      }
    }
    this.emergencyPriorityPaused = false;
    return before - this.vehicles.length;
  }

  public applyVolumePreset(level: Exclude<TrafficVolumeLevel, 'custom'>) {
    const preset =
      level === 'low'
        ? { vehicleArrivalRatePerMin: 5, densityMultiplier: 0.7, label: 'Low' }
        : level === 'medium'
          ? { vehicleArrivalRatePerMin: 9, densityMultiplier: 1.0, label: 'Medium' }
          : { vehicleArrivalRatePerMin: 15, densityMultiplier: 1.35, label: 'High' };
    this.updateConfig({
      vehicleArrivalRatePerMin: preset.vehicleArrivalRatePerMin,
      densityMultiplier: preset.densityMultiplier,
    });
    this.pushEvent(
      'volume',
      `Traffic volume set to ${preset.label} (${preset.vehicleArrivalRatePerMin} veh/min/approach, density ${Math.round(preset.densityMultiplier * 100)}%).`,
    );
  }

  public applyScenarioPreset(scenarioId: SimScenarioId) {
    const def = SIM_SCENARIO_PRESETS.find((s) => s.id === scenarioId);
    if (!def) return;
    this.activeScenarioId = def.id;
    this.blockedLanes.clear();
    this.updateConfig({
      vehicleArrivalRatePerMin: def.vehicleArrivalRatePerMin,
      pedestrianArrivalRatePerMin: def.pedestrianArrivalRatePerMin,
      densityMultiplier: def.densityMultiplier,
      nsArrivalMultiplier: def.nsArrivalMultiplier,
      ewArrivalMultiplier: def.ewArrivalMultiplier,
    });
    if (def.blockedLanes) {
      for (const b of def.blockedLanes) {
        this.blockLane(b.roadId, b.lane, b.reason);
      }
    }
    if (def.triggerPedWave) {
      this.triggerPedestrianRequest('INT_A', undefined, 4);
      this.triggerPedestrianRequest('INT_B', undefined, 4);
    }
    this.pushEvent('scenario', `Scenario activated: ${def.label} — ${def.description}`);
  }

  public setSignalMode(mode: SignalControlMode) {
    if (this.config.signalMode === mode) return;
    this.config.signalMode = mode;
    this.strategy = this.buildStrategy(mode);
    this.pushEvent(
      'signal',
      `Switched signal controller to ${this.strategy.label}.`,
    );
  }

  public start() {
    if (this.runState !== 'running') {
      this.runState = 'running';
      this.pushEvent('scenario', 'Simulation started.');
    }
  }

  public pause() {
    if (this.runState !== 'paused') {
      this.runState = 'paused';
      this.pushEvent('scenario', 'Simulation paused.');
    }
  }

  public resume() {
    if (this.runState !== 'running') {
      this.runState = 'running';
      this.pushEvent('scenario', 'Simulation resumed.');
    }
  }

  public updateConfig(patch: Partial<SimulationConfig>) {
    this.config = {
      ...this.config,
      ...patch,
      minPedWalkSec: Math.max(
        MIN_PED_CROSS_DURATION_SEC,
        patch.minPedWalkSec ?? this.config.minPedWalkSec,
      ),
      pedClearSec: Math.max(
        MIN_PED_CLEAR_DURATION_SEC,
        patch.pedClearSec ?? this.config.pedClearSec,
      ),
    };
    this.strategy = this.buildStrategy(this.config.signalMode);
  }

  public reset(newSeed?: number, seedInitialTraffic = true) {
    if (typeof newSeed === 'number' && Number.isFinite(newSeed)) {
      this.config.seed = Math.floor(newSeed) >>> 0;
    }
    this.rng = new SeededRng(this.config.seed);
    this.strategy = this.buildStrategy(this.config.signalMode);
    this.simTimeSec = 0;
    this.tickCount = 0;
    this.accumulator = 0;
    this.nextVehicleNum = 1;
    this.nextPedNum = 1;
    this.completedVehicles = 0;
    this.completedByType = { Car: 0, Motorcycle: 0, Bus: 0, Truck: 0, Emergency: 0 };
    this.completedLinkTrips = 0;
    this.completedPedestrians = 0;
    this.cumulativeVehicleWait = 0;
    this.cumulativePedWait = 0;
    this.phaseTransitionCount = 0;
    this.blockedLanes.clear();
    this.pedRequestPending = { INT_A: false, INT_B: false };
    this.lastEmergencyAxisByInt = { INT_A: null, INT_B: null };
    this.emergencyPriorityPaused = false;
    this.activeScenarioId = 'normal';
    this.eventLog = [];
    this.nextEventId = 1;
    this.nextScheduledVehIdx = 0;
    this.nextScheduledPedIdx = 0;
    this.pendingEntryByRoad = {};
    this.vehicles = [];
    this.pedestrians = [];
    this.controllers = this.createInitialControllers();
    this.lastPhaseByInt = {
      INT_A: this.controllers.INT_A.phaseState,
      INT_B: this.controllers.INT_B.phaseState,
    };

    this.spawnAccumByRoad = {};
    this.arrivalHistoryByRoad = {};
    for (const id of Object.keys(ROADS)) {
      this.arrivalHistoryByRoad[id] = [];
    }
    for (const id of ENTRY_ROAD_IDS) {
      this.spawnAccumByRoad[id] = 0;
      this.pendingEntryByRoad[id] = [];
    }
    this.pedSpawnAccumByInt = { INT_A: 0, INT_B: 0 };

    if (seedInitialTraffic) {
      this.seedInitialState();
    }
    this.lastSafetyCheck = this.checkSafetyInvariants();
    this.pushEvent(
      'scenario',
      `Simulation initialized (seed ${this.config.seed}, ${this.strategy.label}).`,
    );
  }

  private seedInitialState() {
    // Seed non-overlapping vehicles on outer approaches and connecting links
    const approachSamples: Array<{ roadId: string; lane: LaneIndex; s: number; type?: SimVehicleType }> = [
      { roadId: 'A_N_IN', lane: 0, s: 12, type: 'Car' },
      { roadId: 'A_N_IN', lane: 1, s: 24, type: 'Bus' },
      { roadId: 'A_S_IN', lane: 0, s: 16, type: 'Motorcycle' },
      { roadId: 'A_S_IN', lane: 1, s: 30, type: 'Car' },
      { roadId: 'A_W_IN', lane: 0, s: 14, type: 'Car' },
      { roadId: 'A_W_IN', lane: 1, s: 24, type: 'Truck' },
      { roadId: 'LINK_AB', lane: 0, s: 12, type: 'Car' },
      { roadId: 'LINK_AB', lane: 1, s: 28, type: 'Motorcycle' },
      { roadId: 'LINK_BA', lane: 0, s: 16, type: 'Bus' },
      { roadId: 'LINK_BA', lane: 1, s: 32, type: 'Car' },
      { roadId: 'B_N_IN', lane: 0, s: 18, type: 'Truck' },
      { roadId: 'B_N_IN', lane: 1, s: 30, type: 'Car' },
      { roadId: 'B_S_IN', lane: 0, s: 14, type: 'Car' },
      { roadId: 'B_S_IN', lane: 1, s: 26, type: 'Motorcycle' },
      { roadId: 'B_E_IN', lane: 0, s: 16, type: 'Car' },
      { roadId: 'B_E_IN', lane: 1, s: 28, type: 'Motorcycle' },
    ];

    for (const s of approachSamples) {
      const road = ROADS[s.roadId];
      if (!road) continue;
      const clampedS = Math.min(road.length - 6, Math.max(4, s.s));
      const vType = s.type ?? this.pickVehicleType();
      this.spawnVehicleAt(s.roadId, s.lane, vType, clampedS, true);
    }

    // Seed a few waiting pedestrians on both intersections so crosswalk waiting areas are populated
    this.spawnPedestrian('INT_A', 'N', 0);
    this.spawnPedestrian('INT_A', 'W', 1);
    this.spawnPedestrian('INT_A', 'S', 0);
    this.spawnPedestrian('INT_B', 'E', 0);
    this.spawnPedestrian('INT_B', 'S', 1);
  }

  private pickVehicleType(): SimVehicleType {
    const r = this.rng.next();
    let acc = 0;
    for (const type of ['Car', 'Motorcycle', 'Bus', 'Truck'] as SimVehicleType[]) {
      acc += VEHICLE_SPECS[type].spawnWeight;
      if (r <= acc) return type;
    }
    return 'Car';
  }

  private pickTurnIntent(lane: LaneIndex, roadId: string): TurnIntent {
    const allowed = allowedTurnsForLane(lane);
    // Favor continuing along the connecting link slightly for visible inter-junction trips
    const road = ROADS[roadId];
    const straightProb = road.id === 'A_W_IN' || road.id === 'B_E_IN' ? 0.68 : 0.56;
    return this.rng.next() < straightProb ? allowed[0] : allowed[1];
  }

  private buildRoute(startRoadId: string, lane: LaneIndex): { route: string[]; firstTurn: TurnIntent } {
    const route: string[] = [startRoadId];
    let currentRoadId = startRoadId;
    let firstTurn: TurnIntent = 'straight';

    for (let hop = 0; hop < 3; hop++) {
      const road = ROADS[currentRoadId];
      if (!road.toIntersection || !road.toApproach) break;
      const turn = this.pickTurnIntent(lane, currentRoadId);
      if (hop === 0) firstTurn = turn;
      const exitSide = resolveExitSide(road.toApproach, turn);
      const nextRoadId = INTERSECTIONS[road.toIntersection].outgoing[exitSide];
      route.push(nextRoadId);
      currentRoadId = nextRoadId;
      if (ROADS[currentRoadId].isExit) break;
    }
    return { route, firstTurn };
  }

  public spawnVehicleAt(
    roadId: string,
    lane: LaneIndex,
    type: SimVehicleType,
    s: number,
    allowInitialSpeed = false,
    overridePlan?: { route: string[]; firstTurn: TurnIntent },
  ): SimVehicleEntity | null {
    const road = ROADS[roadId];
    if (!road) return null;
    const spec = VEHICLE_SPECS[type];
    const clampedS = Math.max(spec.length * 0.5, Math.min(road.length - spec.length * 0.5, s));

    // Prevent overlapping with any existing vehicle on the same road & lane
    const minClearance = 2.6;
    for (const existing of this.vehicles) {
      if (existing.connectorKey === null && existing.roadId === roadId && existing.currentLane === lane) {
        const dist = Math.abs(existing.progress - clampedS);
        if (dist < (existing.length + spec.length) * 0.5 + minClearance) {
          return null;
        }
      }
    }

    const { route, firstTurn } = overridePlan ?? this.buildRoute(roadId, lane);
    const pose = sampleRoadLanePose(roadId, lane, clampedS);
    const numericId = this.nextVehicleNum++;
    const id = `VEH-${String(numericId).padStart(4, '0')}`;

    const entity: SimVehicleEntity = {
      id,
      numericId,
      type,
      variant: numericId,
      currentRoad: roadId,
      roadId,
      connectorKey: null,
      currentLane: lane,
      progress: clampedS,
      speed: allowInitialSpeed ? spec.maxSpeed * 0.55 : spec.maxSpeed * 0.4,
      maxSpeed: spec.maxSpeed,
      length: spec.length,
      width: spec.width,
      destination: route[route.length - 1],
      turnIntent: firstTurn,
      route,
      routeIndex: 0,
      arrivalTime: this.simTimeSec,
      waitingTime: 0,
      position: { x: pose.x, z: pose.z },
      prevPosition: { x: pose.x, z: pose.z },
      heading: pose.heading,
      prevHeading: pose.heading,
      braking: false,
      state: 'approaching',
      intersectionsCrossed: 0,
      usedConnectingLink: roadId === 'LINK_AB' || roadId === 'LINK_BA',
    };

    this.vehicles.push(entity);
    this.recordRoadArrival(roadId);
    return entity;
  }

  private recordRoadArrival(roadId: string) {
    let list = this.arrivalHistoryByRoad[roadId];
    if (!list) {
      list = [];
      this.arrivalHistoryByRoad[roadId] = list;
    }
    list.push(this.simTimeSec);
  }

  private getRollingArrivalRatePerMin(roadId: string): number {
    const windowSec = 30;
    const list = this.arrivalHistoryByRoad[roadId];
    if (!list || list.length === 0) return 0;
    const cutoff = this.simTimeSec - windowSec;
    while (list.length > 0 && list[0] < cutoff) {
      list.shift();
    }
    const effectiveWindow = Math.max(8, Math.min(windowSec, this.simTimeSec || 8));
    return (list.length / effectiveWindow) * 60;
  }

  private computeRoadDensity(roadId: string): number {
    const road = ROADS[roadId];
    if (!road) return 0;
    let occupiedMeters = 0;
    for (const v of this.vehicles) {
      if (v.connectorKey === null && v.roadId === roadId) {
        occupiedMeters += v.length + 2.0;
      }
    }
    const twoLaneCapacity = road.length * 2;
    return Math.min(1, occupiedMeters / Math.max(1, twoLaneCapacity));
  }

  public computeApproachMetrics(intId: IntersectionId): Record<CardinalDir, ApproachMetrics> {
    const intDef = INTERSECTIONS[intId];
    const c = this.controllers[intId];
    const out = {} as Record<CardinalDir, ApproachMetrics>;

    for (const dir of ['N', 'S', 'E', 'W'] as CardinalDir[]) {
      const roadId = intDef.incoming[dir];
      const axis: 'NS' | 'EW' = dir === 'N' || dir === 'S' ? 'NS' : 'EW';
      const cwId = `${intId}_CW_${dir}`;

      let queueLength = 0;
      let totalVehicles = 0;
      let waitSum = 0;
      let maxWaitSec = 0;

      for (const v of this.vehicles) {
        if (v.connectorKey === null && v.roadId === roadId) {
          totalVehicles += 1;
          waitSum += v.waitingTime;
          if (v.waitingTime > maxWaitSec) maxWaitSec = v.waitingTime;
          if (v.state === 'queued' || v.speed < 0.85) queueLength += 1;
        }
      }

      let pedestrianWaiting = 0;
      for (const p of this.pedestrians) {
        if (p.crosswalkId === cwId && p.state === 'waiting') pedestrianWaiting += 1;
      }

      // Connected-intersection downstream link pressure (straight continuation if link exists)
      const straightExitSide = resolveExitSide(dir, 'straight');
      const outgoingRoadId = intDef.outgoing[straightExitSide];
      const downstreamLinkDensity =
        outgoingRoadId === 'LINK_AB' || outgoingRoadId === 'LINK_BA'
          ? this.computeRoadDensity(outgoingRoadId)
          : 0;

      out[dir] = {
        approach: dir,
        roadId,
        queueLength,
        totalVehicles,
        arrivalRatePerMin: Number(this.getRollingArrivalRatePerMin(roadId).toFixed(1)),
        avgWaitSec: totalVehicles > 0 ? Number((waitSum / totalVehicles).toFixed(1)) : 0,
        maxWaitSec: Number(maxWaitSec.toFixed(1)),
        density: Number(this.computeRoadDensity(roadId).toFixed(2)),
        pedestrianWaiting,
        currentPhase: getSignalForAxis(c.phaseState, axis),
        timeSinceLastGreenSec: Number(
          (axis === 'NS' ? c.timeSinceGreenNS : c.timeSinceGreenEW).toFixed(1),
        ),
        downstreamLinkDensity: Number(downstreamLinkDensity.toFixed(2)),
      };
    }

    return out;
  }

  public spawnPedestrian(
    intersectionId: IntersectionId,
    side: CardinalDir,
    fromCorner: 0 | 1,
    overrideSpeed?: number,
  ): SimPedestrianEntity | null {
    const cw = CROSSWALKS_BY_INT[intersectionId].find((c) => c.side === side);
    if (!cw) return null;

    const waitingSameCorner = this.pedestrians.filter(
      (p) => p.crosswalkId === cw.id && p.state === 'waiting' && p.fromCorner === fromCorner,
    );
    if (waitingSameCorner.length >= 6) return null;

    const queueSlot = waitingSameCorner.length;
    const toCorner: 0 | 1 = fromCorner === 0 ? 1 : 0;
    const startPt = fromCorner === 0 ? cw.cornerA : cw.cornerB;
    const endPt = toCorner === 0 ? cw.cornerA : cw.cornerB;
    const dx = endPt.x - startPt.x;
    const dz = endPt.z - startPt.z;
    const mag = Math.hypot(dx, dz) || 1;
    const tx = dx / mag;
    const tz = dz / mag;
    // Place waiting pedestrians neatly back from the kerb in a compact waiting cluster
    const row = Math.floor(queueSlot / 2);
    const col = queueSlot % 2 === 0 ? -0.45 : 0.45;
    const perpX = -tz;
    const perpZ = tx;
    const x = startPt.x - tx * (0.4 + row * 0.65) + perpX * col;
    const z = startPt.z - tz * (0.4 + row * 0.65) + perpZ * col;

    const numericId = this.nextPedNum++;
    const ped: SimPedestrianEntity = {
      id: `PED-${String(numericId).padStart(4, '0')}`,
      numericId,
      intersectionId,
      crosswalkId: cw.id,
      fromCorner,
      toCorner,
      queueSlot,
      progress: 0,
      speed: overrideSpeed ?? this.rng.range(1.4, 1.65),
      length: cw.length,
      arrivalTime: this.simTimeSec,
      waitingTime: 0,
      state: 'waiting',
      position: { x, z },
      prevPosition: { x, z },
      heading: Math.atan2(tx, tz),
      shirtVariant: numericId % 6,
    };

    this.pedestrians.push(ped);
    return ped;
  }

  /**
   * Advances the simulation clock by `rawDt` seconds (scaled by `speedMultiplier`)
   * using fixed deterministic `FIXED_DT` steps.
   */
  public advanceFrame(rawDt: number): number {
    if (this.runState !== 'running') return 0;
    const clamped = Math.min(Math.max(0, rawDt), 0.12) * this.config.speedMultiplier;
    this.accumulator += clamped;
    let steps = 0;
    const maxStepsPerFrame = 8;
    while (this.accumulator >= FIXED_DT && steps < maxStepsPerFrame) {
      this.stepFixed(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    return this.accumulator / FIXED_DT;
  }

  /** Advances exactly `ticks` deterministic fixed steps (great for automated tests). */
  public stepTicks(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      this.stepFixed(FIXED_DT);
    }
  }

  /** Single deterministic fixed-timestep update. */
  public stepFixed(dt = FIXED_DT) {
    // Save previous positions for smooth visual interpolation in 3D renderer
    for (const v of this.vehicles) {
      v.prevPosition.x = v.position.x;
      v.prevPosition.z = v.position.z;
      v.prevHeading = v.heading;
    }
    for (const p of this.pedestrians) {
      p.prevPosition.x = p.position.x;
      p.prevPosition.z = p.position.z;
    }

    this.simTimeSec += dt;
    this.tickCount += 1;

    // 1. Fixed-timing signal state machines with hard pedestrian safety interlock
    this.updateSignals(dt);

    // 2. Deterministic vehicle & pedestrian arrivals
    this.updateSpawns(dt);

    // 3. Pedestrian queues & zebra crossings
    this.updatePedestrians(dt);

    // 4. Vehicle kinematics, car-following queues, signal compliance, and turn connectors
    this.updateVehicles(dt);

    // 5. Periodic safety invariant verification (every 5 ticks / 0.25s)
    if (this.tickCount % 5 === 0) {
      this.lastSafetyCheck = this.checkSafetyInvariants();
    }
  }

  private getCrossingPedCount(intId: IntersectionId): number {
    let count = 0;
    for (const p of this.pedestrians) {
      if (p.intersectionId === intId && p.state === 'crossing') count++;
    }
    return count;
  }

  private getWaitingPedCount(intId: IntersectionId): number {
    let count = 0;
    for (const p of this.pedestrians) {
      if (p.intersectionId === intId && p.state === 'waiting') count++;
    }
    return count;
  }

  private getInBoxVehicleCount(intId: IntersectionId): number {
    let count = 0;
    for (const v of this.vehicles) {
      if (v.connectorKey && TURN_CONNECTORS[v.connectorKey].intersectionId === intId) {
        count++;
      }
    }
    return count;
  }

  private findApproachingEmergency(
    intersectionId: IntersectionId,
  ): { axis: 'NS' | 'EW'; vehicle: SimVehicleEntity; distToLine: number } | null {
    let best: { axis: 'NS' | 'EW'; vehicle: SimVehicleEntity; distToLine: number } | null = null;

    for (const v of this.vehicles) {
      if (v.type !== 'Emergency') continue;

      if (v.connectorKey) {
        const c = TURN_CONNECTORS[v.connectorKey];
        if (c.intersectionId === intersectionId) {
          return {
            axis: c.fromApproach === 'N' || c.fromApproach === 'S' ? 'NS' : 'EW',
            vehicle: v,
            distToLine: 0,
          };
        }
        continue;
      }

      const road = ROADS[v.roadId];
      if (road.toIntersection === intersectionId && road.toApproach) {
        const distToLine = Math.max(0, road.length - (v.progress + v.length * 0.5));
        if (distToLine < 42 && (!best || distToLine < best.distToLine)) {
          best = {
            axis: road.toApproach === 'N' || road.toApproach === 'S' ? 'NS' : 'EW',
            vehicle: v,
            distToLine,
          };
        }
      }
    }

    return best;
  }

  private getEmergencyAxisForIntersection(intersectionId: IntersectionId): 'NS' | 'EW' | null {
    if (this.emergencyPriorityPaused) return null;
    return this.findApproachingEmergency(intersectionId)?.axis ?? null;
  }

  public getEmergencyPriorityRequests(): EmergencyPriorityRequest[] {
    return INTERSECTION_LIST.map((intDef) => {
      const c = this.controllers[intDef.id];
      const approaching = this.findApproachingEmergency(intDef.id);
      const crossingPedestrians = this.getCrossingPedCount(intDef.id);
      const waitingPedestrians = this.getWaitingPedCount(intDef.id);

      let queueAhead = 0;
      if (approaching && approaching.vehicle.connectorKey === null) {
        for (const v of this.vehicles) {
          if (
            v.id !== approaching.vehicle.id &&
            v.connectorKey === null &&
            v.roadId === approaching.vehicle.roadId &&
            v.progress > approaching.vehicle.progress
          ) {
            queueAhead += 1;
          }
        }
      }

      let status: EmergencyRequestStatus = 'NONE';
      if (approaching) {
        if (this.emergencyPriorityPaused) {
          status = 'PAUSED';
        } else if (this.config.signalMode !== 'adaptive') {
          status = 'FIXED_NO_PREEMPT';
        } else if (c.phaseState === 'PED_WALK' || c.phaseState === 'PED_CLEAR' || crossingPedestrians > 0) {
          status = 'PED_PROTECTED';
        } else if (
          (approaching.axis === 'NS' && c.phaseState === 'NS_GREEN') ||
          (approaching.axis === 'EW' && c.phaseState === 'EW_GREEN')
        ) {
          status = 'GRANTED_GREEN';
        } else {
          status = 'SAFE_CLEARANCE';
        }
      }

      return {
        intersectionId: intDef.id,
        intersectionName: intDef.name,
        requestedAxis: approaching?.axis ?? null,
        vehicleId: approaching?.vehicle.id ?? null,
        category: approaching?.vehicle.emergencyCategory ?? (approaching ? 'Ambulance' : null),
        distanceToLineMeters: approaching ? Number(approaching.distToLine.toFixed(1)) : null,
        queueAhead,
        crossingPedestrians,
        waitingPedestrians,
        currentPhaseState: c.phaseState,
        status,
      };
    });
  }

  private updateSignals(dt: number) {
    for (const intDef of INTERSECTION_LIST) {
      const c = this.controllers[intDef.id];
      let maxPedWaitSec = 0;
      for (const p of this.pedestrians) {
        if (p.intersectionId === intDef.id && p.state === 'waiting' && p.waitingTime > maxPedWaitSec) {
          maxPedWaitSec = p.waitingTime;
        }
      }

      const emergencyAxis = this.getEmergencyAxisForIntersection(intDef.id);
      const prevEmergencyAxis = this.lastEmergencyAxisByInt[intDef.id];
      if (emergencyAxis !== prevEmergencyAxis) {
        if (emergencyAxis) {
          this.pushEvent(
            'emergency',
            this.config.signalMode === 'adaptive'
              ? `${intDef.id}: Emergency priority engaged for ${emergencyAxis} corridor (waiting for safe clearance & crossing pedestrians).`
              : `${intDef.id}: Emergency vehicle detected on ${emergencyAxis} approach (Fixed-Time mode active; no preemption).`,
          );
        } else if (prevEmergencyAxis) {
          this.pushEvent('emergency', `${intDef.id}: Emergency corridor (${prevEmergencyAxis}) cleared.`);
        }
        this.lastEmergencyAxisByInt[intDef.id] = emergencyAxis;
      }

      this.strategy.update(
        c,
        {
          simTimeSec: this.simTimeSec,
          approachMetrics: this.computeApproachMetrics(intDef.id),
          waitingPedestrians: this.getWaitingPedCount(intDef.id),
          maxPedWaitSec,
          crossingPedestrians: this.getCrossingPedCount(intDef.id),
          inBoxVehicles: this.getInBoxVehicleCount(intDef.id),
          emergencyAxis,
          pedRequestActive: this.pedRequestPending[intDef.id],
        },
        dt,
      );

      if (c.phaseState === 'PED_WALK' && this.pedRequestPending[intDef.id]) {
        this.pedRequestPending[intDef.id] = false;
        this.pushEvent('pedestrian', `${intDef.id}: Requested pedestrian WALK phase started safely.`);
      }

      if (c.phaseState !== this.lastPhaseByInt[intDef.id]) {
        const fromPhase = this.lastPhaseByInt[intDef.id];
        this.phaseTransitionCount += 1;
        this.lastPhaseByInt[intDef.id] = c.phaseState;
        if (
          c.phaseState === 'NS_GREEN' ||
          c.phaseState === 'EW_GREEN' ||
          c.phaseState === 'PED_WALK'
        ) {
          const reason = c.lastDecision?.reason ? ` (${c.lastDecision.reason.replace(/_/g, ' ')})` : '';
          this.pushEvent('signal', `${intDef.id}: ${fromPhase} → ${c.phaseState}${reason}`);
        }
      }
    }
  }

  private updateSpawns(dt: number) {
    if (this.schedule) {
      // Strictly replay identical pre-generated arrival schedule
      while (
        this.nextScheduledVehIdx < this.schedule.vehicles.length &&
        this.schedule.vehicles[this.nextScheduledVehIdx].timeSec <= this.simTimeSec
      ) {
        const next = this.schedule.vehicles[this.nextScheduledVehIdx++];
        if (!this.pendingEntryByRoad[next.roadId]) {
          this.pendingEntryByRoad[next.roadId] = [];
        }
        this.pendingEntryByRoad[next.roadId].push(next);
      }

      // Attempt to release FIFO pending arrivals onto each outer approach when entry space exists
      for (const roadId of ENTRY_ROAD_IDS) {
        const queue = this.pendingEntryByRoad[roadId];
        if (!queue || queue.length === 0) continue;
        const head = queue[0];
        const s0 = VEHICLE_SPECS[head.type].length * 0.6;
        const plan = { route: head.route, firstTurn: head.turnIntent };
        const spawned =
          this.spawnVehicleAt(roadId, head.lane, head.type, s0, false, plan) ??
          this.spawnVehicleAt(roadId, head.lane === 0 ? 1 : 0, head.type, s0, false, plan);
        if (spawned) {
          // Account for any time spent waiting outside the road boundary due to spillback
          spawned.waitingTime = Math.max(0, this.simTimeSec - head.timeSec);
          spawned.arrivalTime = head.timeSec;
          queue.shift();
        }
      }

      while (
        this.nextScheduledPedIdx < this.schedule.pedestrians.length &&
        this.schedule.pedestrians[this.nextScheduledPedIdx].timeSec <= this.simTimeSec
      ) {
        const p = this.schedule.pedestrians[this.nextScheduledPedIdx++];
        this.spawnPedestrian(p.intersectionId, p.side, p.fromCorner, p.speed);
      }
      return;
    }

    // Standard live continuous spawning (used in interactive 3D mode)
    const maxNetworkVehicles = Math.round(118 * this.config.densityMultiplier);
    const nsMult = this.config.nsArrivalMultiplier ?? 1.0;
    const ewMult = this.config.ewArrivalMultiplier ?? 1.0;

    for (const roadId of ENTRY_ROAD_IDS) {
      const road = ROADS[roadId];
      const dirMult = road.toApproach === 'N' || road.toApproach === 'S' ? nsMult : ewMult;
      const effectiveRatePerSec =
        (Math.max(0, this.config.vehicleArrivalRatePerMin) / 60) *
        this.config.densityMultiplier *
        dirMult;
      this.spawnAccumByRoad[roadId] += effectiveRatePerSec * dt;
      if (this.spawnAccumByRoad[roadId] >= 1 && this.vehicles.length < maxNetworkVehicles) {
        const preferredLane: LaneIndex = this.rng.next() < 0.5 ? 0 : 1;
        const otherLane: LaneIndex = preferredLane === 0 ? 1 : 0;
        const lane: LaneIndex =
          this.isLaneBlocked(roadId, preferredLane) && !this.isLaneBlocked(roadId, otherLane)
            ? otherLane
            : preferredLane;
        const altLane: LaneIndex = lane === 0 ? 1 : 0;
        const type = this.pickVehicleType();
        const spawned = this.spawnVehicleAt(roadId, lane, type, VEHICLE_SPECS[type].length * 0.6);
        if (spawned) {
          this.spawnAccumByRoad[roadId] -= 1;
        } else {
          // Try alternate lane if blocked at entry
          const altSpawned = this.spawnVehicleAt(
            roadId,
            altLane,
            type,
            VEHICLE_SPECS[type].length * 0.6,
          );
          if (altSpawned) {
            this.spawnAccumByRoad[roadId] -= 1;
          } else {
            // Cap backlog so bursting doesn't happen after queue clears
            this.spawnAccumByRoad[roadId] = Math.min(this.spawnAccumByRoad[roadId], 1.5);
          }
        }
      }
    }

    // Pedestrian arrivals per intersection
    const pedRatePerSec = Math.max(0, this.config.pedestrianArrivalRatePerMin) / 60;
    const sides: readonly CardinalDir[] = ['N', 'S', 'E', 'W'];
    for (const intDef of INTERSECTION_LIST) {
      this.pedSpawnAccumByInt[intDef.id] += pedRatePerSec * dt;
      if (this.pedSpawnAccumByInt[intDef.id] >= 1) {
        const side = this.rng.pick(sides);
        const corner: 0 | 1 = this.rng.next() < 0.5 ? 0 : 1;
        this.spawnPedestrian(intDef.id, side, corner);
        this.pedSpawnAccumByInt[intDef.id] -= 1;
      }
    }
  }

  private updatePedestrians(dt: number) {
    const cwMap = new Map<string, CrosswalkDef>();
    for (const cw of CROSSWALKS) cwMap.set(cw.id, cw);

    const remaining: SimPedestrianEntity[] = [];
    for (const p of this.pedestrians) {
      const cw = cwMap.get(p.crosswalkId)!;
      const controller = this.controllers[p.intersectionId];
      const pedSig = getPedSignal(controller.phaseState);
      const startPt = p.fromCorner === 0 ? cw.cornerA : cw.cornerB;
      const endPt = p.toCorner === 0 ? cw.cornerA : cw.cornerB;
      const dx = endPt.x - startPt.x;
      const dz = endPt.z - startPt.z;
      const tx = dx / cw.length;
      const tz = dz / cw.length;

      if (p.state === 'waiting') {
        p.waitingTime += dt;
        // Pedestrians only step onto crosswalk during WALK when all vehicle signals are RED
        const allVehRed =
          getSignalForAxis(controller.phaseState, 'NS') === 'RED' &&
          getSignalForAxis(controller.phaseState, 'EW') === 'RED';
        const inBox = this.getInBoxVehicleCount(p.intersectionId);
        if (pedSig === 'WALK' && allVehRed && inBox === 0) {
          p.state = 'crossing';
          p.progress = 0;
        }
        remaining.push(p);
      } else if (p.state === 'crossing') {
        // Walk briskly slightly during CLEAR so pedestrians reach curb promptly
        const walkSpeed = pedSig === 'CLEAR' ? Math.max(p.speed, 1.75) : p.speed;
        p.progress += walkSpeed * dt;
        const laneJitter = ((p.numericId % 3) - 1) * 0.45;
        const perpX = -tz;
        const perpZ = tx;
        const clamped = Math.min(cw.length, p.progress);
        p.position.x = startPt.x + tx * clamped + perpX * laneJitter;
        p.position.z = startPt.z + tz * clamped + perpZ * laneJitter;
        p.heading = Math.atan2(tx, tz);

        if (p.progress >= cw.length) {
          p.state = 'arrived';
          this.completedPedestrians += 1;
          this.cumulativePedWait += p.waitingTime;
        } else {
          remaining.push(p);
        }
      }
    }
    this.pedestrians = remaining;
  }

  private getConnectorTurnForVehicle(v: SimVehicleEntity): TurnConnector | null {
    const road = ROADS[v.roadId];
    if (!road.toIntersection || !road.toApproach) return null;
    const key = connectorKey(road.toIntersection, road.toApproach, v.currentLane, v.turnIntent);
    return TURN_CONNECTORS[key] ?? null;
  }

  /**
   * Checks whether entering `connector` from the stop line is safe and conflict-free:
   *  - Zero pedestrians crossing any crosswalk at that intersection
   *  - Downstream receiving lane has enough clearance (no box spillback)
   *  - No conflicting vehicle currently occupying or about to overlap the path inside the box
   */
  private canEnterConnector(v: SimVehicleEntity, connector: TurnConnector): boolean {
    const intId = connector.intersectionId;
    const controller = this.controllers[intId];
    const road = ROADS[v.roadId];
    const axis: 'NS' | 'EW' = road.toApproach === 'N' || road.toApproach === 'S' ? 'NS' : 'EW';

    if (getSignalForAxis(controller.phaseState, axis) !== 'GREEN') return false;
    if (getPedSignal(controller.phaseState) !== 'DONT_WALK') return false;
    if (this.getCrossingPedCount(intId) > 0) return false;

    // 1. Downstream spillback check on receiving road
    const receiving = ROADS[connector.toRoadId];
    const minEntryClearance = v.length + 2.8;
    for (const o of this.vehicles) {
      if (o.id === v.id) continue;
      if (o.connectorKey === null && o.roadId === receiving.id && o.currentLane === connector.toLane) {
        if (o.progress - o.length * 0.5 < minEntryClearance) {
          return false;
        }
      }
      // Also check vehicles already leaving this connector into the same receiving lane
      if (o.connectorKey === connector.key) {
        if (o.progress - o.length * 0.5 < v.length * 0.5 + 2.4) {
          return false;
        }
      }
    }

    // 2. Right-turn yield to opposing straight/left traffic inside box or right at stop line
    if (connector.turn === 'right') {
      const opposingApproach: CardinalDir =
        connector.fromApproach === 'N'
          ? 'S'
          : connector.fromApproach === 'S'
            ? 'N'
            : connector.fromApproach === 'E'
              ? 'W'
              : 'E';
      for (const o of this.vehicles) {
        if (o.id === v.id) continue;
        if (o.connectorKey) {
          const oc = TURN_CONNECTORS[o.connectorKey];
          if (oc.intersectionId === intId && oc.fromApproach === opposingApproach) {
            return false;
          }
        } else if (
          ROADS[o.roadId].toIntersection === intId &&
          ROADS[o.roadId].toApproach === opposingApproach
        ) {
          const distToLine = ROADS[o.roadId].length - (o.progress + o.length * 0.5);
          if (o.turnIntent === 'straight' && distToLine < 14.0 && o.speed > 0.8) {
            return false;
          }
        }
      }
    }

    // 3. Full swept polyline conflict check against ALL vehicles currently inside the same box
    const mySampleCount = 10;
    for (const o of this.vehicles) {
      if (o.id === v.id || !o.connectorKey) continue;
      const oc = TURN_CONNECTORS[o.connectorKey];
      if (oc.intersectionId !== intId || oc.key === connector.key) continue;

      // Only check remaining path of `o` (from current progress to end of connector)
      const oRemainLen = Math.max(0, oc.length - o.progress);
      const oSteps = Math.max(2, Math.ceil(oRemainLen / 2.2));
      for (let i = 0; i <= mySampleCount; i++) {
        const sp = sampleConnectorPose(connector, (connector.length * i) / mySampleCount);
        const myDiscs = bodyDiscs(sp.x, sp.z, sp.heading, v.length, v.width);
        for (let j = 0; j <= oSteps; j++) {
          const os = o.progress + (oRemainLen * j) / oSteps;
          const op = sampleConnectorPose(oc, os);
          const otherDiscs = bodyDiscs(op.x, op.z, op.heading, o.length, o.width);
          if (discsOverlap(myDiscs, otherDiscs, 0.55)) {
            return false;
          }
        }
      }
    }

    return true;
  }

  private updateVehicles(dt: number) {
    // Group road vehicles by (roadId, lane) for deterministic front-to-back ordering
    const roadGroups = new Map<string, SimVehicleEntity[]>();
    const boxVehicles: SimVehicleEntity[] = [];

    for (const v of this.vehicles) {
      if (v.connectorKey) {
        boxVehicles.push(v);
      } else {
        const key = `${v.roadId}:${v.currentLane}`;
        let list = roadGroups.get(key);
        if (!list) {
          list = [];
          roadGroups.set(key, list);
        }
        list.push(v);
      }
    }

    // --- Step A: Advance vehicles currently inside intersection turn connectors ---
    // Sort furthest along first (deterministic tie-break on numericId)
    boxVehicles.sort((a, b) => b.progress - a.progress || a.numericId - b.numericId);
    for (const v of boxVehicles) {
      const connector = TURN_CONNECTORS[v.connectorKey!];
      const spec = VEHICLE_SPECS[v.type];
      let targetSpeed = connector.turn === 'straight' ? v.maxSpeed : Math.min(v.maxSpeed, 7.2);
      let braking = false;

      // Follow any leader on the SAME connector
      for (const o of boxVehicles) {
        if (o.id === v.id || o.connectorKey !== v.connectorKey) continue;
        if (o.progress > v.progress) {
          const gap = o.progress - o.length * 0.5 - (v.progress + v.length * 0.5);
          if (gap < 1.8) {
            targetSpeed = 0;
            braking = true;
          } else if (gap < 9.0) {
            targetSpeed = Math.min(targetSpeed, o.speed + (gap - 1.8) * 0.9);
            braking = true;
          }
        }
      }

      // Check tail vehicle on receiving road so we never rear-end right after exiting box
      const recvList = roadGroups.get(`${connector.toRoadId}:${connector.toLane}`);
      if (recvList && recvList.length > 0) {
        let minS = Infinity;
        let tailVeh: SimVehicleEntity | null = null;
        for (const o of recvList) {
          if (o.progress < minS) {
            minS = o.progress;
            tailVeh = o;
          }
        }
        if (tailVeh) {
          const gap = connector.length - v.progress + tailVeh.progress - tailVeh.length * 0.5 - v.length * 0.5;
          if (gap < 1.9) {
            targetSpeed = 0;
            braking = true;
          } else if (gap < 10.0) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, tailVeh.speed + (gap - 1.9) * 0.85));
            braking = true;
          }
        }
      }

      // Safety cross-check against any vehicle on a DIFFERENT connector right ahead
      const nextS = Math.min(connector.length, v.progress + Math.max(1.2, v.speed * dt + 0.8));
      const lookPose = sampleConnectorPose(connector, nextS);
      const lookDiscs = bodyDiscs(lookPose.x, lookPose.z, lookPose.heading, v.length, v.width);
      for (const o of boxVehicles) {
        if (o.id === v.id || !o.connectorKey || o.connectorKey === v.connectorKey) continue;
        const oc = TURN_CONNECTORS[o.connectorKey];
        if (!oc || oc.intersectionId !== connector.intersectionId) continue;
        const otherDiscs = bodyDiscs(o.position.x, o.position.z, o.heading, o.length, o.width);
        if (discsOverlap(lookDiscs, otherDiscs, 0.25)) {
          // Higher progress (or lower ID on tie) keeps moving to clear box
          const yieldToOther =
            o.progress > v.progress + 0.4 ||
            (Math.abs(o.progress - v.progress) <= 0.4 && o.numericId < v.numericId);
          if (yieldToOther) {
            targetSpeed = 0;
            braking = true;
          }
        }
      }

      v.speed = this.stepSpeed(v.speed, targetSpeed, spec.accel, spec.decel, dt);
      v.braking = braking || v.speed < 0.6;
      v.state = 'crossing';
      if (v.speed < 0.35) v.waitingTime += dt;
      v.progress += v.speed * dt;

      if (v.progress >= connector.length) {
        // Transition smoothly onto receiving road
        const overshoot = v.progress - connector.length;
        v.connectorKey = null;
        v.roadId = connector.toRoadId;
        v.currentRoad = connector.toRoadId;
        v.currentLane = connector.toLane;
        v.progress = Math.max(0, overshoot);
        v.intersectionsCrossed += 1;
        v.routeIndex += 1;
        if (v.roadId === 'LINK_AB' || v.roadId === 'LINK_BA') {
          v.usedConnectingLink = true;
        }
        this.recordRoadArrival(v.roadId);
        // Choose next turn intent if another intersection lies ahead
        const nextRoad = ROADS[v.roadId];
        if (nextRoad.toIntersection && nextRoad.toApproach) {
          const nextExit = v.route[v.routeIndex + 1];
          if (nextExit) {
            v.turnIntent = this.inferTurnFromExit(nextRoad.toIntersection, nextRoad.toApproach, nextExit);
          } else {
            v.turnIntent = this.pickTurnIntent(v.currentLane, v.roadId);
          }
          v.state = 'approaching';
        } else {
          v.state = 'exiting';
        }
        const pose = sampleRoadLanePose(v.roadId, v.currentLane, v.progress);
        v.position.x = pose.x;
        v.position.z = pose.z;
        v.heading = pose.heading;

        // Add to receiving lane group so tail collision checks stay exact this frame
        const rKey = `${v.roadId}:${v.currentLane}`;
        let list = roadGroups.get(rKey);
        if (!list) {
          list = [];
          roadGroups.set(rKey, list);
        }
        list.push(v);
      } else {
        const pose = sampleConnectorPose(connector, v.progress);
        v.position.x = pose.x;
        v.position.z = pose.z;
        v.heading = pose.heading;
      }
    }

    // --- Step B0: Safe lane-merge pre-pass for vehicles upstream of a blocked lane ---
    if (this.blockedLanes.size > 0) {
      for (const blockage of this.blockedLanes.values()) {
        const srcKey = `${blockage.roadId}:${blockage.lane}`;
        const srcList = roadGroups.get(srcKey);
        if (!srcList || srcList.length === 0) continue;

        const altLane: LaneIndex = blockage.lane === 0 ? 1 : 0;
        if (this.isLaneBlocked(blockage.roadId, altLane)) continue;

        const dstKey = `${blockage.roadId}:${altLane}`;
        let dstList = roadGroups.get(dstKey);
        if (!dstList) {
          dstList = [];
          roadGroups.set(dstKey, dstList);
        }

        const stayList: SimVehicleEntity[] = [];
        for (const v of srcList) {
          const frontBumper = v.progress + v.length * 0.5;
          const upstreamOfBarrier = frontBumper < blockage.s - 0.5;
          const withinMergeZone = blockage.s - frontBumper <= 26;

          if (upstreamOfBarrier && withinMergeZone) {
            let spaceClear = true;
            for (const o of dstList) {
              const gap = Math.abs(o.progress - v.progress);
              if (gap < (o.length + v.length) * 0.5 + 2.4) {
                spaceClear = false;
                break;
              }
            }
            if (spaceClear) {
              v.currentLane = altLane;
              // Keep 'straight' if vehicle intended straight (legal on both lanes); otherwise match new lane turns
              if (v.turnIntent !== 'straight' && v.type !== 'Emergency') {
                const allowed = allowedTurnsForLane(altLane);
                if (!allowed.includes(v.turnIntent)) {
                  v.turnIntent = 'straight';
                  const road = ROADS[v.roadId];
                  if (road.toIntersection && road.toApproach) {
                    const exitSide = resolveExitSide(road.toApproach, 'straight');
                    v.route = [v.roadId, INTERSECTIONS[road.toIntersection].outgoing[exitSide]];
                    v.routeIndex = 0;
                    v.destination = v.route[v.route.length - 1];
                  }
                }
              }
              dstList.push(v);
              continue;
            }
          }
          stayList.push(v);
        }

        if (stayList.length > 0) {
          roadGroups.set(srcKey, stayList);
        } else {
          roadGroups.delete(srcKey);
        }
      }
    }

    // --- Step B: Advance vehicles along straight road segments (front-most first) ---
    const enteredIds = new Set<string>();
    const roadKeys = Array.from(roadGroups.keys()).sort();

    for (const key of roadKeys) {
      const list = roadGroups.get(key)!;
      list.sort((a, b) => b.progress - a.progress || a.numericId - b.numericId);
      const road = ROADS[list[0].roadId];

      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        const spec = VEHICLE_SPECS[v.type];
        let targetSpeed = v.maxSpeed;
        let braking = false;
        let maxAllowedS = Infinity;

        // 0. Lane blockage barrier stop check (vehicles already past barrier continue forward)
        const blockage = this.blockedLanes.get(`${v.roadId}:${v.currentLane}`);
        if (blockage && v.progress + v.length * 0.5 < blockage.s - 0.5) {
          const barrierStopS = blockage.s - 2.0 - v.length * 0.5;
          const distToBarrier = barrierStopS - v.progress;
          maxAllowedS = Math.min(maxAllowedS, Math.max(v.progress, barrierStopS));
          if (distToBarrier <= 0.35) {
            targetSpeed = 0;
            braking = true;
          } else {
            const brakeSpeed = Math.sqrt(Math.max(0, 2 * spec.comfortDecel * distToBarrier));
            if (brakeSpeed < targetSpeed) {
              targetSpeed = brakeSpeed;
              braking = true;
            }
          }
        }

        // 1. Stop-line & intersection entry check for approaching roads
        if (road.toIntersection) {
          const connector = this.getConnectorTurnForVehicle(v);
          const distToStopLine = road.length - (v.progress + v.length * 0.5);
          const canEnter = connector ? this.canEnterConnector(v, connector) : false;

          if (!canEnter) {
            maxAllowedS = Math.min(maxAllowedS, road.length - v.length * 0.5);
            if (distToStopLine <= 0.35) {
              targetSpeed = 0;
              braking = true;
            } else {
              const brakeSpeed = Math.sqrt(Math.max(0, 2 * spec.comfortDecel * distToStopLine));
              if (brakeSpeed < targetSpeed) {
                targetSpeed = brakeSpeed;
                braking = true;
              }
            }
          }
        }

        // 2. Car-following headway check against leader in same lane
        if (i > 0) {
          const leader = list[i - 1];
          const safeGap = 1.9;
          const rawGap = leader.progress - leader.length * 0.5 - (v.progress + v.length * 0.5);
          const desiredGap = safeGap + v.speed * 0.55;
          maxAllowedS = Math.min(
            maxAllowedS,
            leader.progress - leader.length * 0.5 - safeGap - v.length * 0.5,
          );
          if (rawGap <= safeGap + 0.08 && leader.speed < 0.05) {
            targetSpeed = 0;
            braking = true;
          } else if (rawGap <= safeGap) {
            targetSpeed = 0;
            braking = true;
          } else if (rawGap < desiredGap + 8.0) {
            const avail = Math.max(0, rawGap - safeGap);
            const safeApproach = Math.sqrt(Math.max(0, leader.speed * leader.speed + 2 * spec.comfortDecel * avail));
            const follow = leader.speed + (avail - v.speed * 0.45) * 0.65;
            const capped = Math.max(0, Math.min(safeApproach, follow));
            if (capped < targetSpeed) {
              targetSpeed = capped;
              braking = true;
            }
          }
        }

        v.speed = this.stepSpeed(v.speed, targetSpeed, spec.accel, spec.decel, dt);
        if (targetSpeed === 0 && v.speed < 0.05) v.speed = 0;
        let nextProgress = v.progress + v.speed * dt;
        if (nextProgress > maxAllowedS) {
          nextProgress = Math.max(v.progress, maxAllowedS);
          v.speed = 0;
          braking = true;
        }
        v.progress = nextProgress;
        v.braking = braking || v.speed < 0.55;

        if (road.isExit) {
          v.state = 'exiting';
        } else if (v.speed < 0.35 && road.toIntersection) {
          v.state = 'queued';
        } else {
          v.state = 'approaching';
        }

        if (v.speed < 0.35) {
          v.waitingTime += dt;
        }

        // Enter intersection connector if front bumper crossed stop line and entry is cleared
        if (road.toIntersection && v.progress + v.length * 0.5 >= road.length - 0.1) {
          const connector = this.getConnectorTurnForVehicle(v);
          if (connector && this.canEnterConnector(v, connector)) {
            v.connectorKey = connector.key;
            v.currentRoad = connector.intersectionId;
            v.progress = Math.max(0, v.progress + v.length * 0.5 - road.length);
            v.state = 'crossing';
            enteredIds.add(v.id);
            const pose = sampleConnectorPose(connector, v.progress);
            v.position.x = pose.x;
            v.position.z = pose.z;
            v.heading = pose.heading;
            continue;
          }
        }

        const pose = sampleRoadLanePose(v.roadId, v.currentLane, Math.min(v.progress, road.length));
        v.position.x = pose.x;
        v.position.z = pose.z;
        v.heading = pose.heading;
      }
    }

    // --- Step C: Despawn vehicles that completed their destination exit road ---
    const remaining: SimVehicleEntity[] = [];
    for (const v of this.vehicles) {
      if (v.connectorKey === null && ROADS[v.roadId].isExit && v.progress >= ROADS[v.roadId].length - 0.5) {
        this.completedVehicles += 1;
        this.completedByType[v.type] += 1;
        this.cumulativeVehicleWait += v.waitingTime;
        if (v.usedConnectingLink) {
          this.completedLinkTrips += 1;
        }
      } else {
        remaining.push(v);
      }
    }
    this.vehicles = remaining;
    void enteredIds;
  }

  private inferTurnFromExit(
    intId: IntersectionId,
    fromApproach: CardinalDir,
    exitRoadId: string,
  ): TurnIntent {
    const intDef = INTERSECTIONS[intId];
    for (const turn of ['straight', 'left', 'right'] as TurnIntent[]) {
      const side = resolveExitSide(fromApproach, turn);
      if (intDef.outgoing[side] === exitRoadId) return turn;
    }
    return 'straight';
  }

  private stepSpeed(
    current: number,
    target: number,
    accel: number,
    decel: number,
    dt: number,
  ): number {
    if (current < target) {
      return Math.min(target, current + accel * dt);
    }
    return Math.max(target, current - decel * dt);
  }

  /**
   * Hard safety invariant checker executed periodically & in automated tests.
   * Ensures zero vehicle overlaps, zero vehicle-pedestrian conflicts, and zero
   * conflicting green signals.
   */
  public checkSafetyInvariants(): SafetyViolationReport {
    const vehicleOverlaps: string[] = [];
    const vehiclePedConflicts: string[] = [];
    const signalPhaseConflicts: string[] = [];

    // 1. Conflicting vehicle & pedestrian signal phases
    for (const intDef of INTERSECTION_LIST) {
      const c = this.controllers[intDef.id];
      const ns = getSignalForAxis(c.phaseState, 'NS');
      const ew = getSignalForAxis(c.phaseState, 'EW');
      const ped = getPedSignal(c.phaseState);

      if (ns !== 'RED' && ew !== 'RED') {
        signalPhaseConflicts.push(`${intDef.id}: NS=${ns} and EW=${ew} simultaneously`);
      }
      if ((ped === 'WALK' || ped === 'CLEAR') && (ns !== 'RED' || ew !== 'RED')) {
        signalPhaseConflicts.push(`${intDef.id}: ped=${ped} while NS=${ns}, EW=${ew}`);
      }
    }

    // 2. Pairwise vehicle overlap check (tolerance allows 0.12m visual grazing margin)
    for (let i = 0; i < this.vehicles.length; i++) {
      const a = this.vehicles[i];
      const aDiscs = bodyDiscs(a.position.x, a.position.z, a.heading, a.length, a.width);
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const b = this.vehicles[j];
        // Fast bounding-sphere early out
        const dx = a.position.x - b.position.x;
        const dz = a.position.z - b.position.z;
        const maxR = (a.length + b.length) * 0.55;
        if (dx * dx + dz * dz > maxR * maxR) continue;
        if (discsOverlap(aDiscs, bodyDiscs(b.position.x, b.position.z, b.heading, b.length, b.width), -0.18)) {
          vehicleOverlaps.push(`${a.id} overlaps ${b.id}`);
        }
      }
    }

    // 3. Vehicle-pedestrian conflict check (crossing pedestrians vs vehicles in intersection box)
    for (const p of this.pedestrians) {
      if (p.state !== 'crossing') continue;
      const c = this.controllers[p.intersectionId];
      if (
        getSignalForAxis(c.phaseState, 'NS') !== 'RED' ||
        getSignalForAxis(c.phaseState, 'EW') !== 'RED'
      ) {
        vehiclePedConflicts.push(`${p.id} crossing at ${p.intersectionId} during ${c.phaseState}`);
      }
      for (const v of this.vehicles) {
        if (!v.connectorKey) continue;
        const vc = TURN_CONNECTORS[v.connectorKey];
        if (vc.intersectionId !== p.intersectionId) continue;
        const dx = v.position.x - p.position.x;
        const dz = v.position.z - p.position.z;
        if (Math.hypot(dx, dz) < v.length * 0.5 + 0.5) {
          vehiclePedConflicts.push(`${v.id} conflicted with crossing ${p.id}`);
        }
      }
    }

    return {
      vehicleOverlaps,
      vehiclePedConflicts,
      signalPhaseConflicts,
      valid:
        vehicleOverlaps.length === 0 &&
        vehiclePedConflicts.length === 0 &&
        signalPhaseConflicts.length === 0,
    };
  }

  public getInterpolatedVehiclePose(v: SimVehicleEntity, alpha: number): {
    x: number;
    z: number;
    heading: number;
  } {
    const t = Math.max(0, Math.min(1, alpha));
    return {
      x: v.prevPosition.x + (v.position.x - v.prevPosition.x) * t,
      z: v.prevPosition.z + (v.position.z - v.prevPosition.z) * t,
      heading: lerpAngle(v.prevHeading, v.heading, t),
    };
  }

  public getInterpolatedPedPosition(p: SimPedestrianEntity, alpha: number): Vec2 {
    const t = Math.max(0, Math.min(1, alpha));
    return {
      x: p.prevPosition.x + (p.position.x - p.prevPosition.x) * t,
      z: p.prevPosition.z + (p.position.z - p.prevPosition.z) * t,
    };
  }

  public getMetrics(): TrafficMetricsSnapshot {
    const countsByType: Record<SimVehicleType, number> = {
      Car: 0,
      Motorcycle: 0,
      Bus: 0,
      Truck: 0,
      Emergency: 0,
    };
    let queuedVehicles = 0;
    let connectedLinkActive = 0;

    const nsQueue: Record<IntersectionId, number> = { INT_A: 0, INT_B: 0 };
    const ewQueue: Record<IntersectionId, number> = { INT_A: 0, INT_B: 0 };

    for (const v of this.vehicles) {
      countsByType[v.type] += 1;
      if (v.roadId === 'LINK_AB' || v.roadId === 'LINK_BA') {
        connectedLinkActive += 1;
      }
      if (v.state === 'queued' || (v.speed < 0.8 && v.connectorKey === null && ROADS[v.roadId].toIntersection)) {
        queuedVehicles += 1;
        const intId = ROADS[v.roadId].toIntersection;
        const app = ROADS[v.roadId].toApproach;
        if (intId && app) {
          if (app === 'N' || app === 'S') nsQueue[intId] += 1;
          else ewQueue[intId] += 1;
        }
      }
    }

    let waitingPedestrians = 0;
    let crossingPedestrians = 0;
    const pedWaitingBySideByInt: Record<IntersectionId, Record<CardinalDir, number>> = {
      INT_A: { N: 0, S: 0, E: 0, W: 0 },
      INT_B: { N: 0, S: 0, E: 0, W: 0 },
    };
    const cwSideMap = new Map<string, CardinalDir>();
    for (const cw of CROSSWALKS) cwSideMap.set(cw.id, cw.side);

    for (const p of this.pedestrians) {
      if (p.state === 'waiting') {
        waitingPedestrians += 1;
        const side = cwSideMap.get(p.crosswalkId);
        if (side) pedWaitingBySideByInt[p.intersectionId][side] += 1;
      } else if (p.state === 'crossing') {
        crossingPedestrians += 1;
      }
    }

    let pendingEntryVehicles = 0;
    let pendingEntryWait = 0;
    if (this.schedule) {
      for (const roadId of ENTRY_ROAD_IDS) {
        const q = this.pendingEntryByRoad[roadId];
        if (!q) continue;
        pendingEntryVehicles += q.length;
        for (const item of q) {
          pendingEntryWait += Math.max(0, this.simTimeSec - item.timeSec);
        }
      }
    }

    const totalWaitSample =
      this.cumulativeVehicleWait +
      this.vehicles.reduce((sum, v) => sum + v.waitingTime, 0) +
      pendingEntryWait;
    const totalVehSample = this.completedVehicles + this.vehicles.length + pendingEntryVehicles;
    const avgWaitSec = totalVehSample > 0 ? totalWaitSample / totalVehSample : 0;

    const totalPedWaitSample =
      this.cumulativePedWait + this.pedestrians.reduce((sum, p) => sum + p.waitingTime, 0);
    const totalPedSample = this.completedPedestrians + this.pedestrians.length;
    const avgPedWaitSec = totalPedSample > 0 ? totalPedWaitSample / totalPedSample : 0;

    const throughputPerHour =
      this.simTimeSec >= 1 ? Math.round(this.completedVehicles * (3600 / this.simTimeSec)) : 0;

    const buildIntSnap = (id: IntersectionId): IntersectionSignalSnapshot => {
      const def = INTERSECTIONS[id];
      const c = this.controllers[id];
      return {
        id,
        name: def.name,
        phaseState: c.phaseState,
        phaseElapsedSec: Number(c.phaseElapsed.toFixed(1)),
        phaseRemainingSec: Math.max(0, Number((c.phaseTargetDuration - c.phaseElapsed).toFixed(1))),
        nsPhase: getSignalForAxis(c.phaseState, 'NS'),
        ewPhase: getSignalForAxis(c.phaseState, 'EW'),
        pedestrianSignal: getPedSignal(c.phaseState),
        nsQueue: nsQueue[id],
        ewQueue: ewQueue[id],
        waitingPedestrians: this.getWaitingPedCount(id),
        crossingPedestrians: this.getCrossingPedCount(id),
        pedWaitingBySide: { ...pedWaitingBySideByInt[id] },
        pedRequestActive: this.pedRequestPending[id],
        emergencyPriorityAxis: this.getEmergencyAxisForIntersection(id),
        inBoxVehicles: this.getInBoxVehicleCount(id),
        safetyHoldActive: c.safetyHoldActive,
        approachMetrics: this.computeApproachMetrics(id),
        latestDecision: c.lastDecision,
        decisionLog: c.decisionLog.slice(0, 8),
      };
    };

    const safetyIssueCount =
      this.lastSafetyCheck.vehicleOverlaps.length +
      this.lastSafetyCheck.vehiclePedConflicts.length +
      this.lastSafetyCheck.signalPhaseConflicts.length;

    return {
      simTimeSec: Number(this.simTimeSec.toFixed(1)),
      tickCount: this.tickCount,
      seed: this.config.seed,
      signalMode: this.config.signalMode,
      controllerLabel: this.strategy.label,
      runState: this.runState,
      activeVehicles: this.vehicles.length,
      queuedVehicles: queuedVehicles + pendingEntryVehicles,
      pendingEntryVehicles,
      completedVehicles: this.completedVehicles,
      completedByType: { ...this.completedByType },
      throughputPerHour,
      connectedLinkActive,
      connectedLinkTripsCompleted: this.completedLinkTrips,
      totalWaitSec: Number(totalWaitSample.toFixed(1)),
      avgWaitSec: Number(avgWaitSec.toFixed(1)),
      waitingPedestrians,
      crossingPedestrians,
      completedPedestrians: this.completedPedestrians,
      totalPedWaitSec: Number(totalPedWaitSample.toFixed(1)),
      avgPedWaitSec: Number(avgPedWaitSec.toFixed(1)),
      phaseTransitionCount: this.phaseTransitionCount,
      activeEmergencyCount: countsByType.Emergency,
      activeScenarioId: this.activeScenarioId,
      blockedLanes: this.getBlockedLanes(),
      eventLog: this.getEventLog(),
      countsByType,
      intersections: {
        INT_A: buildIntSnap('INT_A'),
        INT_B: buildIntSnap('INT_B'),
      },
      safetyOk: this.lastSafetyCheck.valid,
      safetyIssueCount,
      emergencyPriorityPaused: this.emergencyPriorityPaused,
      emergencyRequests: this.getEmergencyPriorityRequests(),
    };
  }
}

/**
 * Runs both Fixed-Time Baseline and Adaptive Demand-Weighted controllers on the
 * exact same seed, road network, and traffic arrival scenario for fair comparison.
 */
export function runControllerBenchmark(
  baseConfig: Partial<SimulationConfig> = {},
  durationSec = 180,
): ControllerBenchmarkResult {
  const ticks = Math.max(20, Math.round(durationSec / FIXED_DT));
  const seed = baseConfig.seed ?? DEFAULT_SIM_CONFIG.seed;
  const vehicleArrivalRatePerMin =
    baseConfig.vehicleArrivalRatePerMin ?? DEFAULT_SIM_CONFIG.vehicleArrivalRatePerMin;
  const pedestrianArrivalRatePerMin =
    baseConfig.pedestrianArrivalRatePerMin ?? DEFAULT_SIM_CONFIG.pedestrianArrivalRatePerMin;
  const densityMultiplier = baseConfig.densityMultiplier ?? DEFAULT_SIM_CONFIG.densityMultiplier;
  const sharedSchedule = generateArrivalSchedule({
    seed,
    durationSec,
    vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin,
    densityMultiplier,
    nsArrivalMultiplier: baseConfig.nsArrivalMultiplier ?? 1.0,
    ewArrivalMultiplier: baseConfig.ewArrivalMultiplier ?? 1.0,
  });

  const fixedEngine = new TrafficNetworkEngine(
    {
      ...baseConfig,
      seed,
      vehicleArrivalRatePerMin,
      pedestrianArrivalRatePerMin,
      densityMultiplier,
      signalMode: 'fixed',
    },
    sharedSchedule,
  );
  const adaptiveEngine = new TrafficNetworkEngine(
    {
      ...baseConfig,
      seed,
      vehicleArrivalRatePerMin,
      pedestrianArrivalRatePerMin,
      densityMultiplier,
      signalMode: 'adaptive',
    },
    sharedSchedule,
  );

  let fixedSafe = true;
  let adaptiveSafe = true;
  for (let i = 0; i < ticks; i++) {
    fixedEngine.stepFixed(FIXED_DT);
    adaptiveEngine.stepFixed(FIXED_DT);
    if (i % 10 === 0) {
      if (!fixedEngine.checkSafetyInvariants().valid) fixedSafe = false;
      if (!adaptiveEngine.checkSafetyInvariants().valid) adaptiveSafe = false;
    }
  }

  const fm = fixedEngine.getMetrics();
  const am = adaptiveEngine.getMetrics();
  const waitReductionPct =
    fm.avgWaitSec > 0 ? Number((((fm.avgWaitSec - am.avgWaitSec) / fm.avgWaitSec) * 100).toFixed(1)) : 0;

  return {
    durationSec,
    seed,
    vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin,
    densityMultiplier,
    fixed: {
      avgWaitSec: fm.avgWaitSec,
      completedVehicles: fm.completedVehicles,
      linkTripsCompleted: fm.connectedLinkTripsCompleted,
      queuedVehiclesEnd: fm.queuedVehicles,
      pedsCompleted: fm.completedPedestrians,
      safetyOk: fixedSafe,
    },
    adaptive: {
      avgWaitSec: am.avgWaitSec,
      completedVehicles: am.completedVehicles,
      linkTripsCompleted: am.connectedLinkTripsCompleted,
      queuedVehiclesEnd: am.queuedVehicles,
      pedsCompleted: am.completedPedestrians,
      safetyOk: adaptiveSafe,
    },
    waitReductionPct,
    throughputDelta: am.completedVehicles - fm.completedVehicles,
  };
}
