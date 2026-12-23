import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_SIM_CONFIG,
  SIM_SCENARIO_PRESETS,
  TrafficNetworkEngine,
  type SimScenarioId,
  type SimVehicleEntity,
  type SignalControlMode,
  type SimulationConfig,
  type TrafficMetricsSnapshot,
  type TrafficVolumeLevel,
} from '../simulation/trafficEngine';
import type { CardinalDir, IntersectionId, LaneIndex } from '../simulation/network';
import type {
  AnalyticsRunConfig,
  StoredSimulationSession,
} from '../types/analytics';
import type { EmergencyCategory } from '../types/traffic';
import {
  createAnalyticsSession,
  deleteAnalyticsSession,
  fetchAnalyticsSessions,
  type AnalyticsSessionsResponse,
} from '../services/api';
import { soundEngine } from '../utils/soundEngine';

export interface TrafficSimulationContextValue {
  engine: TrafficNetworkEngine;
  metrics: TrafficMetricsSnapshot;
  vehicles: SimVehicleEntity[];
  selectedIntersection: IntersectionId;
  setSelectedIntersection: (id: IntersectionId) => void;
  sceneAttached: boolean;
  setSceneAttached: (attached: boolean) => void;
  // Shared control values synced across pages
  runState: 'running' | 'paused';
  signalMode: SignalControlMode;
  speed: number;
  density: number;
  vehRate: number;
  pedRate: number;
  minGreen: number;
  maxGreen: number;
  seed: number;
  volumeLevel: TrafficVolumeLevel;
  activeCorridorRecordId: string | null;
  setActiveCorridorRecordId: (id: string | null) => void;
  // System-wide engine controls
  start: () => void;
  pause: () => void;
  resume: () => void;
  toggleRun: () => void;
  reset: (nextSeed?: number) => void;
  setSpeed: (multiplier: number) => void;
  setDensity: (multiplier: number) => void;
  setSignalMode: (mode: SignalControlMode) => void;
  updateConfig: (patch: Partial<SimulationConfig>) => void;
  applyVolumePreset: (level: TrafficVolumeLevel) => void;
  applyScenarioPreset: (scenarioId: SimScenarioId) => void;
  blockLane: (roadId: string, lane: LaneIndex, reason?: string) => boolean;
  reopenLane: (roadId: string, lane: LaneIndex) => boolean;
  clearAllLaneBlockages: () => void;
  triggerPedestrianRequest: (intId: IntersectionId, side?: CardinalDir, count?: number) => number;
  dispatchEmergencyVehicle: (
    originRoadId?: 'A_W_IN' | 'A_N_IN' | 'A_S_IN' | 'B_E_IN' | 'B_N_IN' | 'B_S_IN',
    opts?: {
      category?: EmergencyCategory;
      route?: string[];
      label?: string;
    },
  ) => SimVehicleEntity | null;
  setEmergencyPriorityPaused: (paused: boolean) => void;
  endEmergencyVehicle: (vehicleId?: string) => number;
  setApproachCounts: (
    intersectionId: IntersectionId,
    counts: Record<CardinalDir, number>,
  ) => void;
  runUnequalTrafficScenario: (intersectionId?: IntersectionId) => void;
  runEmergencyPriorityScenario: (intersectionId?: IntersectionId) => SimVehicleEntity | null;
  setRoadHasFootpath: (roadId: string, hasFootpath: boolean) => void;
  pushSnapshot: (nextMetrics: TrafficMetricsSnapshot, nextVehicles: SimVehicleEntity[]) => void;
  syncSnapshot: () => void;
  // Shared analytics & reports store
  sessions: StoredSimulationSession[];
  emergencySummary: AnalyticsSessionsResponse['emergencySummary'] | null;
  selectedSessionId: string;
  setSelectedSessionId: (id: string) => void;
  analyticsLoading: boolean;
  analyticsError: string | null;
  refreshAnalytics: (preferredId?: string) => Promise<void>;
  runAndSaveSession: (config: AnalyticsRunConfig) => Promise<StoredSimulationSession>;
  removeSession: (sessionId: string) => Promise<void>;
  adaptiveMeanWaitReductionPct: number | null;
}

const TrafficSimulationContext = createContext<TrafficSimulationContextValue | null>(null);

export function TrafficSimulationProvider({
  defaultSpeedMultiplier = 1,
  children,
}: {
  defaultSpeedMultiplier?: number;
  children: ReactNode;
}) {
  const engineRef = useRef<TrafficNetworkEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new TrafficNetworkEngine({
      ...DEFAULT_SIM_CONFIG,
      speedMultiplier: Math.min(4, Math.max(0.5, defaultSpeedMultiplier)),
    });
  }
  const engine = engineRef.current;

  const [metrics, setMetrics] = useState<TrafficMetricsSnapshot>(() => engine.getMetrics());
  const [vehicles, setVehicles] = useState<SimVehicleEntity[]>(() => engine.vehicles.slice());
  const [selectedIntersection, setSelectedIntersection] = useState<IntersectionId>('INT_A');
  const [sceneAttached, setSceneAttached] = useState(false);

  const [runState, setRunState] = useState<'running' | 'paused'>(
    engine.runState === 'paused' ? 'paused' : 'running',
  );
  const [signalMode, setSignalModeState] = useState<SignalControlMode>(DEFAULT_SIM_CONFIG.signalMode);
  const [speed, setSpeedState] = useState(Math.min(4, Math.max(0.5, defaultSpeedMultiplier)));
  const [density, setDensityState] = useState(DEFAULT_SIM_CONFIG.densityMultiplier);
  const [vehRate, setVehRateState] = useState(DEFAULT_SIM_CONFIG.vehicleArrivalRatePerMin);
  const [pedRate, setPedRateState] = useState(DEFAULT_SIM_CONFIG.pedestrianArrivalRatePerMin);
  const [minGreen, setMinGreenState] = useState(DEFAULT_SIM_CONFIG.minGreenSec);
  const [maxGreen, setMaxGreenState] = useState(DEFAULT_SIM_CONFIG.maxGreenSec);
  const [seed, setSeedState] = useState(DEFAULT_SIM_CONFIG.seed);
  const [volumeLevel, setVolumeLevelState] = useState<TrafficVolumeLevel>('medium');
  const [activeCorridorRecordId, setActiveCorridorRecordId] = useState<string | null>(null);

  // Shared analytics sessions store so Overview, Analytics, and Reports stay aligned
  const [sessions, setSessions] = useState<StoredSimulationSession[]>([]);
  const [emergencySummary, setEmergencySummary] =
    useState<AnalyticsSessionsResponse['emergencySummary'] | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  const pushSnapshot = useCallback(
    (nextMetrics: TrafficMetricsSnapshot, nextVehicles: SimVehicleEntity[]) => {
      setMetrics(nextMetrics);
      setVehicles(nextVehicles.slice());
      setRunState(nextMetrics.runState === 'paused' ? 'paused' : 'running');
      setSignalModeState(nextMetrics.signalMode);
    },
    [],
  );

  const syncSnapshot = useCallback(() => {
    const m = engine.getMetrics();
    setMetrics(m);
    setVehicles(engine.vehicles.slice());
    setRunState(m.runState === 'paused' ? 'paused' : 'running');
    setSignalModeState(m.signalMode);
  }, [engine]);

  // Step the shared engine in the background ONLY when the 3D scene is unmounted
  // so simulation state persists seamlessly across page switches without double-stepping.
  useEffect(() => {
    if (sceneAttached) return;
    let lastTs = performance.now();
    let uiTimer = 0;
    let raf = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      if (engine.runState === 'running') {
        engine.advanceFrame(dt);
      }
      uiTimer += dt;
      if (uiTimer >= 0.2) {
        uiTimer = 0;
        setMetrics(engine.getMetrics());
        setVehicles(engine.vehicles.slice());
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [engine, sceneAttached]);

  // Continuous realistic emergency sirens: loop seamlessly while any Ambulance, Police,
  // or Fire Engine is active on the road, and fade out immediately when it exits or pauses.
  let hasAmbulance = false;
  let hasPolice = false;
  let hasFire = false;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.type === 'Emergency') {
      if (v.emergencyCategory === 'Police') hasPolice = true;
      else if (v.emergencyCategory === 'Fire and Rescue') hasFire = true;
      else hasAmbulance = true;
    }
  }
  const isSimRunning = runState === 'running';

  useEffect(() => {
    soundEngine.syncEmergencySirens(
      { ambulance: hasAmbulance, police: hasPolice, fire: hasFire },
      isSimRunning,
    );
  }, [hasAmbulance, hasPolice, hasFire, isSimRunning]);

  useEffect(() => {
    return () => {
      soundEngine.stopAllEmergencySirens();
    };
  }, []);

  const start = useCallback(() => {
    engine.start();
    syncSnapshot();
  }, [engine, syncSnapshot]);

  const pause = useCallback(() => {
    engine.pause();
    syncSnapshot();
  }, [engine, syncSnapshot]);

  const resume = useCallback(() => {
    engine.resume();
    syncSnapshot();
  }, [engine, syncSnapshot]);

  const toggleRun = useCallback(() => {
    if (engine.runState === 'running') {
      engine.pause();
    } else {
      engine.resume();
    }
    syncSnapshot();
  }, [engine, syncSnapshot]);

  const reset = useCallback(
    (nextSeed?: number) => {
      const targetSeed =
        typeof nextSeed === 'number' && Number.isFinite(nextSeed) && nextSeed > 0
          ? Math.floor(nextSeed)
          : seed;
      setSeedState(targetSeed);
      setActiveCorridorRecordId(null);
      engine.reset(targetSeed, true);
      engine.start();
      syncSnapshot();
    },
    [engine, seed, syncSnapshot],
  );

  const setSpeed = useCallback(
    (multiplier: number) => {
      const clamped = Math.min(4, Math.max(0.5, multiplier));
      setSpeedState(clamped);
      engine.updateConfig({ speedMultiplier: clamped });
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const setDensity = useCallback(
    (multiplier: number) => {
      const clamped = Math.min(1.8, Math.max(0.4, multiplier));
      setDensityState(clamped);
      setVolumeLevelState('custom');
      engine.updateConfig({ densityMultiplier: clamped });
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const setSignalMode = useCallback(
    (mode: SignalControlMode) => {
      setSignalModeState(mode);
      engine.setSignalMode(mode);
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const updateConfig = useCallback(
    (patch: Partial<SimulationConfig>) => {
      if (typeof patch.speedMultiplier === 'number') setSpeedState(patch.speedMultiplier);
      if (typeof patch.densityMultiplier === 'number') {
        setDensityState(patch.densityMultiplier);
        setVolumeLevelState('custom');
      }
      if (typeof patch.vehicleArrivalRatePerMin === 'number') {
        setVehRateState(patch.vehicleArrivalRatePerMin);
        setVolumeLevelState('custom');
      }
      if (typeof patch.pedestrianArrivalRatePerMin === 'number') {
        setPedRateState(patch.pedestrianArrivalRatePerMin);
      }
      if (typeof patch.minGreenSec === 'number') setMinGreenState(patch.minGreenSec);
      if (typeof patch.maxGreenSec === 'number') setMaxGreenState(patch.maxGreenSec);
      if (typeof patch.signalMode === 'string') setSignalModeState(patch.signalMode);
      engine.updateConfig(patch);
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const applyVolumePreset = useCallback(
    (level: TrafficVolumeLevel) => {
      setVolumeLevelState(level);
      if (level === 'custom') return;
      engine.applyVolumePreset(level);
      const nextCfg =
        level === 'low'
          ? { rate: 5, dens: 0.7 }
          : level === 'medium'
            ? { rate: 9, dens: 1.0 }
            : { rate: 15, dens: 1.35 };
      setVehRateState(nextCfg.rate);
      setDensityState(nextCfg.dens);
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const applyScenarioPreset = useCallback(
    (scenarioId: SimScenarioId) => {
      const def = SIM_SCENARIO_PRESETS.find((s) => s.id === scenarioId);
      if (!def) return;
      engine.applyScenarioPreset(scenarioId);
      setVehRateState(def.vehicleArrivalRatePerMin);
      setPedRateState(def.pedestrianArrivalRatePerMin);
      setDensityState(def.densityMultiplier);
      setVolumeLevelState('custom');
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const blockLane = useCallback(
    (roadId: string, lane: LaneIndex, reason?: string) => {
      const ok = engine.blockLane(roadId, lane, reason);
      if (ok) {
        soundEngine.play('laneBlockAlert', { gainScale: 0.9 });
      }
      syncSnapshot();
      return ok;
    },
    [engine, syncSnapshot],
  );

  const reopenLane = useCallback(
    (roadId: string, lane: LaneIndex) => {
      const ok = engine.reopenLane(roadId, lane);
      syncSnapshot();
      return ok;
    },
    [engine, syncSnapshot],
  );

  const clearAllLaneBlockages = useCallback(() => {
    engine.clearAllLaneBlockages();
    syncSnapshot();
  }, [engine, syncSnapshot]);

  const triggerPedestrianRequest = useCallback(
    (intId: IntersectionId, side?: CardinalDir, count = 3) => {
      const added = engine.triggerPedestrianRequest(intId, side, count);
      syncSnapshot();
      return added;
    },
    [engine, syncSnapshot],
  );

  const dispatchEmergencyVehicle = useCallback(
    (
      originRoadId: 'A_W_IN' | 'A_N_IN' | 'A_S_IN' | 'B_E_IN' | 'B_N_IN' | 'B_S_IN' = 'A_W_IN',
      opts?: { category?: EmergencyCategory; route?: string[]; label?: string },
    ) => {
      const unit = engine.dispatchEmergencyVehicle(originRoadId, opts);
      soundEngine.play('emergencyDispatch', { gainScale: 0.95 });
      syncSnapshot();
      return unit;
    },
    [engine, syncSnapshot],
  );

  const setEmergencyPriorityPaused = useCallback(
    (paused: boolean) => {
      engine.setEmergencyPriorityPaused(paused);
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const endEmergencyVehicle = useCallback(
    (vehicleId?: string) => {
      const removed = engine.endEmergencyVehicle(vehicleId);
      syncSnapshot();
      return removed;
    },
    [engine, syncSnapshot],
  );

  const setApproachCounts = useCallback(
    (intersectionId: IntersectionId, counts: Record<CardinalDir, number>) => {
      engine.setApproachCounts(intersectionId, counts);
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const runUnequalTrafficScenario = useCallback(
    (intersectionId: IntersectionId = 'INT_A') => {
      engine.runUnequalTrafficScenario(intersectionId);
      engine.start();
      setVolumeLevelState('custom');
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const runEmergencyPriorityScenario = useCallback(
    (intersectionId: IntersectionId = 'INT_A') => {
      const amb = engine.runEmergencyPriorityScenario(intersectionId);
      engine.start();
      soundEngine.play('emergencyDispatch', { gainScale: 0.95 });
      setVolumeLevelState('custom');
      syncSnapshot();
      return amb;
    },
    [engine, syncSnapshot],
  );

  const setRoadHasFootpath = useCallback(
    (roadId: string, hasFootpath: boolean) => {
      engine.setRoadHasFootpath(roadId, hasFootpath);
      syncSnapshot();
    },
    [engine, syncSnapshot],
  );

  const refreshAnalytics = useCallback(async (preferredId?: string) => {
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    try {
      const data = await fetchAnalyticsSessions();
      setSessions(data.sessions);
      setEmergencySummary(data.emergencySummary);
      if (preferredId && data.sessions.some((s) => s.sessionId === preferredId)) {
        setSelectedSessionId(preferredId);
      } else if (data.sessions.length > 0) {
        setSelectedSessionId((prev) =>
          data.sessions.some((s) => s.sessionId === prev) ? prev : data.sessions[0].sessionId,
        );
      } else {
        setSelectedSessionId('');
      }
    } catch (err) {
      setAnalyticsError(
        err instanceof Error ? err.message : 'Unable to load stored simulation sessions.',
      );
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAnalytics();
  }, [refreshAnalytics]);

  const runAndSaveSession = useCallback(
    async (config: AnalyticsRunConfig) => {
      const created = await createAnalyticsSession(config);
      await refreshAnalytics(created.sessionId);
      return created;
    },
    [refreshAnalytics],
  );

  const removeSession = useCallback(
    async (sessionId: string) => {
      await deleteAnalyticsSession(sessionId);
      await refreshAnalytics();
    },
    [refreshAnalytics],
  );

  const waitChanges = sessions
    .map((s) => s.comparison.find((m) => m.id === 'avg_vehicle_wait')?.pctChange)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const adaptiveMeanWaitReductionPct = waitChanges.length
    ? Number((waitChanges.reduce((a, b) => a + b, 0) / waitChanges.length).toFixed(1))
    : null;

  return (
    <TrafficSimulationContext.Provider
      value={{
        engine,
        metrics,
        vehicles,
        selectedIntersection,
        setSelectedIntersection,
        sceneAttached,
        setSceneAttached,
        runState,
        signalMode,
        speed,
        density,
        vehRate,
        pedRate,
        minGreen,
        maxGreen,
        seed,
        volumeLevel,
        activeCorridorRecordId,
        setActiveCorridorRecordId,
        start,
        pause,
        resume,
        toggleRun,
        reset,
        setSpeed,
        setDensity,
        setSignalMode,
        updateConfig,
        applyVolumePreset,
        applyScenarioPreset,
        blockLane,
        reopenLane,
        clearAllLaneBlockages,
        triggerPedestrianRequest,
        dispatchEmergencyVehicle,
        setEmergencyPriorityPaused,
        endEmergencyVehicle,
        setApproachCounts,
        runUnequalTrafficScenario,
        runEmergencyPriorityScenario,
        setRoadHasFootpath,
        pushSnapshot,
        syncSnapshot,
        sessions,
        emergencySummary,
        selectedSessionId,
        setSelectedSessionId,
        analyticsLoading,
        analyticsError,
        refreshAnalytics,
        runAndSaveSession,
        removeSession,
        adaptiveMeanWaitReductionPct,
      }}
    >
      {children}
    </TrafficSimulationContext.Provider>
  );
}

export function useTrafficSimulation(): TrafficSimulationContextValue {
  const ctx = useContext(TrafficSimulationContext);
  if (!ctx) {
    throw new Error('useTrafficSimulation must be used inside <TrafficSimulationProvider>.');
  }
  return ctx;
}
