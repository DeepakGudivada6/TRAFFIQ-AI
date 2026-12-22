import {
  DEFAULT_SIM_CONFIG,
  FIXED_DT,
  TrafficNetworkEngine,
  generateArrivalSchedule,
  type ArrivalSchedule,
  type SimulationConfig,
} from './trafficEngine';
import type { SimVehicleType } from './network';

export type ComparisonPresetId = 'balanced' | 'ns_peak' | 'ew_corridor' | 'ped_heavy' | 'custom';

export interface ComparisonScenarioPreset {
  id: ComparisonPresetId;
  label: string;
  description: string;
  config: {
    seed: number;
    durationSec: number;
    vehicleArrivalRatePerMin: number;
    pedestrianArrivalRatePerMin: number;
    densityMultiplier: number;
    nsArrivalMultiplier: number;
    ewArrivalMultiplier: number;
    nsGreenSec: number;
    ewGreenSec: number;
    minGreenSec: number;
    maxGreenSec: number;
  };
}

export const COMPARISON_PRESETS: ComparisonScenarioPreset[] = [
  {
    id: 'balanced',
    label: 'Balanced Corridor',
    description: 'Equal arrival pressure on North-South and East-West approaches with moderate pedestrian demand.',
    config: {
      seed: 202610,
      durationSec: 180,
      vehicleArrivalRatePerMin: 8,
      pedestrianArrivalRatePerMin: 10,
      densityMultiplier: 1.0,
      nsArrivalMultiplier: 1.0,
      ewArrivalMultiplier: 1.0,
      nsGreenSec: 14,
      ewGreenSec: 14,
      minGreenSec: 9,
      maxGreenSec: 28,
    },
  },
  {
    id: 'ns_peak',
    label: 'N-S Peak Surge',
    description: 'Heavy morning inflow on North-South approaches (1.85x) vs lighter East-West cross traffic (0.45x).',
    config: {
      seed: 202611,
      durationSec: 180,
      vehicleArrivalRatePerMin: 8,
      pedestrianArrivalRatePerMin: 10,
      densityMultiplier: 1.0,
      nsArrivalMultiplier: 1.85,
      ewArrivalMultiplier: 0.45,
      nsGreenSec: 14,
      ewGreenSec: 14,
      minGreenSec: 9,
      maxGreenSec: 28,
    },
  },
  {
    id: 'ew_corridor',
    label: 'E-W Arterial Rush',
    description: 'Heavy East-West main corridor demand (1.9x) connecting INT-A and INT-B vs lighter side streets (0.45x).',
    config: {
      seed: 202612,
      durationSec: 180,
      vehicleArrivalRatePerMin: 8,
      pedestrianArrivalRatePerMin: 10,
      densityMultiplier: 1.0,
      nsArrivalMultiplier: 0.45,
      ewArrivalMultiplier: 1.9,
      nsGreenSec: 14,
      ewGreenSec: 14,
      minGreenSec: 9,
      maxGreenSec: 28,
    },
  },
  {
    id: 'ped_heavy',
    label: 'High Pedestrian Load',
    description: 'Dense urban crosswalk demand testing pedestrian phase scheduling without violating safety minimums.',
    config: {
      seed: 202613,
      durationSec: 180,
      vehicleArrivalRatePerMin: 8,
      pedestrianArrivalRatePerMin: 22,
      densityMultiplier: 1.0,
      nsArrivalMultiplier: 1.2,
      ewArrivalMultiplier: 0.8,
      nsGreenSec: 14,
      ewGreenSec: 14,
      minGreenSec: 9,
      maxGreenSec: 28,
    },
  },
];

export interface ComparisonExperimentConfig {
  presetId: ComparisonPresetId;
  scenarioLabel: string;
  seed: number;
  durationSec: number;
  sampleIntervalSec: number;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  densityMultiplier: number;
  nsArrivalMultiplier: number;
  ewArrivalMultiplier: number;
  nsGreenSec: number;
  ewGreenSec: number;
  minGreenSec: number;
  maxGreenSec: number;
  amberSec: number;
  allRedSec: number;
  minPedWalkSec: number;
  pedClearSec: number;
  starvationThresholdSec: number;
}

export const DEFAULT_COMPARISON_CONFIG: ComparisonExperimentConfig = {
  presetId: 'ns_peak',
  scenarioLabel: COMPARISON_PRESETS[1].label,
  seed: COMPARISON_PRESETS[1].config.seed,
  durationSec: COMPARISON_PRESETS[1].config.durationSec,
  sampleIntervalSec: 10,
  vehicleArrivalRatePerMin: COMPARISON_PRESETS[1].config.vehicleArrivalRatePerMin,
  pedestrianArrivalRatePerMin: COMPARISON_PRESETS[1].config.pedestrianArrivalRatePerMin,
  densityMultiplier: COMPARISON_PRESETS[1].config.densityMultiplier,
  nsArrivalMultiplier: COMPARISON_PRESETS[1].config.nsArrivalMultiplier,
  ewArrivalMultiplier: COMPARISON_PRESETS[1].config.ewArrivalMultiplier,
  nsGreenSec: COMPARISON_PRESETS[1].config.nsGreenSec,
  ewGreenSec: COMPARISON_PRESETS[1].config.ewGreenSec,
  minGreenSec: COMPARISON_PRESETS[1].config.minGreenSec,
  maxGreenSec: COMPARISON_PRESETS[1].config.maxGreenSec,
  amberSec: DEFAULT_SIM_CONFIG.amberSec,
  allRedSec: DEFAULT_SIM_CONFIG.allRedSec,
  minPedWalkSec: DEFAULT_SIM_CONFIG.minPedWalkSec,
  pedClearSec: DEFAULT_SIM_CONFIG.pedClearSec,
  starvationThresholdSec: DEFAULT_SIM_CONFIG.starvationThresholdSec,
};

export interface ControllerRunSummary {
  mode: 'fixed' | 'adaptive';
  label: string;
  avgVehicleWaitSec: number;
  totalVehicleWaitSec: number;
  completedVehicles: number;
  completedByType: Record<SimVehicleType, number>;
  maxQueueLength: number;
  avgQueueLength: number;
  throughputPerHour: number;
  totalPedestrianWaitSec: number;
  avgPedestrianWaitSec: number;
  completedPedestrians: number;
  linkTripsCompleted: number;
  activeVehiclesEnd: number;
  queuedVehiclesEnd: number;
  waitingPedestriansEnd: number;
  phaseTransitionCount: number;
  safetyOk: boolean;
  safetyIssueCount: number;
  intAEndQueue: number;
  intBEndQueue: number;
  intAEndWaitSec: number;
  intBEndWaitSec: number;
}

export interface ComparisonTimePoint {
  timeSec: number;
  label: string;
  // Waiting times
  fixedAvgWaitSec: number;
  adaptiveAvgWaitSec: number;
  fixedAvgPedWaitSec: number;
  adaptiveAvgPedWaitSec: number;
  // Queues
  fixedQueueLength: number;
  adaptiveQueueLength: number;
  // Cumulative completed vehicles
  fixedCompletedVehicles: number;
  adaptiveCompletedVehicles: number;
  // Interval flow (vehicles completed during this bin)
  fixedIntervalFlow: number;
  adaptiveIntervalFlow: number;
  // Annualized throughput rate (veh/hr) up to this timestamp
  fixedThroughputPerHr: number;
  adaptiveThroughputPerHr: number;
  // Active vehicles in network (flow occupancy)
  fixedActiveVehicles: number;
  adaptiveActiveVehicles: number;
  // Pedestrians completed cumulatively
  fixedCompletedPeds: number;
  adaptiveCompletedPeds: number;
  // Connected link trips completed
  fixedLinkTrips: number;
  adaptiveLinkTrips: number;
}

export type MetricDirection = 'lower_better' | 'higher_better';

export type MetricOutcome = 'improved' | 'deteriorated' | 'neutral' | 'na';

export interface PercentageChangeResult {
  pct: number | null; // positive = improvement, negative = deterioration
  outcome: MetricOutcome;
  formatted: string;
}

export interface MetricComparisonRow {
  id:
    | 'avg_vehicle_wait'
    | 'completed_vehicles'
    | 'max_queue'
    | 'avg_queue'
    | 'throughput_hr'
    | 'total_ped_wait'
    | 'avg_ped_wait'
    | 'completed_peds';
  label: string;
  unit: string;
  direction: MetricDirection;
  formulaLabel: string;
  definition: string;
  fixedValue: number;
  adaptiveValue: number;
  rawDiff: number; // adaptive - fixed
  change: PercentageChangeResult;
}

export interface VehicleClassComparisonPoint {
  vehicleClass: SimVehicleType;
  scheduled: number;
  fixedCompleted: number;
  adaptiveCompleted: number;
}

export interface ScenarioVerification {
  roadGeometry: string;
  seed: number;
  durationSec: number;
  fixedDtSec: number;
  totalTicks: number;
  scheduleFingerprint: string;
  totalScheduledVehicles: number;
  totalScheduledPedestrians: number;
  vehicleClassCounts: Record<SimVehicleType, number>;
  nsArrivalMultiplier: number;
  ewArrivalMultiplier: number;
  densityMultiplier: number;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  fixedStrategySummary: string;
  adaptiveStrategySummary: string;
  sharedConstraintsSummary: string;
}

export interface ComparisonExplanation {
  headline: string;
  overallVerdict: 'adaptive_better' | 'fixed_better' | 'mixed';
  summary: string;
  keyObservations: string[];
  tradeoffs: string[];
}

export interface ComparisonExperimentResult {
  runId: string;
  executedAtIso: string;
  config: ComparisonExperimentConfig;
  verification: ScenarioVerification;
  fixed: ControllerRunSummary;
  adaptive: ControllerRunSummary;
  metrics: MetricComparisonRow[];
  timeSeries: ComparisonTimePoint[];
  vehicleClasses: VehicleClassComparisonPoint[];
  explanation: ComparisonExplanation;
}

/**
 * Computes percentage improvement when LOWER values are better (wait time, queue length).
 * Formula: ((Fixed - Adaptive) / Fixed) * 100
 * Safely handles zero or non-finite baselines by returning null / "N/A".
 */
export function calcLowerBetterImprovement(
  fixedVal: number,
  adaptiveVal: number,
): PercentageChangeResult {
  if (!Number.isFinite(fixedVal) || !Number.isFinite(adaptiveVal) || fixedVal <= 0) {
    return { pct: null, outcome: 'na', formatted: 'N/A' };
  }
  const rawPct = ((fixedVal - adaptiveVal) / fixedVal) * 100;
  const pct = Number(rawPct.toFixed(1));
  if (Math.abs(pct) < 0.05) {
    return { pct: 0, outcome: 'neutral', formatted: '0.0%' };
  }
  return {
    pct,
    outcome: pct > 0 ? 'improved' : 'deteriorated',
    formatted: `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
  };
}

/**
 * Computes percentage improvement when HIGHER values are better (throughput, completed trips).
 * Formula: ((Adaptive - Fixed) / Fixed) * 100
 * Safely handles zero or non-finite baselines by returning null / "N/A".
 */
export function calcHigherBetterImprovement(
  fixedVal: number,
  adaptiveVal: number,
): PercentageChangeResult {
  if (!Number.isFinite(fixedVal) || !Number.isFinite(adaptiveVal) || fixedVal <= 0) {
    return { pct: null, outcome: 'na', formatted: 'N/A' };
  }
  const rawPct = ((adaptiveVal - fixedVal) / fixedVal) * 100;
  const pct = Number(rawPct.toFixed(1));
  if (Math.abs(pct) < 0.05) {
    return { pct: 0, outcome: 'neutral', formatted: '0.0%' };
  }
  return {
    pct,
    outcome: pct > 0 ? 'improved' : 'deteriorated',
    formatted: `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
  };
}

function round1(n: number): number {
  return Number(n.toFixed(1));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function buildMetricsRows(
  fixed: ControllerRunSummary,
  adaptive: ControllerRunSummary,
): MetricComparisonRow[] {
  const rows: Array<Omit<MetricComparisonRow, 'rawDiff' | 'change'>> = [
    {
      id: 'avg_vehicle_wait',
      label: 'Average Vehicle Waiting Time',
      unit: 's',
      direction: 'lower_better',
      formulaLabel: '((Fixed − Adaptive) / Fixed) × 100',
      definition:
        'Mean stopped wait time (< 0.35 m/s) across all completed, active, and spillback-queued vehicles.',
      fixedValue: fixed.avgVehicleWaitSec,
      adaptiveValue: adaptive.avgVehicleWaitSec,
    },
    {
      id: 'completed_vehicles',
      label: 'Total Vehicles Completed',
      unit: 'veh',
      direction: 'higher_better',
      formulaLabel: '((Adaptive − Fixed) / Fixed) × 100',
      definition:
        'Count of vehicles that traversed their assigned route and exited the two-intersection network.',
      fixedValue: fixed.completedVehicles,
      adaptiveValue: adaptive.completedVehicles,
    },
    {
      id: 'max_queue',
      label: 'Maximum Queue Length',
      unit: 'veh',
      direction: 'lower_better',
      formulaLabel: '((Fixed − Adaptive) / Fixed) × 100',
      definition:
        'Peak simultaneous count of stopped/queued vehicles observed across all approaches (including entry backlog).',
      fixedValue: fixed.maxQueueLength,
      adaptiveValue: adaptive.maxQueueLength,
    },
    {
      id: 'avg_queue',
      label: 'Average Queue Length',
      unit: 'veh',
      direction: 'lower_better',
      formulaLabel: '((Fixed − Adaptive) / Fixed) × 100',
      definition:
        'Time-averaged total queued vehicle count sampled every simulation tick across the corridor.',
      fixedValue: fixed.avgQueueLength,
      adaptiveValue: adaptive.avgQueueLength,
    },
    {
      id: 'throughput_hr',
      label: 'Total Vehicle Throughput',
      unit: 'veh/hr',
      direction: 'higher_better',
      formulaLabel: '((Adaptive − Fixed) / Fixed) × 100',
      definition:
        'Completed vehicles normalized to an hourly corridor discharge rate: completed × (3600 / durationSec).',
      fixedValue: fixed.throughputPerHour,
      adaptiveValue: adaptive.throughputPerHour,
    },
    {
      id: 'total_ped_wait',
      label: 'Total Pedestrian Waiting Time',
      unit: 's',
      direction: 'lower_better',
      formulaLabel: '((Fixed − Adaptive) / Fixed) × 100',
      definition:
        'Cumulative kerbside seconds waited by all pedestrians before stepping onto a protected WALK phase.',
      fixedValue: fixed.totalPedestrianWaitSec,
      adaptiveValue: adaptive.totalPedestrianWaitSec,
    },
    {
      id: 'avg_ped_wait',
      label: 'Average Pedestrian Waiting Time',
      unit: 's',
      direction: 'lower_better',
      formulaLabel: '((Fixed − Adaptive) / Fixed) × 100',
      definition:
        'Mean kerbside wait time across all completed, crossing, and currently waiting pedestrians.',
      fixedValue: fixed.avgPedestrianWaitSec,
      adaptiveValue: adaptive.avgPedestrianWaitSec,
    },
    {
      id: 'completed_peds',
      label: 'Completed Pedestrian Crossings',
      unit: 'ped',
      direction: 'higher_better',
      formulaLabel: '((Adaptive − Fixed) / Fixed) × 100',
      definition:
        'Total pedestrians who safely finished crossing zebra crosswalks during protected pedestrian intervals.',
      fixedValue: fixed.completedPedestrians,
      adaptiveValue: adaptive.completedPedestrians,
    },
  ];

  return rows.map((r) => ({
    ...r,
    rawDiff: round2(r.adaptiveValue - r.fixedValue),
    change:
      r.direction === 'lower_better'
        ? calcLowerBetterImprovement(r.fixedValue, r.adaptiveValue)
        : calcHigherBetterImprovement(r.fixedValue, r.adaptiveValue),
  }));
}

export function generateComparisonExplanation(
  config: ComparisonExperimentConfig,
  fixed: ControllerRunSummary,
  adaptive: ControllerRunSummary,
  metrics: MetricComparisonRow[],
): ComparisonExplanation {
  const byId = new Map(metrics.map((m) => [m.id, m]));
  const vehWait = byId.get('avg_vehicle_wait')!;
  const completed = byId.get('completed_vehicles')!;
  const maxQ = byId.get('max_queue')!;
  const avgQ = byId.get('avg_queue')!;
  const pedWait = byId.get('avg_ped_wait')!;
  const pedDone = byId.get('completed_peds')!;

  const improvedCount = metrics.filter((m) => m.change.outcome === 'improved').length;
  const deterioratedCount = metrics.filter((m) => m.change.outcome === 'deteriorated').length;

  let overallVerdict: ComparisonExplanation['overallVerdict'] = 'mixed';
  let headline = '';

  const vehWaitPct = vehWait.change.pct;
  const throughputPct = completed.change.pct;

  if (
    vehWait.change.outcome === 'improved' &&
    completed.change.outcome !== 'deteriorated' &&
    improvedCount >= deterioratedCount
  ) {
    overallVerdict = 'adaptive_better';
    headline = `Adaptive control lowered average vehicle wait by ${vehWaitPct?.toFixed(1)}% in this run`;
  } else if (
    vehWait.change.outcome === 'deteriorated' &&
    completed.change.outcome !== 'improved'
  ) {
    overallVerdict = 'fixed_better';
    headline = `Fixed-time baseline outperformed Adaptive on average vehicle wait by ${Math.abs(vehWaitPct ?? 0).toFixed(1)}%`;
  } else {
    overallVerdict = 'mixed';
    headline = 'Mixed outcome — Adaptive and Fixed-Time each led on different metrics';
  }

  const ratio = config.nsArrivalMultiplier / Math.max(0.1, config.ewArrivalMultiplier);
  const demandProfile =
    ratio > 1.25
      ? `skewed toward North-South approaches (${config.nsArrivalMultiplier.toFixed(2)}x vs ${config.ewArrivalMultiplier.toFixed(2)}x E-W)`
      : ratio < 0.8
        ? `skewed toward East-West approaches (${config.ewArrivalMultiplier.toFixed(2)}x vs ${config.nsArrivalMultiplier.toFixed(2)}x N-S)`
        : `symmetric across North-South and East-West approaches (${config.nsArrivalMultiplier.toFixed(2)}x vs ${config.ewArrivalMultiplier.toFixed(2)}x)`;

  const summary =
    `Using the exact same seed (${config.seed}), ${config.durationSec}s duration, and pre-generated arrival schedule (${demandProfile}), ` +
    `Adaptive recorded ${adaptive.avgVehicleWaitSec}s average vehicle wait versus ${fixed.avgVehicleWaitSec}s for Fixed-Time ` +
    `(${vehWait.change.formatted}) and completed ${adaptive.completedVehicles} vehicles versus ${fixed.completedVehicles} (${throughputPct === null ? 'N/A' : completed.change.formatted}). ` +
    `${improvedCount} of 8 measured metrics improved, ${deterioratedCount} deteriorated.`;

  const keyObservations: string[] = [];

  if (vehWait.change.outcome === 'improved') {
    keyObservations.push(
      `Vehicle wait fell from ${fixed.avgVehicleWaitSec}s to ${adaptive.avgVehicleWaitSec}s (${Math.abs(vehWait.rawDiff).toFixed(1)}s saved per vehicle) because green durations scaled with measured queue demand instead of expiring early on busy approaches.`,
    );
  } else if (vehWait.change.outcome === 'deteriorated') {
    keyObservations.push(
      `Vehicle wait rose from ${fixed.avgVehicleWaitSec}s to ${adaptive.avgVehicleWaitSec}s (+${Math.abs(vehWait.rawDiff).toFixed(1)}s). When demand is evenly balanced or pedestrian demand is high, adaptive switching introduces extra yellow/all-red lost time (${adaptive.phaseTransitionCount} transitions vs ${fixed.phaseTransitionCount} for fixed).`,
    );
  } else {
    keyObservations.push(
      `Average vehicle wait was essentially tied (${fixed.avgVehicleWaitSec}s fixed vs ${adaptive.avgVehicleWaitSec}s adaptive).`,
    );
  }

  keyObservations.push(
    `Queue length averaged ${adaptive.avgQueueLength} veh under Adaptive vs ${fixed.avgQueueLength} veh under Fixed-Time (${avgQ.change.formatted}), with peak queue ${adaptive.maxQueueLength} vs ${fixed.maxQueueLength} veh (${maxQ.change.formatted}).`,
  );

  if (Math.abs(adaptive.phaseTransitionCount - fixed.phaseTransitionCount) >= 2) {
    keyObservations.push(
      `Adaptive triggered ${adaptive.phaseTransitionCount} total phase transitions across INT-A and INT-B compared to ${fixed.phaseTransitionCount} under Fixed-Time, reflecting ${adaptive.phaseTransitionCount < fixed.phaseTransitionCount ? 'longer held greens on heavier corridors' : 'more frequent reallocation to clear growing queues or pedestrians'}.`,
    );
  }

  if (fixed.safetyOk && adaptive.safetyOk) {
    keyObservations.push(
      `Zero vehicle overlaps, zero vehicle-pedestrian conflicts, and zero conflicting green signals occurred in either run.`,
    );
  } else {
    keyObservations.push(
      `Safety check flagged ${fixed.safetyIssueCount} issue(s) in Fixed-Time and ${adaptive.safetyIssueCount} issue(s) in Adaptive.`,
    );
  }

  const tradeoffs: string[] = [];
  if (pedWait.change.outcome === 'deteriorated') {
    tradeoffs.push(
      `Pedestrian wait increased from ${fixed.avgPedestrianWaitSec}s to ${adaptive.avgPedestrianWaitSec}s (${pedWait.change.formatted}, ${adaptive.completedPedestrians} vs ${fixed.completedPedestrians} crossings completed) because adaptive held longer vehicle greens before releasing the crosswalk.`,
    );
  } else if (pedWait.change.outcome === 'improved') {
    tradeoffs.push(
      `Pedestrian wait also improved from ${fixed.avgPedestrianWaitSec}s to ${adaptive.avgPedestrianWaitSec}s (${pedWait.change.formatted}), completing ${adaptive.completedPedestrians} crossings vs ${fixed.completedPedestrians} (${pedDone.change.formatted}).`,
    );
  }

  if (ratio >= 0.8 && ratio <= 1.25) {
    tradeoffs.push(
      'Under balanced, uniform arrivals a well-tuned fixed-time cycle naturally approximates optimal splits, so adaptive gains are typically modest (or slightly negative if extra clearance intervals occur). Try the N-S Peak Surge or E-W Arterial Rush presets to observe asymmetric demand adaptation.',
    );
  }

  if (completed.change.outcome === 'deteriorated') {
    tradeoffs.push(
      `Total completed vehicles dipped slightly (${adaptive.completedVehicles} vs ${fixed.completedVehicles}). Vehicles still moving toward exits at t=${config.durationSec}s are excluded from completed throughput; longer durations (300s–600s) reduce end-of-window boundary effects.`,
    );
  }

  if (tradeoffs.length === 0) {
    tradeoffs.push(
      'No major metric regression appeared in this run. Re-running across additional seeds and longer windows (300s–600s) helps confirm consistency beyond a single stochastic sample.',
    );
  }

  return {
    headline,
    overallVerdict,
    summary,
    keyObservations,
    tradeoffs,
  };
}

function summarizeRun(
  mode: 'fixed' | 'adaptive',
  engine: TrafficNetworkEngine,
  durationSec: number,
  maxQueueLength: number,
  queueSum: number,
  queueSamples: number,
  everSafe: boolean,
  maxSafetyIssues: number,
): ControllerRunSummary {
  const m = engine.getMetrics();
  const throughputPerHour = Math.round(m.completedVehicles * (3600 / Math.max(1, durationSec)));
  const intA = m.intersections.INT_A;
  const intB = m.intersections.INT_B;
  const intAAvgWait =
    (['N', 'S', 'E', 'W'] as const).reduce((acc, d) => acc + intA.approachMetrics[d].avgWaitSec, 0) / 4;
  const intBAvgWait =
    (['N', 'S', 'E', 'W'] as const).reduce((acc, d) => acc + intB.approachMetrics[d].avgWaitSec, 0) / 4;

  return {
    mode,
    label: mode === 'fixed' ? 'Fixed-Time Baseline' : 'Adaptive Demand-Weighted',
    avgVehicleWaitSec: m.avgWaitSec,
    totalVehicleWaitSec: m.totalWaitSec,
    completedVehicles: m.completedVehicles,
    completedByType: { ...m.completedByType },
    maxQueueLength,
    avgQueueLength: queueSamples > 0 ? round1(queueSum / queueSamples) : 0,
    throughputPerHour,
    totalPedestrianWaitSec: m.totalPedWaitSec,
    avgPedestrianWaitSec: m.avgPedWaitSec,
    completedPedestrians: m.completedPedestrians,
    linkTripsCompleted: m.connectedLinkTripsCompleted,
    activeVehiclesEnd: m.activeVehicles,
    queuedVehiclesEnd: m.queuedVehicles,
    waitingPedestriansEnd: m.waitingPedestrians,
    phaseTransitionCount: m.phaseTransitionCount,
    safetyOk: everSafe && m.safetyOk,
    safetyIssueCount: maxSafetyIssues,
    intAEndQueue: intA.nsQueue + intA.ewQueue,
    intBEndQueue: intB.nsQueue + intB.ewQueue,
    intAEndWaitSec: round1(intAAvgWait),
    intBEndWaitSec: round1(intBAvgWait),
  };
}

/**
 * Executes two independent deterministic simulations (Fixed-Time Baseline vs.
 * Adaptive Demand-Weighted) on an IDENTICAL pre-generated traffic & pedestrian
 * arrival schedule, road network, random seed, and simulation duration.
 */
export function runComparisonExperiment(
  rawConfig: Partial<ComparisonExperimentConfig> = {},
): ComparisonExperimentResult {
  const config: ComparisonExperimentConfig = {
    ...DEFAULT_COMPARISON_CONFIG,
    ...rawConfig,
  };
  const seed = Math.max(1, Math.floor(config.seed) >>> 0);
  const durationSec = Math.max(60, Math.min(900, Math.round(config.durationSec)));
  const sampleIntervalSec = Math.max(5, Math.min(30, config.sampleIntervalSec || 10));
  config.seed = seed;
  config.durationSec = durationSec;
  config.sampleIntervalSec = sampleIntervalSec;

  const schedule: ArrivalSchedule = generateArrivalSchedule({
    seed,
    durationSec,
    vehicleArrivalRatePerMin: config.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: config.pedestrianArrivalRatePerMin,
    densityMultiplier: config.densityMultiplier,
    nsArrivalMultiplier: config.nsArrivalMultiplier,
    ewArrivalMultiplier: config.ewArrivalMultiplier,
  });

  const sharedBase: Omit<SimulationConfig, 'signalMode'> = {
    seed,
    speedMultiplier: 1.0,
    densityMultiplier: config.densityMultiplier,
    vehicleArrivalRatePerMin: config.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: config.pedestrianArrivalRatePerMin,
    nsArrivalMultiplier: config.nsArrivalMultiplier,
    ewArrivalMultiplier: config.ewArrivalMultiplier,
    nsGreenSec: config.nsGreenSec,
    ewGreenSec: config.ewGreenSec,
    amberSec: config.amberSec,
    allRedSec: config.allRedSec,
    minPedWalkSec: config.minPedWalkSec,
    pedClearSec: config.pedClearSec,
    minGreenSec: config.minGreenSec,
    maxGreenSec: config.maxGreenSec,
    starvationThresholdSec: config.starvationThresholdSec,
  };

  const fixedEngine = new TrafficNetworkEngine({ ...sharedBase, signalMode: 'fixed' }, schedule);
  const adaptiveEngine = new TrafficNetworkEngine({ ...sharedBase, signalMode: 'adaptive' }, schedule);

  const totalTicks = Math.round(durationSec / FIXED_DT);
  const sampleEveryTicks = Math.max(1, Math.round(sampleIntervalSec / FIXED_DT));

  let fixedMaxQ = 0;
  let fixedQSum = 0;
  let adaptiveMaxQ = 0;
  let adaptiveQSum = 0;
  let qSamples = 0;

  let fixedSafe = true;
  let adaptiveSafe = true;
  let fixedMaxIssues = 0;
  let adaptiveMaxIssues = 0;

  let prevFixedCompleted = 0;
  let prevAdaptiveCompleted = 0;

  const timeSeries: ComparisonTimePoint[] = [];

  // Record initial t=0 baseline snapshot
  const f0 = fixedEngine.getMetrics();
  const a0 = adaptiveEngine.getMetrics();
  timeSeries.push({
    timeSec: 0,
    label: '0s',
    fixedAvgWaitSec: f0.avgWaitSec,
    adaptiveAvgWaitSec: a0.avgWaitSec,
    fixedAvgPedWaitSec: f0.avgPedWaitSec,
    adaptiveAvgPedWaitSec: a0.avgPedWaitSec,
    fixedQueueLength: f0.queuedVehicles,
    adaptiveQueueLength: a0.queuedVehicles,
    fixedCompletedVehicles: 0,
    adaptiveCompletedVehicles: 0,
    fixedIntervalFlow: 0,
    adaptiveIntervalFlow: 0,
    fixedThroughputPerHr: 0,
    adaptiveThroughputPerHr: 0,
    fixedActiveVehicles: f0.activeVehicles,
    adaptiveActiveVehicles: a0.activeVehicles,
    fixedCompletedPeds: 0,
    adaptiveCompletedPeds: 0,
    fixedLinkTrips: 0,
    adaptiveLinkTrips: 0,
  });

  for (let tick = 1; tick <= totalTicks; tick++) {
    fixedEngine.stepFixed(FIXED_DT);
    adaptiveEngine.stepFixed(FIXED_DT);

    // Sample queue lengths every 4 ticks (0.2s) for exact peak & smooth average
    if (tick % 4 === 0) {
      const fq = fixedEngine.getMetrics().queuedVehicles;
      const aq = adaptiveEngine.getMetrics().queuedVehicles;
      if (fq > fixedMaxQ) fixedMaxQ = fq;
      if (aq > adaptiveMaxQ) adaptiveMaxQ = aq;
      fixedQSum += fq;
      adaptiveQSum += aq;
      qSamples += 1;
    }

    // Safety invariant check every 20 ticks (1.0s)
    if (tick % 20 === 0) {
      const fs = fixedEngine.checkSafetyInvariants();
      if (!fs.valid) {
        fixedSafe = false;
        const count =
          fs.vehicleOverlaps.length + fs.vehiclePedConflicts.length + fs.signalPhaseConflicts.length;
        if (count > fixedMaxIssues) fixedMaxIssues = count;
      }
      const as = adaptiveEngine.checkSafetyInvariants();
      if (!as.valid) {
        adaptiveSafe = false;
        const count =
          as.vehicleOverlaps.length + as.vehiclePedConflicts.length + as.signalPhaseConflicts.length;
        if (count > adaptiveMaxIssues) adaptiveMaxIssues = count;
      }
    }

    if (tick % sampleEveryTicks === 0 || tick === totalTicks) {
      const tSec = Math.round(tick * FIXED_DT);
      const fm = fixedEngine.getMetrics();
      const am = adaptiveEngine.getMetrics();

      const fFlow = fm.completedVehicles - prevFixedCompleted;
      const aFlow = am.completedVehicles - prevAdaptiveCompleted;
      prevFixedCompleted = fm.completedVehicles;
      prevAdaptiveCompleted = am.completedVehicles;

      timeSeries.push({
        timeSec: tSec,
        label: `${tSec}s`,
        fixedAvgWaitSec: fm.avgWaitSec,
        adaptiveAvgWaitSec: am.avgWaitSec,
        fixedAvgPedWaitSec: fm.avgPedWaitSec,
        adaptiveAvgPedWaitSec: am.avgPedWaitSec,
        fixedQueueLength: fm.queuedVehicles,
        adaptiveQueueLength: am.queuedVehicles,
        fixedCompletedVehicles: fm.completedVehicles,
        adaptiveCompletedVehicles: am.completedVehicles,
        fixedIntervalFlow: fFlow,
        adaptiveIntervalFlow: aFlow,
        fixedThroughputPerHr: Math.round(fm.completedVehicles * (3600 / Math.max(1, tSec))),
        adaptiveThroughputPerHr: Math.round(am.completedVehicles * (3600 / Math.max(1, tSec))),
        fixedActiveVehicles: fm.activeVehicles,
        adaptiveActiveVehicles: am.activeVehicles,
        fixedCompletedPeds: fm.completedPedestrians,
        adaptiveCompletedPeds: am.completedPedestrians,
        fixedLinkTrips: fm.connectedLinkTripsCompleted,
        adaptiveLinkTrips: am.connectedLinkTripsCompleted,
      });
    }
  }

  const fixedSummary = summarizeRun(
    'fixed',
    fixedEngine,
    durationSec,
    fixedMaxQ,
    fixedQSum,
    qSamples,
    fixedSafe,
    fixedMaxIssues,
  );
  const adaptiveSummary = summarizeRun(
    'adaptive',
    adaptiveEngine,
    durationSec,
    adaptiveMaxQ,
    adaptiveQSum,
    qSamples,
    adaptiveSafe,
    adaptiveMaxIssues,
  );

  const metrics = buildMetricsRows(fixedSummary, adaptiveSummary);
  const vehicleClasses: VehicleClassComparisonPoint[] = (
    ['Car', 'Motorcycle', 'Bus', 'Truck'] as SimVehicleType[]
  ).map((vc) => ({
    vehicleClass: vc,
    scheduled: schedule.vehicleClassCounts[vc],
    fixedCompleted: fixedSummary.completedByType[vc],
    adaptiveCompleted: adaptiveSummary.completedByType[vc],
  }));

  const explanation = generateComparisonExplanation(config, fixedSummary, adaptiveSummary, metrics);

  const verification: ScenarioVerification = {
    roadGeometry: '2 connected 4-way LHT intersections (INT-A Benz Circle ↔ INT-B MG Road Link, 76m spacing)',
    seed,
    durationSec,
    fixedDtSec: FIXED_DT,
    totalTicks,
    scheduleFingerprint: schedule.fingerprint,
    totalScheduledVehicles: schedule.vehicles.length,
    totalScheduledPedestrians: schedule.pedestrians.length,
    vehicleClassCounts: { ...schedule.vehicleClassCounts },
    nsArrivalMultiplier: config.nsArrivalMultiplier,
    ewArrivalMultiplier: config.ewArrivalMultiplier,
    densityMultiplier: config.densityMultiplier,
    vehicleArrivalRatePerMin: config.vehicleArrivalRatePerMin,
    pedestrianArrivalRatePerMin: config.pedestrianArrivalRatePerMin,
    fixedStrategySummary: `Fixed cycle: ${config.nsGreenSec}s NS green / ${config.ewGreenSec}s EW green`,
    adaptiveStrategySummary: `Weighted demand score: ${config.minGreenSec}s–${config.maxGreenSec}s green, anti-starvation ${config.starvationThresholdSec}s`,
    sharedConstraintsSummary: `Amber ${config.amberSec}s · All-red ${config.allRedSec}s · Ped walk ≥${config.minPedWalkSec}s · Ped clear ≥${config.pedClearSec}s`,
  };

  return {
    runId: `CMP-${seed}-${durationSec}-${Date.now().toString(36).toUpperCase()}`,
    executedAtIso: new Date().toISOString(),
    config,
    verification,
    fixed: fixedSummary,
    adaptive: adaptiveSummary,
    metrics,
    timeSeries,
    vehicleClasses,
    explanation,
  };
}
