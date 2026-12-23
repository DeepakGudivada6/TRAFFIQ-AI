import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Footprints,
  Gamepad2,
  Lock,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Scale,
  ShieldCheck,
  Siren,
  Sun,
  Sunrise,
  Sunset,
  Unlock,
} from 'lucide-react';
import {
  ORDERED_CAMERA_VIEWPOINTS,
  TrafficNetworkSceneController,
  type NetworkCameraPreset,
  type NetworkLightingMood,
  type NetworkRenderQuality,
} from '../three/TrafficNetworkScene';
import {
  BLOCKABLE_LANES,
  DEFAULT_SIM_CONFIG,
  runControllerBenchmark,
  SIM_SCENARIO_PRESETS,
  type ControllerBenchmarkResult,
  type PedestrianSignal,
  type SignalControlMode,
  type SimEventCategory,
  type SimScenarioId,
  type SimVehicleEntity,
  type TrafficMetricsSnapshot,
  type TrafficVolumeLevel,
} from '../simulation/trafficEngine';
import type { LaneIndex } from '../simulation/network';
import { INTRO_FALLBACK_IMAGE } from '../data/mediaAssets';
import { useTrafficSimulation } from '../context/TrafficSimulationContext';
import type { CvToSimPayload } from '../types/cv';
import type { EmergencyCategory } from '../types/traffic';
import { detectWebGLSupport, signalColorClass } from '../utils/formatters';
import { soundEngine } from '../utils/soundEngine';
import { SoundMixerBar } from '../components/ui/SoundMixerBar';

interface Simulation3DPageProps {
  defaultSpeedMultiplier?: number;
  renderQuality?: NetworkRenderQuality;
  onChangeRenderQuality?: (mode: NetworkRenderQuality) => void;
  onNotify: (msg: string, tone?: 'info' | 'success') => void;
  onOpenComparison?: () => void;
  cvImport?: CvToSimPayload | null;
  onClearCvImport?: () => void;
}

function pedColorClass(sig: PedestrianSignal): string {
  if (sig === 'WALK') return 'text-emerald-700';
  if (sig === 'CLEAR') return 'text-amber-700';
  return 'text-rose-700';
}

function pedShortLabel(sig: PedestrianSignal): string {
  if (sig === 'WALK') return 'WALK';
  if (sig === 'CLEAR') return 'CLEAR';
  return 'WAIT';
}

function eventTagClass(cat: SimEventCategory): string {
  switch (cat) {
    case 'emergency':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'lane':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'pedestrian':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'signal':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'volume':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'safety':
      return 'bg-red-50 text-red-800 border-red-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

interface VehicleRow {
  id: string;
  type: string;
  road: string;
  lane: number;
  speedKmh: string;
  turn: string;
  destination: string;
  waitSec: string;
  state: string;
}

type DockTab = 'controls' | 'scenarios' | 'logic' | 'events' | 'data';

export function Simulation3DPage({
  renderQuality = 'standard',
  onChangeRenderQuality,
  onNotify,
  onOpenComparison,
  cvImport = null,
  onClearCvImport,
}: Simulation3DPageProps) {
  const sim = useTrafficSimulation();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<TrafficNetworkSceneController | null>(null);

  const metrics = sim.metrics;
  const runState = sim.runState;
  const signalMode = sim.signalMode;
  const volumeLevel = sim.volumeLevel;
  const speed = sim.speed;
  const density = sim.density;
  const vehRate = sim.vehRate;
  const pedRate = sim.pedRate;
  const minGreen = sim.minGreen;
  const maxGreen = sim.maxGreen;
  const selectedInt = sim.selectedIntersection;
  const setSelectedInt = sim.setSelectedIntersection;

  const [vehicleRows, setVehicleRows] = useState<VehicleRow[]>(() =>
    sim.vehicles.slice(0, 28).map((v) => ({
      id: v.id,
      type: v.type,
      road: v.currentRoad,
      lane: v.currentLane + 1,
      speedKmh: (v.speed * 3.6).toFixed(0),
      turn: v.turnIntent,
      destination: v.destination,
      waitSec: v.waitingTime.toFixed(1),
      state: v.state,
    })),
  );
  const [seedInput, setSeedInput] = useState(String(sim.seed));
  const [preset, setPreset] = useState<NetworkCameraPreset>('main_junction');
  const [freeCamera, setFreeCamera] = useState(false);
  const [pedWalkSpeed, setPedWalkSpeed] = useState(1.35);
  const [approachInputs, setApproachInputs] = useState({ N: 50, S: 3, E: 12, W: 8 });
  const [lighting, setLighting] = useState<NetworkLightingMood>('golden');
  const [localQuality, setLocalQuality] = useState<NetworkRenderQuality>(renderQuality);
  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('controls');
  const [benchmark, setBenchmark] = useState<ControllerBenchmarkResult | null>(null);
  const [eventFilter, setEventFilter] = useState<'all' | SimEventCategory>('all');
  const [emergencyCategory, setEmergencyCategory] = useState<EmergencyCategory>('Ambulance');
  const [webglAvailable, setWebglAvailable] = useState(true);

  useEffect(() => {
    setSeedInput(String(sim.seed));
  }, [sim.seed]);

  useEffect(() => {
    if (!detectWebGLSupport() || !mountRef.current) {
      setWebglAvailable(false);
      return;
    }

    // Tell shared context the 3D scene now drives engine.advanceFrame(dt)
    sim.setSceneAttached(true);
    const controller = new TrafficNetworkSceneController(
      mountRef.current,
      {},
      (nextMetrics: TrafficMetricsSnapshot, vehicles: SimVehicleEntity[]) => {
        sim.pushSnapshot(nextMetrics, vehicles);
        setVehicleRows(
          vehicles.slice(0, 28).map((v) => ({
            id: v.id,
            type: v.type,
            road: v.currentRoad,
            lane: v.currentLane + 1,
            speedKmh: (v.speed * 3.6).toFixed(0),
            turn: v.turnIntent,
            destination: v.destination,
            waitSec: v.waitingTime.toFixed(1),
            state: v.state,
          })),
        );
      },
      sim.engine,
      localQuality,
    );
    controller.setOnFreeFlyActivate(() => {
      setPreset('fly');
    });
    controller.setOnViewpointChange((nextPreset) => {
      setPreset(nextPreset);
    });
    controllerRef.current = controller;

    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
      controller.dispose();
      controllerRef.current = null;
      sim.setSceneAttached(false);
    };
    // Attach once per mount to the persistent shared engine
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setLocalQuality(renderQuality);
    controllerRef.current?.setRenderQuality(renderQuality);
  }, [renderQuality]);

  useEffect(() => {
    if (!cvImport) return;
    sim.updateConfig({
      vehicleArrivalRatePerMin: cvImport.vehicleArrivalRatePerMin,
      densityMultiplier: cvImport.densityMultiplier,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cvImport]);

  const handleToggleRun = () => {
    sim.toggleRun();
  };

  const handleSignalMode = (mode: SignalControlMode) => {
    sim.setSignalMode(mode);
    onNotify(
      mode === 'adaptive'
        ? 'Switched to Adaptive Demand-Weighted signal control.'
        : 'Switched to Fixed-Time baseline signal control.',
      'info',
    );
  };

  const handleVolumePreset = (level: TrafficVolumeLevel) => {
    sim.applyVolumePreset(level);
    if (level === 'custom') return;
    const nextCfg =
      level === 'low'
        ? { rate: 5, dens: 0.7 }
        : level === 'medium'
          ? { rate: 9, dens: 1.0 }
          : { rate: 15, dens: 1.35 };
    onNotify(
      `Traffic volume set to ${level.toUpperCase()} (${nextCfg.rate} veh/min/approach).`,
      'info',
    );
  };

  const handleScenarioPreset = (scenarioId: SimScenarioId) => {
    const def = SIM_SCENARIO_PRESETS.find((s) => s.id === scenarioId);
    if (!def) return;
    sim.applyScenarioPreset(scenarioId);
    onNotify(`Scenario applied: ${def.label}.`, 'success');
  };

  const handleToggleLaneBlock = (roadId: string, lane: LaneIndex, label: string) => {
    const key = `${roadId}:${lane}`;
    const isBlocked = metrics.blockedLanes.some((b) => b.key === key);
    if (isBlocked) {
      sim.reopenLane(roadId, lane);
      onNotify(`Reopened ${label}.`, 'info');
    } else {
      sim.blockLane(roadId, lane, 'Incident / maintenance');
      onNotify(`Blocked ${label} — upstream vehicles merging or queueing.`, 'info');
    }
  };

  const handleTriggerPed = (intId: 'INT_A' | 'INT_B') => {
    const added = sim.triggerPedestrianRequest(intId, undefined, 4);
    onNotify(
      `Added ${added} pedestrians & queued safe crossing request at ${intId}.`,
      'info',
    );
  };

  const handleDispatchEmergency = (
    originRoadId: 'A_W_IN' | 'B_E_IN' | 'A_N_IN' | 'B_N_IN',
    label: string,
  ) => {
    const unit = sim.dispatchEmergencyVehicle(originRoadId, {
      category: emergencyCategory,
    });
    if (unit) {
      soundEngine.unlock();
      onNotify(
        `Simulated ${emergencyCategory} ${unit.id} dispatched (${label}). ${
          signalMode === 'adaptive'
            ? 'Safe preemption armed.'
            : 'Fixed-Time active (no preemption).'
        }`,
        'success',
      );
    } else {
      soundEngine.play('error');
      onNotify(`Emergency dispatch delayed on ${label}: approach entry full.`, 'info');
    }
  };

  const handleEndEmergencies = () => {
    sim.endEmergencyVehicle();
    onNotify('Active simulated emergency event ended; signals returning to normal demand.', 'info');
  };

  const handleReset = () => {
    const parsedSeed = Number.parseInt(seedInput, 10);
    const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : DEFAULT_SIM_CONFIG.seed;
    setSeedInput(String(seed));
    sim.updateConfig({
      signalMode,
      minGreenSec: minGreen,
      maxGreenSec: maxGreen,
    });
    sim.reset(seed);
    onNotify(
      `Simulation reset (${signalMode === 'adaptive' ? 'Adaptive' : 'Fixed-Time'}, seed ${seed}).`,
      'success',
    );
  };

  const handleRunBenchmark = () => {
    const parsedSeed = Number.parseInt(seedInput, 10);
    const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : DEFAULT_SIM_CONFIG.seed;
    const result = runControllerBenchmark(
      {
        seed,
        densityMultiplier: density,
        vehicleArrivalRatePerMin: vehRate,
        pedestrianArrivalRatePerMin: pedRate,
        minGreenSec: minGreen,
        maxGreenSec: maxGreen,
      },
      180,
    );
    setBenchmark(result);
    onNotify(
      `180s comparison complete on seed ${seed}: avg wait ${result.fixed.avgWaitSec}s (Fixed) vs ${result.adaptive.avgWaitSec}s (Adaptive).`,
      'success',
    );
  };

  const handlePreset = (next: NetworkCameraPreset) => {
    setPreset(next);
    controllerRef.current?.setCameraPreset(next);
  };

  const handleStepViewpoint = (delta: 1 | -1) => {
    controllerRef.current?.stepCameraViewpoint(delta);
  };

  const handleToggleFreeCamera = () => {
    const next = !freeCamera;
    setFreeCamera(next);
    controllerRef.current?.setFreeCameraEnabled(next);
    onNotify(
      next
        ? 'Free Camera enabled (drag to orbit, right-drag look, WASD/Arrows move).'
        : 'Free Camera locked (use Left/Right arrows or buttons for preset viewpoints).',
      'info',
    );
  };

  const handleResetCamera = () => {
    setPreset('main_junction');
    controllerRef.current?.resetCamera();
  };

  const handleRunUnequalScenario = () => {
    sim.setSignalMode('adaptive');
    sim.runUnequalTrafficScenario(selectedInt);
    setApproachInputs({ N: 50, S: 3, E: 12, W: 8 });
    onNotify(
      `Unequal Traffic Scenario started at ${selectedInt}: N=50, S=3, E=12, W=8 (dynamic green active).`,
      'success',
    );
  };

  const handleRunEmergencyScenario = () => {
    sim.setSignalMode('adaptive');
    const amb = sim.runEmergencyPriorityScenario(selectedInt);
    setApproachInputs({ N: 35, S: 20, E: 15, W: 10 });
    soundEngine.unlock();
    onNotify(
      amb
        ? `Emergency Scenario started at ${selectedInt}: N=35, S=20, E=15, W=10 + Ambulance ${amb.id} approaching from East (straight).`
        : `Emergency Scenario started at ${selectedInt}.`,
      'success',
    );
  };

  const handleApplyApproachCounts = () => {
    sim.setApproachCounts(selectedInt, {
      N: Math.max(0, Math.min(80, Number(approachInputs.N) || 0)),
      S: Math.max(0, Math.min(80, Number(approachInputs.S) || 0)),
      E: Math.max(0, Math.min(80, Number(approachInputs.E) || 0)),
      W: Math.max(0, Math.min(80, Number(approachInputs.W) || 0)),
    });
    onNotify(
      `Applied ${selectedInt} vehicle counts: N=${approachInputs.N}, S=${approachInputs.S}, E=${approachInputs.E}, W=${approachInputs.W}.`,
      'success',
    );
  };

  const handleQuickAddEmergency = (category: EmergencyCategory) => {
    setEmergencyCategory(category);
    const origin = category === 'Ambulance' ? 'B_E_IN' : category === 'Fire and Rescue' ? 'A_W_IN' : 'A_N_IN';
    const unit = sim.dispatchEmergencyVehicle(origin, { category });
    if (unit) {
      soundEngine.unlock();
      onNotify(`${category} ${unit.id} dispatched with priority request.`, 'success');
    } else {
      onNotify(`${category} queued: approach entry temporarily full.`, 'info');
    }
  };

  const handlePedWalkSpeed = (val: number) => {
    setPedWalkSpeed(val);
    sim.updateConfig({ pedWalkSpeedMps: val });
  };

  const handleToggleNoFootpath = () => {
    const roadId = 'A_N_IN';
    const currentlyNoFootpath = metrics.noFootpathRoads.includes(roadId);
    if (currentlyNoFootpath) {
      sim.setRoadHasFootpath(roadId, true);
      onNotify('Restored footpath along North approach (INT-A).', 'info');
    } else {
      sim.setRoadHasFootpath(roadId, false);
      sim.engine.spawnShoulderPedestrian(roadId, 8);
      sim.syncSnapshot();
      onNotify('No-footpath test active on North approach: pedestrian walks on extreme right margin facing oncoming traffic.', 'info');
    }
  };

  const handleSpeed = (val: number) => {
    sim.setSpeed(val);
  };

  const handleDensity = (val: number) => {
    sim.setDensity(val);
  };

  const handleVehRate = (val: number) => {
    sim.updateConfig({ vehicleArrivalRatePerMin: val });
  };

  const handlePedRate = (val: number) => {
    sim.updateConfig({ pedestrianArrivalRatePerMin: val });
  };

  const handleMinGreen = (val: number) => {
    const nextMin = val;
    const nextMax = Math.max(nextMin + 4, maxGreen);
    sim.updateConfig({ minGreenSec: nextMin, maxGreenSec: nextMax });
  };

  const handleMaxGreen = (val: number) => {
    const nextMax = Math.max(minGreen + 4, val);
    sim.updateConfig({ maxGreenSec: nextMax });
  };

  const handleLightingMood = (next: NetworkLightingMood) => {
    setLighting(next);
    controllerRef.current?.setLightingMood(next);
  };

  const toggleRenderQuality = () => {
    const next: NetworkRenderQuality = localQuality === 'standard' ? 'eco' : 'standard';
    setLocalQuality(next);
    onChangeRenderQuality?.(next);
    controllerRef.current?.setRenderQuality(next);
    onNotify(
      next === 'eco'
        ? '3D Eco Mode enabled (lower resolution scaling & shadows off for smoother Windows laptop performance).'
        : '3D Standard Quality restored (shadows & high-DPI rendering enabled).',
      'info',
    );
  };

  const intA = metrics.intersections.INT_A;
  const intB = metrics.intersections.INT_B;
  const activeInt = metrics.intersections[selectedInt];
  const latestDec = activeInt.latestDecision;
  const blockedKeys = new Set(metrics.blockedLanes.map((b) => b.key));
  const activeScenarioDef = SIM_SCENARIO_PRESETS.find((s) => s.id === metrics.activeScenarioId);
  const currentViewIdx = Math.max(
    0,
    ORDERED_CAMERA_VIEWPOINTS.findIndex((v) => v.id === preset),
  );
  const currentViewLabel = ORDERED_CAMERA_VIEWPOINTS[currentViewIdx]?.label ?? 'Main Junction';
  const isNoFootpathNorth = metrics.noFootpathRoads.includes('A_N_IN');

  const filteredEvents =
    eventFilter === 'all'
      ? metrics.eventLog
      : metrics.eventLog.filter((e) => e.category === eventFilter);

  return (
    <div className="relative flex h-[calc(100vh-8.25rem)] min-h-[600px] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#CDE2F2] shadow-sm">
      {webglAvailable ? (
        <div ref={mountRef} className="absolute inset-0 h-full w-full" />
      ) : (
        <div className="relative flex h-full w-full items-center justify-center">
          <img
            src={INTRO_FALLBACK_IMAGE}
            alt="Connected four-way Indian intersections preview fallback"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-80"
          />
          <div className="relative z-10 max-w-md rounded-xl border border-slate-200 bg-white/95 p-6 text-center shadow-lg">
            <h2 className="font-display text-lg font-bold text-slate-900">
              WebGL preview unavailable
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              3D rendering is not available in this browser context. The deterministic traffic
              simulation and adaptive signal controllers remain verified in headless tests.
            </p>
          </div>
        </div>
      )}

      {/* Compact Top Readout — Solid white surfaces (no backdrop-filter over WebGL) */}
      <div className="pointer-events-none relative z-10 flex flex-wrap items-start justify-between gap-2 p-3.5">
        <div className="rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 text-xs shadow-md">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-display font-bold text-slate-900">
              Connected Intersections Simulation
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                signalMode === 'adaptive'
                  ? 'border-teal-200 bg-teal-50 text-teal-800'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
              }`}
            >
              {signalMode === 'adaptive' ? 'ADAPTIVE CONTROL' : 'FIXED-TIME BASELINE'}
            </span>
            <span className="rounded border border-slate-200 bg-[#EEF3F8] px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
              {activeScenarioDef?.label ?? 'Normal Traffic'}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-teal-700">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {metrics.safetyOk ? '0 Conflicts' : `${metrics.safetyIssueCount} Issues`}
            </span>
            {metrics.blockedLanes.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {metrics.blockedLanes.length} Blocked
              </span>
            )}
            {metrics.activeEmergencyCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-800">
                <Siren className="h-3 w-3" aria-hidden="true" />
                {metrics.activeEmergencyCount} Emergency
              </span>
            )}
            {cvImport && (
              <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-800">
                <span>
                  CV Inflow: {cvImport.vehicleArrivalRatePerMin} v/m ({cvImport.sourceLabel})
                </span>
                {onClearCvImport && (
                  <button
                    type="button"
                    onClick={onClearCvImport}
                    className="text-blue-600 underline hover:text-blue-900 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </span>
            )}
          </div>

          <div className="mt-1.5 grid grid-cols-1 gap-1 font-mono text-[11px] tabular-nums sm:grid-cols-2 sm:gap-x-4">
            <div className="flex flex-wrap items-center gap-x-1.5 text-slate-600">
              <span className="font-semibold text-slate-900">INT-A</span>
              <span className={signalColorClass(intA.nsPhase)}>NS:{intA.nsPhase[0]}</span>
              <span className={signalColorClass(intA.ewPhase)}>EW:{intA.ewPhase[0]}</span>
              <span className={pedColorClass(intA.pedestrianSignal)}>
                PED:{pedShortLabel(intA.pedestrianSignal)}
              </span>
              <span className="text-slate-400">({intA.phaseRemainingSec.toFixed(0)}s)</span>
              <span className="text-slate-600">Q:{intA.nsQueue + intA.ewQueue}</span>
              <span className="text-slate-500">PW:{intA.waitingPedestrians}</span>
              {intA.emergencyPriorityAxis && (
                <span className="font-semibold text-rose-700">
                  EMERG:{intA.emergencyPriorityAxis}
                </span>
              )}
              {intA.pedRequestActive && (
                <span className="font-semibold text-blue-700">REQ</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-1.5 text-slate-600">
              <span className="font-semibold text-slate-900">INT-B</span>
              <span className={signalColorClass(intB.nsPhase)}>NS:{intB.nsPhase[0]}</span>
              <span className={signalColorClass(intB.ewPhase)}>EW:{intB.ewPhase[0]}</span>
              <span className={pedColorClass(intB.pedestrianSignal)}>
                PED:{pedShortLabel(intB.pedestrianSignal)}
              </span>
              <span className="text-slate-400">({intB.phaseRemainingSec.toFixed(0)}s)</span>
              <span className="text-slate-600">Q:{intB.nsQueue + intB.ewQueue}</span>
              <span className="text-slate-500">PW:{intB.waitingPedestrians}</span>
              {intB.emergencyPriorityAxis && (
                <span className="font-semibold text-rose-700">
                  EMERG:{intB.emergencyPriorityAxis}
                </span>
              )}
              {intB.pedRequestActive && (
                <span className="font-semibold text-blue-700">REQ</span>
              )}
            </div>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 text-[11px] text-slate-500 tabular-nums">
            <span className="font-mono font-medium text-slate-700">
              t={metrics.simTimeSec.toFixed(1)}s
            </span>
            <span aria-hidden="true">·</span>
            <span>Queue {metrics.queuedVehicles} (max {metrics.maxQueueLength})</span>
            <span aria-hidden="true">·</span>
            <span>Avg wait {metrics.avgWaitSec}s</span>
            <span aria-hidden="true">·</span>
            <span>Flow {metrics.throughputPerHour}/hr</span>
            <span aria-hidden="true">·</span>
            <span>Cycles {metrics.totalCompletedCycles}</span>
            <span aria-hidden="true">·</span>
            <span>Done {metrics.completedVehicles}</span>
            <span aria-hidden="true">·</span>
            <span className="text-teal-700 font-medium">
              Next {activeInt.nextPhaseState.replace(/_/g, ' ')}
            </span>
            {metrics.lastEmergencyClearanceTimeSec !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-700 font-medium">
                  Emg clr {metrics.lastEmergencyClearanceTimeSec}s
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right Top Controls: Camera Viewpoint Switcher + Signal Mode */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
            <button
              type="button"
              onClick={() => handleSignalMode('fixed')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                signalMode === 'fixed'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Fixed-Time
            </button>
            <button
              type="button"
              onClick={() => handleSignalMode('adaptive')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                signalMode === 'adaptive'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Adaptive
            </button>
            <span className="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              onClick={handleToggleFreeCamera}
              aria-pressed={freeCamera}
              title="Toggle unrestricted mouse orbit & WASD free-fly camera"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                freeCamera
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {freeCamera ? (
                <Unlock className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Lock className="h-3 w-3" aria-hidden="true" />
              )}
              <span>Free Cam</span>
            </button>
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-1.5 py-1 shadow-sm"
            role="group"
            aria-label="Camera viewpoint navigation"
          >
            <button
              type="button"
              onClick={() => handleStepViewpoint(-1)}
              aria-label="Previous camera viewpoint"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="min-w-[148px] px-1.5 text-center font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-800">
              {currentViewLabel} ({currentViewIdx + 1}/{ORDERED_CAMERA_VIEWPOINTS.length})
            </span>
            <button
              type="button"
              onClick={() => handleStepViewpoint(1)}
              aria-label="Next camera viewpoint"
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mx-0.5 hidden h-4 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
            <div className="hidden items-center gap-1 sm:flex">
              <button
                type="button"
                onClick={() => handlePreset('main_junction')}
                className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                  preset === 'main_junction' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Main
              </button>
              <button
                type="button"
                onClick={() => handlePreset('topdown')}
                className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                  preset === 'topdown' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Top
              </button>
              <button
                type="button"
                onClick={() => handlePreset('wide_view')}
                className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                  preset === 'wide_view' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Wide
              </button>
              <button
                type="button"
                onClick={handleResetCamera}
                className="rounded px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center px-3">
        <div className="pointer-events-auto mb-1.5 flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white/95 px-3 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition-colors hover:border-teal-500/60 hover:text-teal-700 cursor-pointer whitespace-nowrap"
          >
            {dockOpen ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide Controls (H)</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Controls (H)</span>
              </>
            )}
          </button>

          <span
            className="hidden items-center gap-1.5 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-slate-600 shadow-sm md:inline-flex"
            title="Camera navigation controls"
          >
            <Gamepad2 className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            <span>
              {freeCamera
                ? 'WASD Move · RMB Look · Q/E Up/Down · Shift Fast · R Reset'
                : '← / → Switch Views · R Reset View · Toggle Free Cam to orbit'}
            </span>
          </span>

          {dockOpen && (
            <div className="flex items-center rounded-md border border-slate-200 bg-white/95 p-0.5 shadow-sm">
              {(
                [
                  ['controls', 'Controls'],
                  ['scenarios', 'Scenarios'],
                  ['logic', 'Signal Logic'],
                  ['events', `Event Log (${metrics.eventLog.length})`],
                  ['data', `Live State (${metrics.activeVehicles})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDockTab(id)}
                  className={`rounded px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                    dockTab === id
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* TAB 1: CONTROLS */}
        {dockOpen && dockTab === 'controls' && (
          <div className="pointer-events-auto flex w-full max-w-[1080px] flex-col gap-2.5 rounded-xl border border-slate-200 bg-white/98 px-4 py-3 text-xs shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleToggleRun}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
                >
                  {runState === 'running' ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{runState === 'running' ? 'Pause' : 'Resume'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
                <label className="ml-1 flex items-center gap-1 text-[11px] font-medium text-slate-600">
                  <span>Seed</span>
                  <input
                    type="number"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleReset();
                    }}
                    className="w-20 rounded-md border border-slate-200 bg-[#F7F9FC] px-2 py-1 font-mono text-[11px] text-slate-900"
                    aria-label="Simulation random seed"
                  />
                </label>

                <div className="ml-1 flex items-center gap-0.5 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5">
                  <span className="px-1.5 text-[10px] font-semibold text-slate-500">Vol</span>
                  {(['low', 'medium', 'high', 'custom'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => handleVolumePreset(lvl)}
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold capitalize cursor-pointer whitespace-nowrap ${
                        volumeLevel === lvl
                          ? 'bg-white text-teal-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5">
                {ORDERED_CAMERA_VIEWPOINTS.map((vp) => (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => handlePreset(vp.id)}
                    className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      preset === vp.id
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {vp.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleResetCamera}
                  title="Reset camera to Main Junction"
                  aria-label="Reset camera view"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold text-slate-500 transition-colors hover:bg-white hover:text-teal-700 cursor-pointer whitespace-nowrap"
                >
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <SoundMixerBar variant="dock" showSirensToggle showQuickSteps />

                <div
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5"
                  role="group"
                  aria-label="Lighting mood"
                >
                  {(
                    [
                      ['golden', 'Golden', Sunrise, 'text-amber-600'],
                      ['daylight', 'Day', Sun, 'text-sky-600'],
                      ['dusk', 'Dusk', Sunset, 'text-orange-600'],
                      ['night', 'Night', Moon, 'text-indigo-600'],
                    ] as const
                  ).map(([mood, label, MoodIcon, iconTone]) => {
                    const active = lighting === mood;
                    return (
                      <button
                        key={mood}
                        type="button"
                        onClick={() => handleLightingMood(mood)}
                        aria-pressed={active}
                        title={`${label} lighting mood`}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <MoodIcon className={`h-3 w-3 ${active ? iconTone : 'text-slate-400'}`} aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={toggleRenderQuality}
                  title="Eco mode turns off shadows and caps DPI at 1x for smoother performance on Windows laptops."
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                    localQuality === 'eco'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-teal-500/50'
                  }`}
                >
                  {localQuality === 'eco' ? 'Eco 3D' : 'Standard 3D'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 lg:grid-cols-7">
              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Speed</span>
                <input
                  type="range"
                  min={0.5}
                  max={4}
                  step={0.25}
                  value={speed}
                  onChange={(e) => handleSpeed(Number(e.target.value))}
                  className="w-14 accent-teal-600"
                />
                <span className="w-8 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {speed.toFixed(1)}x
                </span>
              </label>

              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Density</span>
                <input
                  type="range"
                  min={0.4}
                  max={1.8}
                  step={0.1}
                  value={density}
                  onChange={(e) => handleDensity(Number(e.target.value))}
                  className="w-14 accent-teal-600"
                />
                <span className="w-9 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {Math.round(density * 100)}%
                </span>
              </label>

              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Veh/m</span>
                <input
                  type="range"
                  min={2}
                  max={35}
                  step={1}
                  value={vehRate}
                  onChange={(e) => handleVehRate(Number(e.target.value))}
                  className="w-14 accent-blue-600"
                />
                <span className="w-6 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {vehRate}
                </span>
              </label>

              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Ped/m</span>
                <input
                  type="range"
                  min={0}
                  max={35}
                  step={1}
                  value={pedRate}
                  onChange={(e) => handlePedRate(Number(e.target.value))}
                  className="w-14 accent-amber-600"
                />
                <span className="w-6 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {pedRate}
                </span>
              </label>

              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Walk</span>
                <input
                  type="range"
                  min={0.9}
                  max={2.0}
                  step={0.05}
                  value={pedWalkSpeed}
                  onChange={(e) => handlePedWalkSpeed(Number(e.target.value))}
                  className="w-14 accent-emerald-600"
                />
                <span className="w-10 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {pedWalkSpeed.toFixed(1)}m/s
                </span>
              </label>

              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Min G</span>
                <input
                  type="range"
                  min={6}
                  max={16}
                  step={1}
                  value={minGreen}
                  onChange={(e) => handleMinGreen(Number(e.target.value))}
                  className="w-12 accent-teal-600"
                />
                <span className="w-6 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {minGreen}s
                </span>
              </label>

              <label className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-600">
                <span>Max G</span>
                <input
                  type="range"
                  min={16}
                  max={48}
                  step={2}
                  value={maxGreen}
                  onChange={(e) => handleMaxGreen(Number(e.target.value))}
                  className="w-12 accent-teal-600"
                />
                <span className="w-6 text-right font-mono font-semibold tabular-nums text-slate-900">
                  {maxGreen}s
                </span>
              </label>
            </div>
          </div>
        )}

        {/* TAB 2: SCENARIOS, LANE MANAGEMENT, PEDESTRIANS & EMERGENCY */}
        {dockOpen && dockTab === 'scenarios' && (
          <div className="pointer-events-auto flex w-full max-w-[1080px] flex-col gap-2.5 rounded-xl border border-slate-200 bg-white/98 p-3.5 text-xs shadow-xl">
            {/* Core Adaptive & Emergency Test Scenario Launchers + Manual Approach Counts */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200/80 bg-teal-50/50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRunUnequalScenario}
                  className="rounded-lg bg-teal-600 px-3 py-1.5 text-[11px] font-bold tracking-wide text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
                >
                  RUN UNEQUAL TRAFFIC SCENARIO
                </button>
                <button
                  type="button"
                  onClick={handleRunEmergencyScenario}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold tracking-wide text-white hover:bg-rose-700 cursor-pointer whitespace-nowrap"
                >
                  <Siren className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>RUN EMERGENCY PRIORITY SCENARIO</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="font-semibold text-slate-600">{selectedInt} Counts:</span>
                {(['N', 'S', 'E', 'W'] as const).map((dir) => (
                  <label key={dir} className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700">
                    <span>{dir}</span>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={approachInputs[dir]}
                      onChange={(e) =>
                        setApproachInputs((prev) => ({
                          ...prev,
                          [dir]: Math.max(0, Math.min(80, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-11 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-[11px] text-slate-900"
                      aria-label={`${dir} approach vehicle count`}
                    />
                  </label>
                ))}
                <button
                  type="button"
                  onClick={handleApplyApproachCounts}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-800 hover:border-teal-500 hover:text-teal-800 cursor-pointer whitespace-nowrap"
                >
                  Apply
                </button>
              </div>
            </div>

            {/* Row 1: 6 Scenario Presets */}
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Scenario Presets
                </span>
                <span className="text-[11px] text-slate-500">
                  Active: <strong className="font-mono text-slate-800">{metrics.activeVehicles}</strong> · Mode: <strong className="text-slate-800">{signalMode === 'adaptive' ? 'Adaptive' : 'Fixed-Time'}</strong> · Safety: <strong className={metrics.safetyOk ? 'text-emerald-700' : 'text-rose-700'}>{metrics.safetyOk ? 'OK' : `${metrics.safetyIssueCount} issues`}</strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
                {SIM_SCENARIO_PRESETS.map((sc) => {
                  const isActive = metrics.activeScenarioId === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleScenarioPreset(sc.id)}
                      title={sc.description}
                      className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'border-teal-500 bg-teal-50 text-teal-900 shadow-2xs'
                          : 'border-slate-200 bg-[#F7F9FC] text-slate-700 hover:border-teal-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-semibold">{sc.label}</span>
                        {isActive && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" aria-hidden="true" />
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                        {sc.vehicleArrivalRatePerMin}v/m · {sc.pedestrianArrivalRatePerMin}p/m · {Math.round(sc.densityMultiplier * 100)}%
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 2: Lane Management | Pedestrian Request | Emergency Dispatch */}
            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-2.5 lg:grid-cols-12">
              {/* Lane Management */}
              <div className="lg:col-span-6">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Lane Management (Block / Reopen)
                  </span>
                  {metrics.blockedLanes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        sim.clearAllLaneBlockages();
                        onNotify('All blocked lanes reopened.', 'info');
                      }}
                      className="text-[10px] font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      Reopen All ({metrics.blockedLanes.length})
                    </button>
                  )}
                </div>
                <div className="grid max-h-24 grid-cols-2 gap-1 overflow-auto pr-0.5 sm:grid-cols-2">
                  {BLOCKABLE_LANES.map((item) => {
                    const key = `${item.roadId}:${item.lane}`;
                    const blocked = blockedKeys.has(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleToggleLaneBlock(item.roadId, item.lane, item.label)}
                        className={`flex items-center justify-between gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                          blocked
                            ? 'border-amber-400 bg-amber-50 text-amber-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span className={blocked ? 'text-amber-700' : 'text-emerald-700'}>
                          {blocked ? 'BLOCKED' : 'OPEN'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pedestrian Crossing Requests */}
              <div className="lg:col-span-3">
                <div className="mb-1.5 text-[11px] font-semibold text-slate-700">
                  Pedestrian Crossing Requests
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleTriggerPed('INT_A')}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                  >
                    <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Request INT-A</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTriggerPed('INT_B')}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                  >
                    <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Request INT-B</span>
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1 font-mono text-[10px] tabular-nums text-slate-600">
                  <div className="rounded border border-slate-100 bg-[#F7F9FC] px-2 py-1">
                    <span className="font-semibold text-slate-800">A:</span> N:{intA.pedWaitingBySide.N} S:{intA.pedWaitingBySide.S} E:{intA.pedWaitingBySide.E} W:{intA.pedWaitingBySide.W}
                  </div>
                  <div className="rounded border border-slate-100 bg-[#F7F9FC] px-2 py-1">
                    <span className="font-semibold text-slate-800">B:</span> N:{intB.pedWaitingBySide.N} S:{intB.pedWaitingBySide.S} E:{intB.pedWaitingBySide.E} W:{intB.pedWaitingBySide.W}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleToggleNoFootpath}
                  className={`mt-1.5 w-full rounded-md border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                    isNoFootpathNorth
                      ? 'border-amber-400 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isNoFootpathNorth ? 'Restore North Footpath' : 'Test No-Footpath Margin'}
                </button>
              </div>

              {/* Emergency Dispatch */}
              <div className="lg:col-span-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Emergency Priority (Demo)
                  </span>
                  {metrics.activeEmergencyCount > 0 && (
                    <button
                      type="button"
                      onClick={handleEndEmergencies}
                      className="text-[10px] font-semibold text-rose-700 hover:underline cursor-pointer"
                    >
                      End ({metrics.activeEmergencyCount})
                    </button>
                  )}
                </div>
                <div className="mb-1.5 grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => handleQuickAddEmergency('Ambulance')}
                    className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                  >
                    + Ambulance
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAddEmergency('Fire and Rescue')}
                    className="rounded-md border border-orange-200 bg-orange-50 px-1.5 py-1 text-[10px] font-semibold text-orange-800 hover:bg-orange-100 cursor-pointer whitespace-nowrap"
                  >
                    + Fire
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAddEmergency('Police')}
                    className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-1 text-[10px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                  >
                    + Police
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDispatchEmergency('A_W_IN', 'West→East A→B')}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                  >
                    <Siren className="h-3 w-3" aria-hidden="true" />
                    <span>W→E (A→B)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDispatchEmergency('B_E_IN', 'East→West B→A')}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                  >
                    <Siren className="h-3 w-3" aria-hidden="true" />
                    <span>E→W (B→A)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDispatchEmergency('A_N_IN', 'North→South A')}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                  >
                    <Siren className="h-3 w-3" aria-hidden="true" />
                    <span>N→S INT-A</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDispatchEmergency('B_N_IN', 'North→South B')}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                  >
                    <Siren className="h-3 w-3" aria-hidden="true" />
                    <span>N→S INT-B</span>
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  {signalMode === 'adaptive'
                    ? 'Adaptive clears pedestrians & yellow/all-red before granting green.'
                    : 'Fixed-Time ignores priority (for fair baseline contrast).'}
                </p>
              </div>
            </div>

            <div className="rounded-md border border-slate-200 bg-[#F7F9FC] px-2.5 py-1.5 text-[10px] text-slate-600">
              <strong className="text-slate-800">Pedestrian Safety Rules:</strong> Use footpaths · Cross only at zebra crossings · Follow WALK signals · Avoid phones/headphones while crossing · Look both ways · No footpath: walk on extreme right margin facing oncoming traffic.
            </div>
          </div>
        )}

        {/* TAB 3: SIGNAL LOGIC */}
        {dockOpen && dockTab === 'logic' && (
          <div className="pointer-events-auto flex w-full max-w-[1080px] flex-col gap-2.5 rounded-xl border border-slate-200 bg-white/98 p-3.5 text-xs shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-1.5">
                {(['INT_A', 'INT_B'] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedInt(id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      selectedInt === id
                        ? 'bg-slate-900 text-white'
                        : 'bg-[#EEF3F8] text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {id === 'INT_A' ? 'INT-A · Benz Circle' : 'INT-B · MG Road Link'}
                  </button>
                ))}
                <span className="ml-2 text-[11px] text-slate-500">
                  Active: <strong className="text-slate-800">{metrics.controllerLabel}</strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRunBenchmark}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
                >
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Compare Fixed vs Adaptive (180s)</span>
                </button>
                {onOpenComparison && (
                  <button
                    type="button"
                    onClick={onOpenComparison}
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 cursor-pointer whitespace-nowrap"
                  >
                    Full Report →
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-teal-200/80 bg-teal-50/70 px-3 py-2 text-[11px] leading-relaxed text-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-teal-900">
                  {activeInt.phaseState} ({activeInt.phaseRemainingSec.toFixed(1)}s / {activeInt.currentGreenTargetSec.toFixed(1)}s) → Next: {activeInt.nextPhaseState}
                </span>
                <span className="font-mono text-[10px] text-teal-800">
                  NS score {activeInt.nsDemandScore} ({activeInt.nsCalculatedGreenSec}s, ~{activeInt.nsEstimatedClearable} veh) · EW score {activeInt.ewDemandScore} ({activeInt.ewCalculatedGreenSec}s, ~{activeInt.ewEstimatedClearable} veh) · Cycles {activeInt.completedCycles}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-700">
                <span>
                  {activeInt.safetyHoldActive
                    ? 'Safety hold active: ALL RED until crossing pedestrians and vehicles clear.'
                    : activeInt.emergencyPriorityAxis
                      ? `Emergency priority active on ${activeInt.emergencyApproach ?? activeInt.emergencyPriorityAxis} (${activeInt.emergencyIntent ?? 'straight'}) — safe clearance enforced.`
                      : latestDec?.reason ??
                        'Live weighted demand continuously evaluated from queue, PCU mix, wait time, arrival rate, and pedestrians.'}
                </span>
                <span className="font-mono font-semibold text-slate-600">
                  Green alloc — N:{activeInt.greenTimeSecByApproach.N}s S:{activeInt.greenTimeSecByApproach.S}s E:{activeInt.greenTimeSecByApproach.E}s W:{activeInt.greenTimeSecByApproach.W}s
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="overflow-auto rounded-lg border border-slate-100">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead className="bg-[#EEF3F8] text-slate-600">
                    <tr>
                      <th className="px-2 py-1 font-semibold">App</th>
                      <th className="px-2 py-1 font-semibold">Sig</th>
                      <th className="px-2 py-1 font-semibold">Veh</th>
                      <th className="px-2 py-1 font-semibold">Queue</th>
                      <th className="px-2 py-1 font-semibold">PCU</th>
                      <th className="px-2 py-1 font-semibold">Wait</th>
                      <th className="px-2 py-1 font-semibold">Score</th>
                      <th className="px-2 py-1 font-semibold">PedW</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800">
                    {(['N', 'S', 'E', 'W'] as const).map((dir) => {
                      const ap = activeInt.approachMetrics[dir];
                      return (
                        <tr key={dir}>
                          <td className="px-2 py-1 font-semibold text-slate-900">{dir}</td>
                          <td className={`px-2 py-1 font-semibold ${signalColorClass(ap.currentPhase)}`}>
                            {ap.currentPhase[0]}
                          </td>
                          <td className="px-2 py-1">{ap.totalVehicles}</td>
                          <td className="px-2 py-1">{ap.queueLength}</td>
                          <td className="px-2 py-1">{ap.pcuEquivalent ?? ap.queueLength}</td>
                          <td className="px-2 py-1">{ap.avgWaitSec}s</td>
                          <td className="px-2 py-1 font-semibold text-teal-800">{activeInt.approachDemandScores[dir]}</td>
                          <td className="px-2 py-1">{ap.pedestrianWaiting}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {benchmark ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-2.5 text-[11px] tabular-nums">
                  <div className="mb-1.5 flex items-center justify-between font-semibold text-slate-900">
                    <span>Same-Seed Comparison (Seed {benchmark.seed}, 180s)</span>
                    <button
                      type="button"
                      onClick={() => setBenchmark(null)}
                      className="text-[10px] font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      Show Scores
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                    <div className="text-slate-500">Metric</div>
                    <div className="font-semibold text-blue-800">Fixed-Time</div>
                    <div className="font-semibold text-teal-800">Adaptive</div>
                    <div className="text-slate-700">Avg Wait</div>
                    <div>{benchmark.fixed.avgWaitSec}s</div>
                    <div>
                      {benchmark.adaptive.avgWaitSec}s{' '}
                      <span className="text-[10px] text-teal-700">
                        ({benchmark.waitReductionPct >= 0 ? `-${benchmark.waitReductionPct}%` : `+${Math.abs(benchmark.waitReductionPct)}%`})
                      </span>
                    </div>
                    <div className="text-slate-700">Completed</div>
                    <div>{benchmark.fixed.completedVehicles}</div>
                    <div>{benchmark.adaptive.completedVehicles}</div>
                    <div className="text-slate-700">Link A↔B</div>
                    <div>{benchmark.fixed.linkTripsCompleted}</div>
                    <div>{benchmark.adaptive.linkTripsCompleted}</div>
                    <div className="text-slate-700">Peds / Safe</div>
                    <div>
                      {benchmark.fixed.pedsCompleted} / {benchmark.fixed.safetyOk ? 'OK' : 'FAIL'}
                    </div>
                    <div>
                      {benchmark.adaptive.pedsCompleted} / {benchmark.adaptive.safetyOk ? 'OK' : 'FAIL'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="overflow-auto rounded-lg border border-slate-100">
                  <table className="w-full text-left font-mono text-[11px] tabular-nums">
                    <thead className="bg-[#EEF3F8] text-slate-600">
                      <tr>
                        <th className="px-2 py-1 font-semibold">Demand</th>
                        <th className="px-2 py-1 font-semibold">Queue</th>
                        <th className="px-2 py-1 font-semibold">Wait</th>
                        <th className="px-2 py-1 font-semibold">Arr</th>
                        <th className="px-2 py-1 font-semibold">Fair</th>
                        <th className="px-2 py-1 font-semibold">Link-</th>
                        <th className="px-2 py-1 font-semibold">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-800">
                      {latestDec ? (
                        (['NS', 'EW', 'PED'] as const).map((k) => {
                          const s = latestDec.scores[k];
                          return (
                            <tr key={k}>
                              <td className="px-2 py-1 font-semibold text-slate-900">{k}</td>
                              <td className="px-2 py-1">{s.queueTerm}</td>
                              <td className="px-2 py-1">{s.waitTerm}</td>
                              <td className="px-2 py-1">{s.arrivalTerm}</td>
                              <td className="px-2 py-1">{s.fairnessBonus}</td>
                              <td className="px-2 py-1">-{s.downstreamPenalty}</td>
                              <td className="px-2 py-1 font-bold text-teal-800">{s.totalScore}</td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={7} className="px-2 py-3 text-center text-slate-500">
                            Weighted scores populate at the first phase evaluation.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: EVENT LOG */}
        {dockOpen && dockTab === 'events' && (
          <div className="pointer-events-auto w-full max-w-[1080px] rounded-xl border border-slate-200 bg-white/98 p-3.5 text-xs shadow-xl">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex flex-wrap items-center gap-1">
                {(['all', 'signal', 'lane', 'pedestrian', 'emergency', 'safety', 'volume', 'scenario'] as const).map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setEventFilter(cat)}
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold capitalize cursor-pointer ${
                        eventFilter === cat
                          ? 'bg-slate-900 text-white'
                          : 'bg-[#EEF3F8] text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ),
                )}
              </div>
              <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                Showing {filteredEvents.length} of {metrics.eventLog.length} events
              </span>
            </div>

            <div className="max-h-40 space-y-1 overflow-auto pr-1">
              {filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start gap-2 rounded-md border border-slate-100 bg-[#F7F9FC] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="w-12 shrink-0 font-mono text-[10px] font-semibold text-slate-500 tabular-nums">
                    {ev.simTimeSec.toFixed(1)}s
                  </span>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${eventTagClass(
                      ev.category,
                    )}`}
                  >
                    {ev.category}
                  </span>
                  <span className="leading-snug text-slate-800">{ev.message}</span>
                </div>
              ))}
              {filteredEvents.length === 0 && (
                <div className="py-4 text-center text-[11px] text-slate-500">
                  No events recorded for this filter yet.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: LIVE STATE */}
        {dockOpen && dockTab === 'data' && (
          <div className="pointer-events-auto w-full max-w-[1080px] rounded-xl border border-slate-200 bg-white/98 p-3.5 text-xs shadow-xl">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                <span>Cars: <strong>{metrics.countsByType.Car}</strong></span>
                <span>Motorcycles: <strong>{metrics.countsByType.Motorcycle}</strong></span>
                <span>Buses: <strong>{metrics.countsByType.Bus}</strong></span>
                <span>Trucks: <strong>{metrics.countsByType.Truck}</strong></span>
                <span>Emergency: <strong className={metrics.countsByType.Emergency > 0 ? 'text-rose-700' : ''}>{metrics.countsByType.Emergency}</strong></span>
                <span>Queued: <strong>{metrics.queuedVehicles}</strong></span>
                <span>Avg wait: <strong>{metrics.avgWaitSec}s</strong></span>
              </div>
              <div className="flex items-center gap-x-3 text-slate-600">
                <span>Flow: <strong>{metrics.throughputPerHour} veh/hr</strong></span>
                <span>Peds done: <strong>{metrics.completedPedestrians}</strong></span>
              </div>
            </div>

            <div className="max-h-36 overflow-auto rounded-lg border border-slate-100">
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead className="sticky top-0 bg-[#EEF3F8] text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5 font-semibold">ID</th>
                    <th className="px-2.5 py-1.5 font-semibold">Type</th>
                    <th className="px-2.5 py-1.5 font-semibold">Road</th>
                    <th className="px-2.5 py-1.5 font-semibold">Lane</th>
                    <th className="px-2.5 py-1.5 font-semibold">Speed</th>
                    <th className="px-2.5 py-1.5 font-semibold">Turn</th>
                    <th className="px-2.5 py-1.5 font-semibold">Dest</th>
                    <th className="px-2.5 py-1.5 font-semibold">Wait</th>
                    <th className="px-2.5 py-1.5 font-semibold">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {vehicleRows.map((row) => (
                    <tr
                      key={row.id}
                      className={row.type === 'Emergency' ? 'bg-rose-50/70 font-semibold' : ''}
                    >
                      <td className="px-2.5 py-1 font-semibold text-teal-800">{row.id}</td>
                      <td className={`px-2.5 py-1 ${row.type === 'Emergency' ? 'text-rose-700' : ''}`}>
                        {row.type}
                      </td>
                      <td className="px-2.5 py-1">{row.road}</td>
                      <td className="px-2.5 py-1">L{row.lane}</td>
                      <td className="px-2.5 py-1">{row.speedKmh} km/h</td>
                      <td className="px-2.5 py-1">{row.turn}</td>
                      <td className="px-2.5 py-1">{row.destination}</td>
                      <td className="px-2.5 py-1">{row.waitSec}s</td>
                      <td className="px-2.5 py-1">{row.state}</td>
                    </tr>
                  ))}
                  {vehicleRows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-2.5 py-3 text-center text-slate-500">
                        No active vehicles in network.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
