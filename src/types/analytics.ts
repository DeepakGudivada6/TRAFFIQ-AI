import type { SimVehicleType } from '../simulation/network';
import type { EmergencyCategory } from './traffic';

export type AnalyticsIntersectionFilter = 'ALL' | 'INT_A' | 'INT_B';
export type AnalyticsStrategyFilter = 'both' | 'adaptive' | 'fixed';

export interface SignalPhaseDistribution {
  nsGreenSec: number;
  ewGreenSec: number;
  pedWalkSec: number;
  clearanceAmberSec: number;
  allRedSec: number;
  totalSec: number;
}

export interface ApproachAnalyticsSnapshot {
  approach: 'N' | 'S' | 'E' | 'W';
  avgDensityPct: number;
  peakDensityPct: number;
  avgQueueVeh: number;
  peakQueueVeh: number;
  avgWaitSec: number;
  arrivalRatePerMin: number;
  pedWaitingAvg: number;
}

export interface IntersectionAnalyticsSnapshot {
  id: 'INT_A' | 'INT_B';
  name: string;
  avgDensityPct: number;
  peakDensityPct: number;
  avgQueueVeh: number;
  peakQueueVeh: number;
  avgWaitSec: number;
  phaseDistribution: SignalPhaseDistribution;
  phaseTransitionCount: number;
  approaches: Record<'N' | 'S' | 'E' | 'W', ApproachAnalyticsSnapshot>;
}

export interface AnalyticsControllerResult {
  mode: 'fixed' | 'adaptive';
  label: string;
  totalScheduledVehicles: number;
  completedVehicles: number;
  activeVehiclesEnd: number;
  completedByType: Record<SimVehicleType, number>;
  avgVehicleWaitSec: number;
  totalVehicleWaitSec: number;
  maxQueueLength: number;
  avgQueueLength: number;
  throughputPerHour: number;
  totalPedestrianWaitSec: number;
  avgPedestrianWaitSec: number;
  completedPedestrians: number;
  waitingPedestriansEnd: number;
  linkTripsCompleted: number;
  avgDensityPct: number;
  peakDensityPct: number;
  congestionIndexPct: number;
  phaseTransitionCount: number;
  safetyOk: boolean;
  safetyIssueCount: number;
  signalPhaseDistribution: SignalPhaseDistribution;
  intersections: Record<'INT_A' | 'INT_B', IntersectionAnalyticsSnapshot>;
}

export interface AnalyticsTimePoint {
  timeSec: number;
  label: string;
  fixedAvgWaitSec: number;
  adaptiveAvgWaitSec: number;
  fixedQueueLength: number;
  adaptiveQueueLength: number;
  fixedThroughputPerHr: number;
  adaptiveThroughputPerHr: number;
  fixedCompletedVehicles: number;
  adaptiveCompletedVehicles: number;
  fixedCongestionPct: number;
  adaptiveCongestionPct: number;
  fixedAvgPedWaitSec: number;
  adaptiveAvgPedWaitSec: number;
  fixedIntAQueue: number;
  adaptiveIntAQueue: number;
  fixedIntBQueue: number;
  adaptiveIntBQueue: number;
  fixedIntADensityPct: number;
  adaptiveIntADensityPct: number;
  fixedIntBDensityPct: number;
  adaptiveIntBDensityPct: number;
}

export interface AnalyticsIntervalVolumePoint {
  bucket: string; // e.g. "0–20s" or "Slot 1 (0–30s)"
  startSec: number;
  endSec: number;
  cars: number;
  motorcycles: number;
  buses: number;
  trucks: number;
  emergency: number;
  fixedCompleted: number;
  adaptiveCompleted: number;
  fixedHourlyRate: number;
  adaptiveHourlyRate: number;
}

export interface AnalyticsMetricDelta {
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
  direction: 'lower_better' | 'higher_better';
  fixedValue: number;
  adaptiveValue: number;
  rawDiff: number;
  pctChange: number | null; // positive = adaptive improved over fixed
  outcome: 'improved' | 'deteriorated' | 'neutral' | 'na';
  definition: string;
}

export interface SessionEmergencyStats {
  enabled: boolean;
  dispatchedCount: number;
  category: EmergencyCategory | null;
  routeLabel: string | null;
  adaptivePriorityGrants: number;
  adaptiveSafeClearances: number;
  adaptivePedProtectedHolds: number;
  fixedPriorityGrants: number;
  note: string;
}

export interface StoredSimulationSession {
  sessionId: string;
  createdAtIso: string;
  sessionDate: string; // YYYY-MM-DD
  scenarioId: string;
  scenarioLabel: string;
  description: string;
  seed: number;
  durationSec: number;
  sampleIntervalSec: number;
  roadGeometry: string;
  scheduleFingerprint: string;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  nsArrivalMultiplier: number;
  ewArrivalMultiplier: number;
  densityMultiplier: number;
  fixedNsGreenSec: number;
  fixedEwGreenSec: number;
  adaptiveMinGreenSec: number;
  adaptiveMaxGreenSec: number;
  totalScheduledVehicles: number;
  totalScheduledPedestrians: number;
  scheduledByType: Record<SimVehicleType, number>;
  fixed: AnalyticsControllerResult;
  adaptive: AnalyticsControllerResult;
  comparison: AnalyticsMetricDelta[];
  timeSeries: AnalyticsTimePoint[];
  volumeByInterval: AnalyticsIntervalVolumePoint[];
  emergencyStats: SessionEmergencyStats;
  observations: string[];
  tradeoffs: string[];
  overallVerdict: 'adaptive_better' | 'fixed_better' | 'mixed';
  source: 'STORED_SIMULATION';
  isSeededBaseline: boolean;
}

export interface AnalyticsRunConfig {
  scenarioId: string;
  scenarioLabel: string;
  description?: string;
  seed: number;
  durationSec: number;
  sampleIntervalSec?: number;
  vehicleArrivalRatePerMin: number;
  pedestrianArrivalRatePerMin: number;
  nsArrivalMultiplier: number;
  ewArrivalMultiplier: number;
  densityMultiplier: number;
  fixedNsGreenSec?: number;
  fixedEwGreenSec?: number;
  adaptiveMinGreenSec?: number;
  adaptiveMaxGreenSec?: number;
  includeEmergencyDrill?: boolean;
  emergencyCategory?: EmergencyCategory;
  isSeededBaseline?: boolean;
}
