import {
  DEFAULT_SIM_CONFIG,
  FIXED_DT,
  TrafficNetworkEngine,
  generateArrivalSchedule,
  type ArrivalSchedule,
  type IntersectionSignalSnapshot,
  type SimulationConfig,
} from './trafficEngine';
import {
  calcHigherBetterImprovement,
  calcLowerBetterImprovement,
} from './comparison';
import type { SimVehicleType } from './network';
import type {
  AnalyticsControllerResult,
  AnalyticsIntervalVolumePoint,
  AnalyticsMetricDelta,
  AnalyticsRunConfig,
  AnalyticsTimePoint,
  ApproachAnalyticsSnapshot,
  IntersectionAnalyticsSnapshot,
  SessionEmergencyStats,
  SignalPhaseDistribution,
  StoredSimulationSession,
} from '../types/analytics';

export const ANALYTICS_SCENARIO_CATALOG: AnalyticsRunConfig[] = [
  {
    scenarioId: 'balanced',
    scenarioLabel: 'Balanced Corridor',
    description: 'Symmetric N-S and E-W inflow (1.0x / 1.0x) with moderate pedestrian load.',
    seed: 202610,
    durationSec: 180,
    vehicleArrivalRatePerMin: 8,
    pedestrianArrivalRatePerMin: 10,
    nsArrivalMultiplier: 1.0,
    ewArrivalMultiplier: 1.0,
    densityMultiplier: 1.0,
    fixedNsGreenSec: 14,
    fixedEwGreenSec: 14,
    adaptiveMinGreenSec: 9,
    adaptiveMaxGreenSec: 28,
    includeEmergencyDrill: false,
    isSeededBaseline: true,
  },
  {
    scenarioId: 'ns_peak',
    scenarioLabel: 'N-S Peak Surge',
    description: 'Heavy North-South inflow (1.85x) against lighter East-West cross traffic (0.45x).',
    seed: 202611,
    durationSec: 180,
    vehicleArrivalRatePerMin: 8,
    pedestrianArrivalRatePerMin: 10,
    nsArrivalMultiplier: 1.85,
    ewArrivalMultiplier: 0.45,
    densityMultiplier: 1.0,
    fixedNsGreenSec: 14,
    fixedEwGreenSec: 14,
    adaptiveMinGreenSec: 9,
    adaptiveMaxGreenSec: 28,
    includeEmergencyDrill: true,
    emergencyCategory: 'Ambulance',
    isSeededBaseline: true,
  },
  {
    scenarioId: 'ew_corridor',
    scenarioLabel: 'E-W Arterial Rush',
    description: 'Heavy East-West main corridor rush (1.9x) linking INT-A and INT-B.',
    seed: 202612,
    durationSec: 180,
    vehicleArrivalRatePerMin: 8,
    pedestrianArrivalRatePerMin: 10,
    nsArrivalMultiplier: 0.45,
    ewArrivalMultiplier: 1.9,
    densityMultiplier: 1.0,
    fixedNsGreenSec: 14,
    fixedEwGreenSec: 14,
    adaptiveMinGreenSec: 9,
    adaptiveMaxGreenSec: 28,
    includeEmergencyDrill: true,
    emergencyCategory: 'Fire and Rescue',
    isSeededBaseline: true,
  },
  {
    scenarioId: 'ped_heavy',
    scenarioLabel: 'High Pedestrian Load',
    description: 'Elevated urban crosswalk demand (22 ped/min) testing protected WALK intervals.',
    seed: 202613,
    durationSec: 180,
    vehicleArrivalRatePerMin: 8,
    pedestrianArrivalRatePerMin: 22,
    nsArrivalMultiplier: 1.2,
    ewArrivalMultiplier: 0.8,
    densityMultiplier: 1.0,
    fixedNsGreenSec: 14,
    fixedEwGreenSec: 14,
    adaptiveMinGreenSec: 9,
    adaptiveMaxGreenSec: 28,
    includeEmergencyDrill: false,
    isSeededBaseline: true,
  },
];

const DIRS = ['N', 'S', 'E', 'W'] as const;
const INT_IDS = ['INT_A', 'INT_B'] as const;

function r1(n: number): number {
  return Number(n.toFixed(1));
}
function r2(n: number): number {
  return Number(n.toFixed(2));
}

function emptyPhaseDist(): SignalPhaseDistribution {
  return {
    nsGreenSec: 0,
    ewGreenSec: 0,
    pedWalkSec: 0,
    clearanceAmberSec: 0,
    allRedSec: 0,
    totalSec: 0,
  };
}

function addPhaseSample(dist: SignalPhaseDistribution, state: IntersectionSignalSnapshot['phaseState'], dt: number) {
  if (state === 'NS_GREEN') dist.nsGreenSec += dt;
  else if (state === 'EW_GREEN') dist.ewGreenSec += dt;
  else if (state === 'PED_WALK') dist.pedWalkSec += dt;
  else if (state === 'NS_AMBER' || state === 'EW_AMBER' || state === 'PED_CLEAR') {
    dist.clearanceAmberSec += dt;
  } else {
    dist.allRedSec += dt;
  }
  dist.totalSec += dt;
}

function roundPhaseDist(d: SignalPhaseDistribution): SignalPhaseDistribution {
  return {
    nsGreenSec: r1(d.nsGreenSec),
    ewGreenSec: r1(d.ewGreenSec),
    pedWalkSec: r1(d.pedWalkSec),
    clearanceAmberSec: r1(d.clearanceAmberSec),
    allRedSec: r1(d.allRedSec),
    totalSec: r1(d.totalSec),
  };
}

function combinePhaseDist(a: SignalPhaseDistribution, b: SignalPhaseDistribution): SignalPhaseDistribution {
  return roundPhaseDist({
    nsGreenSec: a.nsGreenSec + b.nsGreenSec,
    ewGreenSec: a.ewGreenSec + b.ewGreenSec,
    pedWalkSec: a.pedWalkSec + b.pedWalkSec,
    clearanceAmberSec: a.clearanceAmberSec + b.clearanceAmberSec,
    allRedSec: a.allRedSec + b.allRedSec,
    totalSec: a.totalSec + b.totalSec,
  });
}

interface ApproachAccum {
  densitySum: number;
  densityPeak: number;
  queueSum: number;
  queuePeak: number;
  waitSum: number;
  arrRateSum: number;
  pedWaitSum: number;
}

interface IntersectionAccum {
  densitySum: number;
  densityPeak: number;
  queueSum: number;
  queuePeak: number;
  waitSum: number;
  samples: number;
  prevPhase: string;
  transitions: number;
  phaseDist: SignalPhaseDistribution;
  approaches: Record<'N' | 'S' | 'E' | 'W', ApproachAccum>;
}

function createIntAccum(initialPhase: string): IntersectionAccum {
  const makeAp = (): ApproachAccum => ({
    densitySum: 0,
    densityPeak: 0,
    queueSum: 0,
    queuePeak: 0,
    waitSum: 0,
    arrRateSum: 0,
    pedWaitSum: 0,
  });
  return {
    densitySum: 0,
    densityPeak: 0,
    queueSum: 0,
    queuePeak: 0,
    waitSum: 0,
    samples: 0,
    prevPhase: initialPhase,
    transitions: 0,
    phaseDist: emptyPhaseDist(),
    approaches: { N: makeAp(), S: makeAp(), E: makeAp(), W: makeAp() },
  };
}

function sampleIntersectionAccum(acc: IntersectionAccum, snap: IntersectionSignalSnapshot, sampleDt: number) {
  addPhaseSample(acc.phaseDist, snap.phaseState, sampleDt);
  if (snap.phaseState !== acc.prevPhase) {
    acc.transitions += 1;
    acc.prevPhase = snap.phaseState;
  }
  const intQ = snap.nsQueue + snap.ewQueue;
  let intDensSum = 0;
  let intWaitSum = 0;
  for (const dir of DIRS) {
    const ap = snap.approachMetrics[dir];
    const apAcc = acc.approaches[dir];
    const densPct = Math.min(100, Math.max(0, ap.density * 100));
    apAcc.densitySum += densPct;
    if (densPct > apAcc.densityPeak) apAcc.densityPeak = densPct;
    apAcc.queueSum += ap.queueLength;
    if (ap.queueLength > apAcc.queuePeak) apAcc.queuePeak = ap.queueLength;
    apAcc.waitSum += ap.avgWaitSec;
    apAcc.arrRateSum += ap.arrivalRatePerMin;
    apAcc.pedWaitSum += ap.pedestrianWaiting;
    intDensSum += densPct;
    intWaitSum += ap.avgWaitSec;
  }
  const avgIntDens = intDensSum / 4;
  acc.densitySum += avgIntDens;
  if (avgIntDens > acc.densityPeak) acc.densityPeak = avgIntDens;
  acc.queueSum += intQ;
  if (intQ > acc.queuePeak) acc.queuePeak = intQ;
  acc.waitSum += intWaitSum / 4;
  acc.samples += 1;
}

function finalizeIntSnapshot(
  id: 'INT_A' | 'INT_B',
  name: string,
  acc: IntersectionAccum,
): IntersectionAnalyticsSnapshot {
  const n = Math.max(1, acc.samples);
  const approaches = {} as Record<'N' | 'S' | 'E' | 'W', ApproachAnalyticsSnapshot>;
  for (const dir of DIRS) {
    const a = acc.approaches[dir];
    approaches[dir] = {
      approach: dir,
      avgDensityPct: r1(a.densitySum / n),
      peakDensityPct: r1(a.densityPeak),
      avgQueueVeh: r1(a.queueSum / n),
      peakQueueVeh: a.queuePeak,
      avgWaitSec: r1(a.waitSum / n),
      arrivalRatePerMin: r1(a.arrRateSum / n),
      pedWaitingAvg: r1(a.pedWaitSum / n),
    };
  }
  return {
    id,
    name,
    avgDensityPct: r1(acc.densitySum / n),
    peakDensityPct: r1(acc.densityPeak),
    avgQueueVeh: r1(acc.queueSum / n),
    peakQueueVeh: acc.queuePeak,
    avgWaitSec: r1(acc.waitSum / n),
    phaseDistribution: roundPhaseDist(acc.phaseDist),
    phaseTransitionCount: acc.transitions,
    approaches,
  };
}

function computeCongestionIndexPct(avgDensityPct: number, queuedVehicles: number): number {
  // Transparent composite: 60% carriageway occupancy % + 40% scaled queue pressure (0–35 veh mapped to 0–100%)
  const queuePressure = Math.min(100, (queuedVehicles / 35) * 100);
  return r1(Math.min(100, avgDensityPct * 0.6 + queuePressure * 0.4));
}

function buildComparisonDeltas(
  fixed: AnalyticsControllerResult,
  adaptive: AnalyticsControllerResult,
): AnalyticsMetricDelta[] {
  const defs: Array<{
    id: AnalyticsMetricDelta['id'];
    label: string;
    unit: string;
    direction: 'lower_better' | 'higher_better';
    fixedValue: number;
    adaptiveValue: number;
    definition: string;
  }> = [
    {
      id: 'avg_vehicle_wait',
      label: 'Average Vehicle Waiting Time',
      unit: 's',
      direction: 'lower_better',
      fixedValue: fixed.avgVehicleWaitSec,
      adaptiveValue: adaptive.avgVehicleWaitSec,
      definition: 'Mean stopped wait time (< 0.35 m/s) across all completed, active, and backlog vehicles.',
    },
    {
      id: 'completed_vehicles',
      label: 'Total Vehicles Completed',
      unit: 'veh',
      direction: 'higher_better',
      fixedValue: fixed.completedVehicles,
      adaptiveValue: adaptive.completedVehicles,
      definition: 'Vehicles that finished their assigned route and exited the two-intersection network.',
    },
    {
      id: 'max_queue',
      label: 'Maximum Queue Length',
      unit: 'veh',
      direction: 'lower_better',
      fixedValue: fixed.maxQueueLength,
      adaptiveValue: adaptive.maxQueueLength,
      definition: 'Peak simultaneous queued vehicle count sampled every 0.2s across all approaches.',
    },
    {
      id: 'avg_queue',
      label: 'Average Queue Length',
      unit: 'veh',
      direction: 'lower_better',
      fixedValue: fixed.avgQueueLength,
      adaptiveValue: adaptive.avgQueueLength,
      definition: 'Time-averaged simultaneous queued vehicles across the full simulation duration.',
    },
    {
      id: 'throughput_hr',
      label: 'Vehicle Throughput Rate',
      unit: 'veh/hr',
      direction: 'higher_better',
      fixedValue: fixed.throughputPerHour,
      adaptiveValue: adaptive.throughputPerHour,
      definition: 'Annualized corridor discharge rate: completedVehicles × (3600 / durationSec).',
    },
    {
      id: 'total_ped_wait',
      label: 'Total Pedestrian Waiting Time',
      unit: 's',
      direction: 'lower_better',
      fixedValue: fixed.totalPedestrianWaitSec,
      adaptiveValue: adaptive.totalPedestrianWaitSec,
      definition: 'Cumulative kerbside seconds waited by pedestrians before a protected WALK signal.',
    },
    {
      id: 'avg_ped_wait',
      label: 'Average Pedestrian Waiting Time',
      unit: 's',
      direction: 'lower_better',
      fixedValue: fixed.avgPedestrianWaitSec,
      adaptiveValue: adaptive.avgPedestrianWaitSec,
      definition: 'Mean kerbside waiting time per pedestrian across the simulation session.',
    },
    {
      id: 'completed_peds',
      label: 'Completed Pedestrian Crossings',
      unit: 'ped',
      direction: 'higher_better',
      fixedValue: fixed.completedPedestrians,
      adaptiveValue: adaptive.completedPedestrians,
      definition: 'Pedestrians who safely crossed zebra crosswalks during protected WALK intervals.',
    },
  ];

  return defs.map((d) => {
    const ch =
      d.direction === 'lower_better'
        ? calcLowerBetterImprovement(d.fixedValue, d.adaptiveValue)
        : calcHigherBetterImprovement(d.fixedValue, d.adaptiveValue);
    return {
      ...d,
      rawDiff: r2(d.adaptiveValue - d.fixedValue),
      pctChange: ch.pct,
      outcome: ch.outcome,
    };
  });
}

function buildObservations(
  cfg: AnalyticsRunConfig,
  fixed: AnalyticsControllerResult,
  adaptive: AnalyticsControllerResult,
  deltas: AnalyticsMetricDelta[],
  emStats: SessionEmergencyStats,
): { overallVerdict: 'adaptive_better' | 'fixed_better' | 'mixed'; observations: string[]; tradeoffs: string[] } {
  const byId = new Map(deltas.map((d) => [d.id, d]));
  const vehWait = byId.get('avg_vehicle_wait')!;
  const completed = byId.get('completed_vehicles')!;
  const avgQ = byId.get('avg_queue')!;
  const maxQ = byId.get('max_queue')!;
  const pedWait = byId.get('avg_ped_wait')!;
  const pedDone = byId.get('completed_peds')!;

  const improvedCount = deltas.filter((d) => d.outcome === 'improved').length;
  const deterioratedCount = deltas.filter((d) => d.outcome === 'deteriorated').length;

  let overallVerdict: 'adaptive_better' | 'fixed_better' | 'mixed' = 'mixed';
  if (
    vehWait.outcome === 'improved' &&
    completed.outcome !== 'deteriorated' &&
    improvedCount >= deterioratedCount
  ) {
    overallVerdict = 'adaptive_better';
  } else if (vehWait.outcome === 'deteriorated' && completed.outcome !== 'improved') {
    overallVerdict = 'fixed_better';
  }

  const observations: string[] = [];
  observations.push(
    `Simulation executed deterministically with seed ${cfg.seed} over ${cfg.durationSec}s on identical pre-generated vehicle and pedestrian arrival schedules (${improvedCount} of 8 metrics improved, ${deterioratedCount} deteriorated).`,
  );

  if (vehWait.outcome === 'improved') {
    observations.push(
      `Average vehicle wait decreased from ${fixed.avgVehicleWaitSec}s (Fixed-Time) to ${adaptive.avgVehicleWaitSec}s (Adaptive), saving ${Math.abs(vehWait.rawDiff).toFixed(1)}s/veh (${vehWait.pctChange?.toFixed(1)}%).`,
    );
  } else if (vehWait.outcome === 'deteriorated') {
    observations.push(
      `Average vehicle wait increased from ${fixed.avgVehicleWaitSec}s (Fixed-Time) to ${adaptive.avgVehicleWaitSec}s (Adaptive), +${Math.abs(vehWait.rawDiff).toFixed(1)}s/veh (${vehWait.pctChange?.toFixed(1)}%). Additional phase transitions (${adaptive.phaseTransitionCount} vs ${fixed.phaseTransitionCount}) add yellow/all-red lost time.`,
    );
  } else {
    observations.push(
      `Average vehicle wait was effectively tied between Fixed-Time (${fixed.avgVehicleWaitSec}s) and Adaptive (${adaptive.avgVehicleWaitSec}s).`,
    );
  }

  observations.push(
    `Queue length averaged ${adaptive.avgQueueLength} veh (peak ${adaptive.maxQueueLength}) under Adaptive versus ${fixed.avgQueueLength} veh (peak ${fixed.maxQueueLength}) under Fixed-Time (avg ${avgQ.pctChange === null ? 'N/A' : `${avgQ.pctChange >= 0 ? '+' : ''}${avgQ.pctChange.toFixed(1)}%`}, peak ${maxQ.pctChange === null ? 'N/A' : `${maxQ.pctChange >= 0 ? '+' : ''}${maxQ.pctChange.toFixed(1)}%`}).`,
  );

  const intADiff = r1(adaptive.intersections.INT_A.avgDensityPct - fixed.intersections.INT_A.avgDensityPct);
  const intBDiff = r1(adaptive.intersections.INT_B.avgDensityPct - fixed.intersections.INT_B.avgDensityPct);
  observations.push(
    `Intersection density averaged ${adaptive.intersections.INT_A.avgDensityPct}% at INT-A (${intADiff >= 0 ? '+' : ''}${intADiff} pts vs Fixed) and ${adaptive.intersections.INT_B.avgDensityPct}% at INT-B (${intBDiff >= 0 ? '+' : ''}${intBDiff} pts vs Fixed).`,
  );

  if (emStats.enabled && emStats.dispatchedCount > 0) {
    observations.push(
      `Simulated emergency drill (${emStats.category}) recorded ${emStats.adaptivePriorityGrants} safe priority green grant samples, ${emStats.adaptiveSafeClearances} clearance intervals, and ${emStats.adaptivePedProtectedHolds} pedestrian-protected holds without conflicting greens.`,
    );
  }

  observations.push(
    fixed.safetyOk && adaptive.safetyOk
      ? 'Zero signal phase conflicts, zero vehicle overlaps, and zero vehicle-pedestrian conflicts occurred in either run.'
      : `Safety invariants reported ${fixed.safetyIssueCount} issue(s) in Fixed-Time and ${adaptive.safetyIssueCount} issue(s) in Adaptive.`,
  );

  const tradeoffs: string[] = [];
  if (pedWait.outcome === 'deteriorated') {
    tradeoffs.push(
      `Pedestrian average wait rose from ${fixed.avgPedestrianWaitSec}s to ${adaptive.avgPedestrianWaitSec}s (${pedWait.pctChange?.toFixed(1)}%, ${adaptive.completedPedestrians} vs ${fixed.completedPedestrians} crossings) because adaptive control extended vehicle greens under asymmetric demand.`,
    );
  } else if (pedWait.outcome === 'improved') {
    tradeoffs.push(
      `Pedestrian average wait decreased from ${fixed.avgPedestrianWaitSec}s to ${adaptive.avgPedestrianWaitSec}s (${pedWait.pctChange?.toFixed(1)}%), with ${adaptive.completedPedestrians} crossings completed vs ${fixed.completedPedestrians} (${pedDone.pctChange === null ? 'N/A' : `${pedDone.pctChange >= 0 ? '+' : ''}${pedDone.pctChange.toFixed(1)}%`}).`,
    );
  }

  const ratio = cfg.nsArrivalMultiplier / Math.max(0.1, cfg.ewArrivalMultiplier);
  if (ratio >= 0.8 && ratio <= 1.25) {
    tradeoffs.push(
      'Balanced arrival rates naturally align well with equal fixed splits (14s/14s); adaptive gains typically become clearer during asymmetric peak surges.',
    );
  }

  if (completed.outcome === 'deteriorated') {
    tradeoffs.push(
      `Completed trips finished slightly lower under Adaptive (${adaptive.completedVehicles} vs ${fixed.completedVehicles}). Longer durations (300s+) reduce end-of-window vehicles still en route.`,
    );
  }

  if (tradeoffs.length === 0) {
    tradeoffs.push(
      'No significant metric regression occurred in this stored run. Re-run with additional seeds to verify consistency across stochastic demand.',
    );
  }

  return { overallVerdict, observations, tradeoffs };
}

/**
 * Executes a real, deterministic paired simulation (Fixed-Time vs Adaptive) on
 * identical arrival schedules and produces a complete stored analytics session.
 * Never fabricates predetermined improvement numbers.
 */
export function runAndRecordAnalyticsSession(rawConfig: AnalyticsRunConfig): StoredSimulationSession {
  const seed = Math.max(1, Math.floor(rawConfig.seed) >>> 0);
  const durationSec = Math.max(60, Math.min(600, Math.round(rawConfig.durationSec)));
  const sampleIntervalSec = Math.max(5, Math.min(30, rawConfig.sampleIntervalSec ?? 15));
  const fixedNsGreenSec = rawConfig.fixedNsGreenSec ?? 14;
  const fixedEwGreenSec = rawConfig.fixedEwGreenSec ?? 14;
  const adaptiveMinGreenSec = rawConfig.adaptiveMinGreenSec ?? 9;
  const adaptiveMaxGreenSec = rawConfig.adaptiveMaxGreenSec ?? 28;

  const schedule: ArrivalSchedule = generateArrivalSchedule({
    seed,
    durationSec,
    vehicleArrivalRatePerMin: rawConfig.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: rawConfig.pedestrianArrivalRatePerMin,
    densityMultiplier: rawConfig.densityMultiplier,
    nsArrivalMultiplier: rawConfig.nsArrivalMultiplier,
    ewArrivalMultiplier: rawConfig.ewArrivalMultiplier,
  });

  const sharedBase: Omit<SimulationConfig, 'signalMode'> = {
    seed,
    speedMultiplier: 1.0,
    densityMultiplier: rawConfig.densityMultiplier,
    vehicleArrivalRatePerMin: rawConfig.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: rawConfig.pedestrianArrivalRatePerMin,
    nsArrivalMultiplier: rawConfig.nsArrivalMultiplier,
    ewArrivalMultiplier: rawConfig.ewArrivalMultiplier,
    nsGreenSec: fixedNsGreenSec,
    ewGreenSec: fixedEwGreenSec,
    amberSec: DEFAULT_SIM_CONFIG.amberSec,
    allRedSec: DEFAULT_SIM_CONFIG.allRedSec,
    minPedWalkSec: DEFAULT_SIM_CONFIG.minPedWalkSec,
    pedClearSec: DEFAULT_SIM_CONFIG.pedClearSec,
    minGreenSec: adaptiveMinGreenSec,
    maxGreenSec: adaptiveMaxGreenSec,
    starvationThresholdSec: DEFAULT_SIM_CONFIG.starvationThresholdSec,
  };

  const fixedEngine = new TrafficNetworkEngine({ ...sharedBase, signalMode: 'fixed' }, schedule);
  const adaptiveEngine = new TrafficNetworkEngine({ ...sharedBase, signalMode: 'adaptive' }, schedule);

  const f0 = fixedEngine.getMetrics();
  const a0 = adaptiveEngine.getMetrics();
  const fAcc: Record<'INT_A' | 'INT_B', IntersectionAccum> = {
    INT_A: createIntAccum(f0.intersections.INT_A.phaseState),
    INT_B: createIntAccum(f0.intersections.INT_B.phaseState),
  };
  const aAcc: Record<'INT_A' | 'INT_B', IntersectionAccum> = {
    INT_A: createIntAccum(a0.intersections.INT_A.phaseState),
    INT_B: createIntAccum(a0.intersections.INT_B.phaseState),
  };

  const totalTicks = Math.round(durationSec / FIXED_DT);
  const sampleEveryTicks = Math.max(1, Math.round(sampleIntervalSec / FIXED_DT));
  const phaseSampleTicks = 4; // 0.2s resolution
  const phaseSampleDt = phaseSampleTicks * FIXED_DT;
  const drillTick = Math.round((Math.min(durationSec * 0.35, 60)) / FIXED_DT);

  let emergencyDispatched = false;
  let emergencyGrants = 0;
  let emergencyClearances = 0;
  let emergencyPedHolds = 0;
  let fixedEmGrants = 0;

  let fixedMaxQ = 0;
  let fixedQSum = 0;
  let adaptiveMaxQ = 0;
  let adaptiveQSum = 0;
  let qSamples = 0;
  let fixedSafe = true;
  let adaptiveSafe = true;
  let fixedMaxIssues = 0;
  let adaptiveMaxIssues = 0;

  const timeSeries: AnalyticsTimePoint[] = [];
  const volumeByInterval: AnalyticsIntervalVolumePoint[] = [];
  let prevFixedDone = 0;
  let prevAdaptiveDone = 0;
  let prevAdaptiveByType: Record<SimVehicleType, number> = { Car: 0, Motorcycle: 0, Bus: 0, Truck: 0, Emergency: 0 };
  let prevBucketSec = 0;

  const meanDensPct = (m: ReturnType<TrafficNetworkEngine['getMetrics']>, id: 'INT_A' | 'INT_B') => {
    const intM = m.intersections[id].approachMetrics;
    return r1(((intM.N.density + intM.S.density + intM.E.density + intM.W.density) / 4) * 100);
  };

  timeSeries.push({
    timeSec: 0,
    label: '0s',
    fixedAvgWaitSec: 0,
    adaptiveAvgWaitSec: 0,
    fixedQueueLength: 0,
    adaptiveQueueLength: 0,
    fixedThroughputPerHr: 0,
    adaptiveThroughputPerHr: 0,
    fixedCompletedVehicles: 0,
    adaptiveCompletedVehicles: 0,
    fixedCongestionPct: 0,
    adaptiveCongestionPct: 0,
    fixedAvgPedWaitSec: 0,
    adaptiveAvgPedWaitSec: 0,
    fixedIntAQueue: 0,
    adaptiveIntAQueue: 0,
    fixedIntBQueue: 0,
    adaptiveIntBQueue: 0,
    fixedIntADensityPct: 0,
    adaptiveIntADensityPct: 0,
    fixedIntBDensityPct: 0,
    adaptiveIntBDensityPct: 0,
  });

  const emCategory = rawConfig.emergencyCategory ?? 'Ambulance';

  for (let tick = 1; tick <= totalTicks; tick++) {
    if (rawConfig.includeEmergencyDrill && !emergencyDispatched && tick === drillTick) {
      const fUnit = fixedEngine.dispatchEmergencyVehicle('A_W_IN', { category: emCategory });
      const aUnit = adaptiveEngine.dispatchEmergencyVehicle('A_W_IN', { category: emCategory });
      if (fUnit || aUnit) emergencyDispatched = true;
    }

    fixedEngine.stepFixed(FIXED_DT);
    adaptiveEngine.stepFixed(FIXED_DT);

    if (tick % phaseSampleTicks === 0) {
      const fm = fixedEngine.getMetrics();
      const am = adaptiveEngine.getMetrics();
      if (fm.queuedVehicles > fixedMaxQ) fixedMaxQ = fm.queuedVehicles;
      if (am.queuedVehicles > adaptiveMaxQ) adaptiveMaxQ = am.queuedVehicles;
      fixedQSum += fm.queuedVehicles;
      adaptiveQSum += am.queuedVehicles;
      qSamples += 1;

      for (const id of INT_IDS) {
        sampleIntersectionAccum(fAcc[id], fm.intersections[id], phaseSampleDt);
        sampleIntersectionAccum(aAcc[id], am.intersections[id], phaseSampleDt);
      }

      if (emergencyDispatched) {
        for (const req of am.emergencyRequests) {
          if (req.status === 'GRANTED_GREEN') emergencyGrants += 1;
          else if (req.status === 'SAFE_CLEARANCE') emergencyClearances += 1;
          else if (req.status === 'PED_PROTECTED') emergencyPedHolds += 1;
        }
        for (const req of fm.emergencyRequests) {
          if (req.status === 'GRANTED_GREEN') fixedEmGrants += 1;
        }
      }
    }

    if (tick % 20 === 0) {
      const fs = fixedEngine.checkSafetyInvariants();
      if (!fs.valid) {
        fixedSafe = false;
        const c = fs.vehicleOverlaps.length + fs.vehiclePedConflicts.length + fs.signalPhaseConflicts.length;
        if (c > fixedMaxIssues) fixedMaxIssues = c;
      }
      const as = adaptiveEngine.checkSafetyInvariants();
      if (!as.valid) {
        adaptiveSafe = false;
        const c = as.vehicleOverlaps.length + as.vehiclePedConflicts.length + as.signalPhaseConflicts.length;
        if (c > adaptiveMaxIssues) adaptiveMaxIssues = c;
      }
    }

    if (tick % sampleEveryTicks === 0 || tick === totalTicks) {
      const tSec = Math.round(tick * FIXED_DT);
      const fm = fixedEngine.getMetrics();
      const am = adaptiveEngine.getMetrics();

      const fADens = meanDensPct(fm, 'INT_A');
      const fBDens = meanDensPct(fm, 'INT_B');
      const aADens = meanDensPct(am, 'INT_A');
      const aBDens = meanDensPct(am, 'INT_B');

      timeSeries.push({
        timeSec: tSec,
        label: `${tSec}s`,
        fixedAvgWaitSec: fm.avgWaitSec,
        adaptiveAvgWaitSec: am.avgWaitSec,
        fixedQueueLength: fm.queuedVehicles,
        adaptiveQueueLength: am.queuedVehicles,
        fixedThroughputPerHr: Math.round(fm.completedVehicles * (3600 / Math.max(1, tSec))),
        adaptiveThroughputPerHr: Math.round(am.completedVehicles * (3600 / Math.max(1, tSec))),
        fixedCompletedVehicles: fm.completedVehicles,
        adaptiveCompletedVehicles: am.completedVehicles,
        fixedCongestionPct: computeCongestionIndexPct((fADens + fBDens) / 2, fm.queuedVehicles),
        adaptiveCongestionPct: computeCongestionIndexPct((aADens + aBDens) / 2, am.queuedVehicles),
        fixedAvgPedWaitSec: fm.avgPedWaitSec,
        adaptiveAvgPedWaitSec: am.avgPedWaitSec,
        fixedIntAQueue: fm.intersections.INT_A.nsQueue + fm.intersections.INT_A.ewQueue,
        adaptiveIntAQueue: am.intersections.INT_A.nsQueue + am.intersections.INT_A.ewQueue,
        fixedIntBQueue: fm.intersections.INT_B.nsQueue + fm.intersections.INT_B.ewQueue,
        adaptiveIntBQueue: am.intersections.INT_B.nsQueue + am.intersections.INT_B.ewQueue,
        fixedIntADensityPct: fADens,
        adaptiveIntADensityPct: aADens,
        fixedIntBDensityPct: fBDens,
        adaptiveIntBDensityPct: aBDens,
      });

      const spanSec = Math.max(1, tSec - prevBucketSec);
      const fDone = fm.completedVehicles - prevFixedDone;
      const aDone = am.completedVehicles - prevAdaptiveDone;
      volumeByInterval.push({
        bucket: `${prevBucketSec}–${tSec}s`,
        startSec: prevBucketSec,
        endSec: tSec,
        cars: Math.max(0, am.completedByType.Car - prevAdaptiveByType.Car),
        motorcycles: Math.max(0, am.completedByType.Motorcycle - prevAdaptiveByType.Motorcycle),
        buses: Math.max(0, am.completedByType.Bus - prevAdaptiveByType.Bus),
        trucks: Math.max(0, am.completedByType.Truck - prevAdaptiveByType.Truck),
        emergency: Math.max(0, am.completedByType.Emergency - prevAdaptiveByType.Emergency),
        fixedCompleted: fDone,
        adaptiveCompleted: aDone,
        fixedHourlyRate: Math.round(fDone * (3600 / spanSec)),
        adaptiveHourlyRate: Math.round(aDone * (3600 / spanSec)),
      });
      prevFixedDone = fm.completedVehicles;
      prevAdaptiveDone = am.completedVehicles;
      prevAdaptiveByType = { ...am.completedByType };
      prevBucketSec = tSec;
    }
  }

  const buildResult = (
    mode: 'fixed' | 'adaptive',
    engine: TrafficNetworkEngine,
    accs: Record<'INT_A' | 'INT_B', IntersectionAccum>,
    maxQ: number,
    qSum: number,
    safe: boolean,
    issues: number,
  ): AnalyticsControllerResult => {
    const m = engine.getMetrics();
    const intA = finalizeIntSnapshot('INT_A', 'Benz Circle (INT-A)', accs.INT_A);
    const intB = finalizeIntSnapshot('INT_B', 'MG Road Link (INT-B)', accs.INT_B);
    const avgDens = r1((intA.avgDensityPct + intB.avgDensityPct) / 2);
    const peakDens = r1(Math.max(intA.peakDensityPct, intB.peakDensityPct));
    const avgQ = qSamples > 0 ? r1(qSum / qSamples) : 0;

    return {
      mode,
      label: mode === 'fixed' ? 'Fixed-Time Baseline' : 'Adaptive Demand-Weighted',
      totalScheduledVehicles: schedule.vehicles.length + (emergencyDispatched ? 1 : 0),
      completedVehicles: m.completedVehicles,
      activeVehiclesEnd: m.activeVehicles,
      completedByType: { ...m.completedByType },
      avgVehicleWaitSec: m.avgWaitSec,
      totalVehicleWaitSec: m.totalWaitSec,
      maxQueueLength: maxQ,
      avgQueueLength: avgQ,
      throughputPerHour: Math.round(m.completedVehicles * (3600 / Math.max(1, durationSec))),
      totalPedestrianWaitSec: m.totalPedWaitSec,
      avgPedestrianWaitSec: m.avgPedWaitSec,
      completedPedestrians: m.completedPedestrians,
      waitingPedestriansEnd: m.waitingPedestrians,
      linkTripsCompleted: m.connectedLinkTripsCompleted,
      avgDensityPct: avgDens,
      peakDensityPct: peakDens,
      congestionIndexPct: computeCongestionIndexPct(avgDens, avgQ),
      phaseTransitionCount: intA.phaseTransitionCount + intB.phaseTransitionCount,
      safetyOk: safe && m.safetyOk,
      safetyIssueCount: issues,
      signalPhaseDistribution: combinePhaseDist(intA.phaseDistribution, intB.phaseDistribution),
      intersections: { INT_A: intA, INT_B: intB },
    };
  };

  const fixed = buildResult('fixed', fixedEngine, fAcc, fixedMaxQ, fixedQSum, fixedSafe, fixedMaxIssues);
  const adaptive = buildResult('adaptive', adaptiveEngine, aAcc, adaptiveMaxQ, adaptiveQSum, adaptiveSafe, adaptiveMaxIssues);
  const comparison = buildComparisonDeltas(fixed, adaptive);

  const emergencyStats: SessionEmergencyStats = {
    enabled: Boolean(rawConfig.includeEmergencyDrill),
    dispatchedCount: emergencyDispatched ? 1 : 0,
    category: emergencyDispatched ? emCategory : null,
    routeLabel: emergencyDispatched ? 'West → East (INT-A → INT-B)' : null,
    adaptivePriorityGrants: emergencyGrants,
    adaptiveSafeClearances: emergencyClearances,
    adaptivePedProtectedHolds: emergencyPedHolds,
    fixedPriorityGrants: fixedEmGrants,
    note: emergencyDispatched
      ? 'Counts reflect 0.2s controller samples during simulated emergency transit. Fixed-Time enforces no preemption.'
      : 'No emergency drill injected in this simulation session.',
  };

  const { overallVerdict, observations, tradeoffs } = buildObservations(
    rawConfig,
    fixed,
    adaptive,
    comparison,
    emergencyStats,
  );

  const nowIso = new Date().toISOString();
  return {
    sessionId: `SIM-${rawConfig.scenarioId.toUpperCase()}-${seed}-${durationSec}-${Date.now().toString(36).toUpperCase()}`,
    createdAtIso: nowIso,
    sessionDate: nowIso.slice(0, 10),
    scenarioId: rawConfig.scenarioId,
    scenarioLabel: rawConfig.scenarioLabel,
    description:
      rawConfig.description ??
      `Stored deterministic run (${durationSec}s, seed ${seed}, ${rawConfig.vehicleArrivalRatePerMin} veh/min base arrival).`,
    seed,
    durationSec,
    sampleIntervalSec,
    roadGeometry: '2 connected 4-way LHT intersections (INT-A Benz Circle ↔ INT-B MG Road Link, 76m spacing)',
    scheduleFingerprint: schedule.fingerprint,
    vehicleArrivalRatePerMin: rawConfig.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: rawConfig.pedestrianArrivalRatePerMin,
    nsArrivalMultiplier: rawConfig.nsArrivalMultiplier,
    ewArrivalMultiplier: rawConfig.ewArrivalMultiplier,
    densityMultiplier: rawConfig.densityMultiplier,
    fixedNsGreenSec,
    fixedEwGreenSec,
    adaptiveMinGreenSec,
    adaptiveMaxGreenSec,
    totalScheduledVehicles: schedule.vehicles.length + (emergencyDispatched ? 1 : 0),
    totalScheduledPedestrians: schedule.pedestrians.length,
    scheduledByType: { ...schedule.vehicleClassCounts },
    fixed,
    adaptive,
    comparison,
    timeSeries,
    volumeByInterval,
    emergencyStats,
    observations,
    tradeoffs,
    overallVerdict,
    source: 'STORED_SIMULATION',
    isSeededBaseline: Boolean(rawConfig.isSeededBaseline),
  };
}
