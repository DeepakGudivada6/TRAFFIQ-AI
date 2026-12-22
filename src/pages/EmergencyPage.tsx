import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  ArrowRight,
  CheckCircle2,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Square,
  Users,
} from 'lucide-react';
import { INTERSECTIONS, OUTER_EW_EXTENT, OUTER_NS_EXTENT, ROADS } from '../simulation/network';
import {
  EMERGENCY_ROUTE_OPTIONS,
  TrafficNetworkEngine,
  type EmergencyRequestStatus,
  type SimVehicleEntity,
  type TrafficMetricsSnapshot,
} from '../simulation/trafficEngine';
import type {
  EmergencyCategory,
  EmergencyCorridor,
  EmergencyEventStatus,
  NavPageId,
  SignalPhase,
} from '../types/traffic';

interface EmergencyPageProps {
  emergencies: EmergencyCorridor[];
  onUpdateStatus: (id: string, status: EmergencyEventStatus) => void;
  onCreateEmergency?: (payload: {
    category: EmergencyCategory;
    incidentTitle: string;
    origin: string;
    destination: string;
    city?: string;
    routeKey: string;
    corridorNodes: string[];
    baselineEtaMin: number;
    greenCorridorEtaMin: number;
    queueCountAhead?: number;
  }) => Promise<EmergencyCorridor | null>;
  onNavigate: (page: NavPageId) => void;
}

const CATEGORY_META: Record<
  EmergencyCategory,
  {
    color: string;
    bg: string;
    border: string;
    text: string;
    hex: string;
    label: string;
    icon: typeof Ambulance;
    defaultIncident: string;
  }
> = {
  Ambulance: {
    color: 'bg-teal-600',
    bg: 'bg-teal-50',
    border: 'border-teal-300',
    text: 'text-teal-800',
    hex: '#0D9488',
    label: 'Ambulance',
    icon: Ambulance,
    defaultIncident: 'Critical Patient Transfer (Fictional Drill)',
  },
  Police: {
    color: 'bg-blue-600',
    bg: 'bg-blue-50',
    border: 'border-blue-300',
    text: 'text-blue-800',
    hex: '#2563EB',
    label: 'Police',
    icon: Shield,
    defaultIncident: 'Emergency Escort Clearance (Fictional Drill)',
  },
  'Fire and Rescue': {
    color: 'bg-orange-600',
    bg: 'bg-orange-50',
    border: 'border-orange-300',
    text: 'text-orange-800',
    hex: '#EA580C',
    label: 'Fire and Rescue',
    icon: Flame,
    defaultIncident: 'Structure Fire Response Drill (Fictional)',
  },
};

function signalDotColor(phase: SignalPhase): string {
  if (phase === 'GREEN') return '#16A34A';
  if (phase === 'AMBER') return '#F59E0B';
  return '#DC2626';
}

function requestStatusBadge(status: EmergencyRequestStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'GRANTED_GREEN':
      return {
        label: 'GRANTED GREEN',
        classes: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      };
    case 'SAFE_CLEARANCE':
      return {
        label: 'SAFE CLEARANCE (Y/ALL-RED)',
        classes: 'border-amber-200 bg-amber-50 text-amber-800',
      };
    case 'PED_PROTECTED':
      return {
        label: 'PEDESTRIAN PROTECTED',
        classes: 'border-blue-200 bg-blue-50 text-blue-800',
      };
    case 'FIXED_NO_PREEMPT':
      return {
        label: 'FIXED MODE (NO PREEMPT)',
        classes: 'border-slate-300 bg-slate-100 text-slate-700',
      };
    case 'PAUSED':
      return {
        label: 'PRIORITY PAUSED',
        classes: 'border-amber-300 bg-amber-50 text-amber-900',
      };
    default:
      return {
        label: 'STANDBY',
        classes: 'border-slate-200 bg-slate-50 text-slate-500',
      };
  }
}

function corridorStatusClasses(status: EmergencyEventStatus): string {
  switch (status) {
    case 'Active Simulation':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'Paused':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'Completed':
      return 'border-teal-200 bg-teal-50 text-teal-800';
    case 'Ended':
      return 'border-slate-200 bg-slate-100 text-slate-600';
    default:
      return 'border-blue-200 bg-blue-50 text-blue-700';
  }
}

// SVG world-to-viewport coordinate mapping matching src/simulation/network.ts
const SVG_W = 860;
const SVG_H = 320;
function worldX(wx: number): number {
  return ((wx + OUTER_EW_EXTENT) / (OUTER_EW_EXTENT * 2)) * (SVG_W - 60) + 30;
}
function worldZ(wz: number): number {
  return ((wz + OUTER_NS_EXTENT) / (OUTER_NS_EXTENT * 2)) * (SVG_H - 36) + 18;
}

export function EmergencyPage({
  emergencies,
  onUpdateStatus,
  onCreateEmergency,
  onNavigate,
}: EmergencyPageProps) {
  const engineRef = useRef<TrafficNetworkEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new TrafficNetworkEngine({
      seed: 202612,
      signalMode: 'adaptive',
      vehicleArrivalRatePerMin: 11,
      pedestrianArrivalRatePerMin: 10,
      densityMultiplier: 1.0,
    });
  }

  const [selectedCategory, setSelectedCategory] = useState<EmergencyCategory>('Ambulance');
  const [selectedRouteKey, setSelectedRouteKey] = useState<string>(EMERGENCY_ROUTE_OPTIONS[0].key);
  const [incidentTitle, setIncidentTitle] = useState('');
  const [simPaused, setSimPaused] = useState(false);
  const [signalMode, setSignalMode] = useState<'adaptive' | 'fixed'>('adaptive');
  const [metrics, setMetrics] = useState<TrafficMetricsSnapshot>(() =>
    engineRef.current!.getMetrics(),
  );
  const [activeEmergVehicles, setActiveEmergVehicles] = useState<SimVehicleEntity[]>([]);
  const [allVehicles, setAllVehicles] = useState<SimVehicleEntity[]>([]);
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);
  const [activeCorridorRecordId, setActiveCorridorRecordId] = useState<string | null>(null);

  const selectedRoute = useMemo(
    () =>
      EMERGENCY_ROUTE_OPTIONS.find((r) => r.key === selectedRouteKey) ??
      EMERGENCY_ROUTE_OPTIONS[0],
    [selectedRouteKey],
  );

  // Deterministic live simulation loop driving the emergency authority schematic
  useEffect(() => {
    const engine = engineRef.current!;
    let lastTs = performance.now();
    let uiTimer = 0;
    let raf = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      if (!simPaused) {
        engine.advanceFrame(dt);
      }
      uiTimer += dt;
      if (uiTimer >= 0.12) {
        uiTimer = 0;
        const m = engine.getMetrics();
        setMetrics(m);
        setAllVehicles(engine.vehicles.slice());
        setActiveEmergVehicles(engine.vehicles.filter((v) => v.type === 'Emergency'));
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [simPaused]);

  const handleToggleSignalMode = (mode: 'adaptive' | 'fixed') => {
    const engine = engineRef.current!;
    engine.setSignalMode(mode);
    setSignalMode(mode);
    setMetrics(engine.getMetrics());
  };

  const handleActivateEmergency = async () => {
    const engine = engineRef.current!;
    setDispatchNotice(null);
    const title = incidentTitle.trim() || CATEGORY_META[selectedCategory].defaultIncident;
    const spawned = engine.dispatchEmergencyVehicle(selectedRoute.originRoadId, {
      category: selectedCategory,
      route: selectedRoute.route,
      label: title,
    });

    if (!spawned) {
      setDispatchNotice(
        `Entry approach ${selectedRoute.originRoadId} is temporarily full — wait a moment or reset traffic and try again.`,
      );
      return;
    }

    setSimPaused(false);
    setMetrics(engine.getMetrics());
    setActiveEmergVehicles(engine.vehicles.filter((v) => v.type === 'Emergency'));
    setIncidentTitle('');

    const queueAhead = engine.vehicles.filter(
      (v) => v.id !== spawned.id && v.roadId === spawned.roadId && v.progress > spawned.progress,
    ).length;

    if (onCreateEmergency) {
      const created = await onCreateEmergency({
        category: selectedCategory,
        incidentTitle: title,
        origin: selectedRoute.originLabel,
        destination: selectedRoute.destinationLabel,
        city: 'Vijayawada',
        routeKey: selectedRoute.key,
        corridorNodes: selectedRoute.corridorNodes,
        baselineEtaMin: Number((selectedRoute.baselineEtaSec / 60 * 10).toFixed(1)),
        greenCorridorEtaMin: Number((selectedRoute.baselineEtaSec / 60 * 5.6).toFixed(1)),
        queueCountAhead: queueAhead,
      });
      if (created) setActiveCorridorRecordId(created.id);
    }
  };

  const handlePausePriority = () => {
    const engine = engineRef.current!;
    const nextPaused = !engine.isEmergencyPriorityPaused();
    engine.setEmergencyPriorityPaused(nextPaused);
    setMetrics(engine.getMetrics());
    if (activeCorridorRecordId) {
      onUpdateStatus(activeCorridorRecordId, nextPaused ? 'Paused' : 'Active Simulation');
    }
  };

  const handleEndEvent = (vehicleId?: string) => {
    const engine = engineRef.current!;
    engine.endEmergencyVehicle(vehicleId);
    setMetrics(engine.getMetrics());
    setActiveEmergVehicles(engine.vehicles.filter((v) => v.type === 'Emergency'));
    if (!vehicleId && activeCorridorRecordId) {
      onUpdateStatus(activeCorridorRecordId, 'Ended');
      setActiveCorridorRecordId(null);
    }
  };

  const handleResetSimulation = () => {
    const engine = engineRef.current!;
    engine.reset(202612, true);
    engine.setSignalMode(signalMode);
    setSimPaused(false);
    setDispatchNotice(null);
    setActiveCorridorRecordId(null);
    setMetrics(engine.getMetrics());
    setAllVehicles(engine.vehicles.slice());
    setActiveEmergVehicles([]);
  };

  const handleTriggerPedestrians = () => {
    const engine = engineRef.current!;
    engine.triggerPedestrianRequest('INT_A', undefined, 3);
    engine.triggerPedestrianRequest('INT_B', undefined, 3);
    setMetrics(engine.getMetrics());
  };

  // Highlight active route (or currently selected route preview) on SVG schematic
  const highlightRouteIds = useMemo(() => {
    if (activeEmergVehicles.length > 0) {
      const s = new Set<string>();
      for (const v of activeEmergVehicles) {
        for (const r of v.route) s.add(r);
      }
      return s;
    }
    return new Set<string>(selectedRoute.route);
  }, [activeEmergVehicles, selectedRoute]);

  const highlightHex = useMemo(() => {
    if (metrics.emergencyPriorityPaused) return '#F59E0B';
    if (activeEmergVehicles.length > 0) {
      const cat = activeEmergVehicles[0].emergencyCategory ?? 'Ambulance';
      return CATEGORY_META[cat].hex;
    }
    return CATEGORY_META[selectedCategory].hex;
  }, [metrics.emergencyPriorityPaused, activeEmergVehicles, selectedCategory]);

  const emergencyHistory = useMemo(
    () =>
      metrics.eventLog
        .filter((e) => e.category === 'emergency' || e.category === 'pedestrian' || e.category === 'signal')
        .slice(0, 14),
    [metrics.eventLog],
  );

  const activeCorridorCount = emergencies.filter((e) => e.status === 'Active Simulation').length;
  const avgEtaSaved = emergencies.length
    ? (
        emergencies.reduce((acc, e) => acc + (e.baselineEtaMin - e.greenCorridorEtaMin), 0) /
        emergencies.length
      ).toFixed(1)
    : '0.0';

  const intA = metrics.intersections.INT_A;
  const intB = metrics.intersections.INT_B;

  return (
    <div className="space-y-5">
      {/* DEMO MODE Ethics & Safety Banner */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <div className="font-semibold">
              DEMO MODE — Simulated Emergency Priority Authority Dashboard
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-amber-900/90">
              All emergency vehicles, incidents, signal transitions, and corridors are strictly
              fictional local simulations. Not connected to real emergency dispatch systems or
              public-road traffic signal infrastructure.
            </p>
          </div>
        </div>
        <span className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-mono text-[10px] font-bold tracking-wide text-amber-900">
          SAFETY INTERLOCKS ON
        </span>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Emergency traffic priority authority console
          </h2>
          <p className="text-xs text-slate-500">
            Safe multi-category preemption for Ambulance, Police, and Fire and Rescue with mandatory
            yellow/all-red clearance, conflict prevention, and pedestrian protection.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('simulation')}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
        >
          <span>Open Full 3D Corridor</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Authority KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="panel-surface rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Live Units in Sim</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {activeEmergVehicles.length}
          </div>
        </div>
        <div className="panel-surface rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Active Incidents (Demo)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
            {activeCorridorCount}
          </div>
        </div>
        <div className="panel-surface rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Avg Sim ETA Saved</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-teal-700">
            -{avgEtaSaved} min
          </div>
        </div>
        <div className="panel-surface rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Signal Conflicts</div>
          <div
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              metrics.safetyOk ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {metrics.safetyIssueCount}
          </div>
        </div>
        <div className="panel-surface rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Queued / Waiting Peds</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {metrics.queuedVehicles}
            <span className="ml-1.5 text-xs font-normal text-slate-500">
              / {metrics.waitingPedestrians}p
            </span>
          </div>
        </div>
      </div>

      {/* Main Split: Dispatch Console + Live Interactive Corridor Schematic */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Emergency Launcher & Controls */}
        <div className="panel-surface space-y-4 rounded-xl p-5 xl:col-span-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Dispatch Simulated Emergency Event
            </h3>
            <span className="rounded border border-slate-200 bg-[#EEF3F8] px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
              t = {metrics.simTimeSec.toFixed(1)}s
            </span>
          </div>

          {/* Vehicle Category Selector */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-700">1. Emergency Vehicle Category</div>
            <div className="grid grid-cols-3 gap-2">
              {(['Ambulance', 'Police', 'Fire and Rescue'] as EmergencyCategory[]).map((cat) => {
                const meta = CATEGORY_META[cat];
                const Icon = meta.icon;
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 text-center text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? `${meta.bg} ${meta.border} ${meta.text}`
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span className="leading-tight">{cat === 'Fire and Rescue' ? 'Fire & Rescue' : cat}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Route Selector */}
          <label className="block space-y-1.5 text-xs">
            <span className="font-semibold text-slate-700">2. Priority Route</span>
            <select
              value={selectedRouteKey}
              onChange={(e) => setSelectedRouteKey(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
            >
              {EMERGENCY_ROUTE_OPTIONS.map((rt) => (
                <option key={rt.key} value={rt.key}>
                  {rt.label}
                </option>
              ))}
            </select>
            <div className="text-[11px] text-slate-500">
              {selectedRoute.originLabel} → {selectedRoute.destinationLabel} ({selectedRoute.distanceMeters}m sim)
            </div>
          </label>

          {/* Optional Fictional Incident Label */}
          <label className="block space-y-1.5 text-xs">
            <span className="font-semibold text-slate-700">3. Fictional Incident Label (optional)</span>
            <input
              type="text"
              value={incidentTitle}
              onChange={(e) => setIncidentTitle(e.target.value)}
              placeholder={CATEGORY_META[selectedCategory].defaultIncident}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
            />
          </label>

          {/* Signal Controller Mode */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-700">Signal Controller Mode</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleToggleSignalMode('adaptive')}
                className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold cursor-pointer ${
                  signalMode === 'adaptive'
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Adaptive Safe Priority
              </button>
              <button
                type="button"
                onClick={() => handleToggleSignalMode('fixed')}
                className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold cursor-pointer ${
                  signalMode === 'fixed'
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Fixed-Time Baseline
              </button>
            </div>
          </div>

          {/* Primary Action Buttons */}
          <div className="space-y-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => void handleActivateEmergency()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              <Siren className="h-4 w-4" aria-hidden="true" />
              <span>Activate Emergency Priority</span>
            </button>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handlePausePriority}
                disabled={activeEmergVehicles.length === 0}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-2 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-45 cursor-pointer"
              >
                {metrics.emergencyPriorityPaused ? (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{metrics.emergencyPriorityPaused ? 'Resume' : 'Pause'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleEndEvent()}
                disabled={activeEmergVehicles.length === 0}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-2 text-[11px] font-semibold text-red-800 hover:bg-red-100 disabled:opacity-45 cursor-pointer"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                <span>End Event</span>
              </button>

              <button
                type="button"
                onClick={handleTriggerPedestrians}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-2 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ped Test</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSimPaused((p) => !p)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {simPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                <span>{simPaused ? 'Resume Clock' : 'Pause Clock'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetSimulation}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Traffic</span>
              </button>
            </div>
          </div>

          {dispatchNotice && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{dispatchNotice}</span>
            </div>
          )}
        </div>

        {/* Right: Live Corridor Schematic + Signal Priority Requests */}
        <div className="space-y-4 xl:col-span-8">
          <div className="panel-surface rounded-xl p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Live Corridor Map & Safe Signal State Visualizer
                </h3>
                <p className="text-[11px] text-slate-500">
                  {activeEmergVehicles.length > 0
                    ? `Highlighting ${activeEmergVehicles.length} active emergency route${
                        activeEmergVehicles.length === 1 ? '' : 's'
                      }${metrics.emergencyPriorityPaused ? ' (priority paused)' : ''}.`
                    : `Previewing selected route: ${selectedRoute.label}.`}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{metrics.safetyOk ? 'No Conflicting Greens' : 'Conflict Detected'}</span>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-[#EEF3F8]">
              <svg
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                className="h-auto w-full"
                role="img"
                aria-label="Live connected intersection schematic showing highlighted emergency route and non-conflicting signals"
              >
                {/* Background grid */}
                <rect x={0} y={0} width={SVG_W} height={SVG_H} fill="#EEF3F8" />

                {/* Base road asphalt geometry */}
                <rect
                  x={worldX(-OUTER_EW_EXTENT)}
                  y={worldZ(-9)}
                  width={worldX(OUTER_EW_EXTENT) - worldX(-OUTER_EW_EXTENT)}
                  height={worldZ(9) - worldZ(-9)}
                  fill="#334155"
                />
                {[INTERSECTIONS.INT_A, INTERSECTIONS.INT_B].map((intDef) => (
                  <rect
                    key={intDef.id}
                    x={worldX(intDef.cx - 9)}
                    y={worldZ(-OUTER_NS_EXTENT)}
                    width={worldX(intDef.cx + 9) - worldX(intDef.cx - 9)}
                    height={worldZ(OUTER_NS_EXTENT) - worldZ(-OUTER_NS_EXTENT)}
                    fill="#334155"
                  />
                ))}

                {/* Highlighted Emergency Route Ribbon */}
                {Array.from(highlightRouteIds).map((rId) => {
                  const road = ROADS[rId];
                  if (!road) return null;
                  const x1 = worldX(road.x0);
                  const y1 = worldZ(road.z0);
                  const x2 = worldX(road.x1);
                  const y2 = worldZ(road.z1);
                  return (
                    <line
                      key={rId}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={highlightHex}
                      strokeWidth={18}
                      strokeOpacity={metrics.emergencyPriorityPaused ? 0.3 : 0.45}
                      strokeLinecap="round"
                    />
                  );
                })}

                {/* Center median dashed lines */}
                <line
                  x1={worldX(-OUTER_EW_EXTENT)}
                  y1={worldZ(0)}
                  x2={worldX(OUTER_EW_EXTENT)}
                  y2={worldZ(0)}
                  stroke="#E2E8F0"
                  strokeWidth={1.2}
                  strokeDasharray="6 6"
                  strokeOpacity={0.55}
                />
                {[INTERSECTIONS.INT_A, INTERSECTIONS.INT_B].map((intDef) => (
                  <line
                    key={`${intDef.id}-med`}
                    x1={worldX(intDef.cx)}
                    y1={worldZ(-OUTER_NS_EXTENT)}
                    x2={worldX(intDef.cx)}
                    y2={worldZ(OUTER_NS_EXTENT)}
                    stroke="#E2E8F0"
                    strokeWidth={1.2}
                    strokeDasharray="6 6"
                    strokeOpacity={0.55}
                  />
                ))}

                {/* Signal heads on INT-A and INT-B */}
                {([intA, intB] as const).map((snap) => {
                  const def = INTERSECTIONS[snap.id];
                  const cx = worldX(def.cx);
                  const cy = worldZ(def.cz);
                  return (
                    <g key={snap.id}>
                      {/* Intersection box */}
                      <rect
                        x={cx - 19}
                        y={cy - 19}
                        width={38}
                        height={38}
                        rx={3}
                        fill="#1E293B"
                        stroke={snap.safetyHoldActive ? '#F59E0B' : '#64748B'}
                        strokeWidth={snap.safetyHoldActive ? 2.5 : 1}
                      />
                      {/* NS signal indicators */}
                      <circle cx={cx} cy={cy - 25} r={5.5} fill={signalDotColor(snap.nsPhase)} stroke="#FFFFFF" strokeWidth={1.5} />
                      <circle cx={cx} cy={cy + 25} r={5.5} fill={signalDotColor(snap.nsPhase)} stroke="#FFFFFF" strokeWidth={1.5} />
                      {/* EW signal indicators */}
                      <circle cx={cx - 25} cy={cy} r={5.5} fill={signalDotColor(snap.ewPhase)} stroke="#FFFFFF" strokeWidth={1.5} />
                      <circle cx={cx + 25} cy={cy} r={5.5} fill={signalDotColor(snap.ewPhase)} stroke="#FFFFFF" strokeWidth={1.5} />
                      {/* Center label */}
                      <text
                        x={cx}
                        y={cy + 3}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={9}
                        fontWeight={700}
                        fontFamily="monospace"
                      >
                        {snap.id === 'INT_A' ? 'INT-A' : 'INT-B'}
                      </text>
                      {/* Pedestrian phase badge */}
                      <rect
                        x={cx + 26}
                        y={cy - 44}
                        width={66}
                        height={18}
                        rx={4}
                        fill={
                          snap.pedestrianSignal === 'WALK'
                            ? '#2563EB'
                            : snap.pedestrianSignal === 'CLEAR'
                              ? '#D97706'
                              : '#FFFFFF'
                        }
                        stroke="#CBD5E1"
                      />
                      <text
                        x={cx + 59}
                        y={cy - 32}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fontFamily="monospace"
                        fill={snap.pedestrianSignal === 'DONT_WALK' ? '#334155' : '#FFFFFF'}
                      >
                        PED: {snap.pedestrianSignal === 'DONT_WALK' ? 'STOP' : snap.pedestrianSignal}
                      </text>
                    </g>
                  );
                })}

                {/* Regular & Emergency Vehicles */}
                {allVehicles.map((v) => {
                  const x = worldX(v.position.x);
                  const y = worldZ(v.position.z);
                  const isEmg = v.type === 'Emergency';
                  if (isEmg) {
                    const cat = v.emergencyCategory ?? 'Ambulance';
                    const col = CATEGORY_META[cat].hex;
                    return (
                      <g key={v.id}>
                        <circle cx={x} cy={y} r={10} fill={col} fillOpacity={0.28} />
                        <circle cx={x} cy={y} r={6.5} fill={col} stroke="#FFFFFF" strokeWidth={2} />
                        <text
                          x={x}
                          y={y - 12}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight={700}
                          fontFamily="monospace"
                          fill="#0F172A"
                        >
                          {cat === 'Fire and Rescue' ? 'FIRE' : cat === 'Police' ? 'POL' : 'AMB'}
                        </text>
                      </g>
                    );
                  }
                  return (
                    <circle
                      key={v.id}
                      cx={x}
                      cy={y}
                      r={v.type === 'Bus' || v.type === 'Truck' ? 3.8 : 2.8}
                      fill={v.state === 'queued' ? '#FBBF24' : '#E2E8F0'}
                      stroke="#0F172A"
                      strokeWidth={0.6}
                    />
                  );
                })}

                {/* Legend */}
                <g transform="translate(14, 294)">
                  <circle cx={6} cy={6} r={4} fill="#16A34A" />
                  <text x={14} y={9.5} fontSize={9} fill="#334155" fontWeight={600}>GREEN</text>
                  <circle cx={62} cy={6} r={4} fill="#F59E0B" />
                  <text x={70} y={9.5} fontSize={9} fill="#334155" fontWeight={600}>AMBER</text>
                  <circle cx={118} cy={6} r={4} fill="#DC2626" />
                  <text x={126} y={9.5} fontSize={9} fill="#334155" fontWeight={600}>RED</text>
                  <circle cx={166} cy={6} r={4} fill="#0D9488" />
                  <text x={174} y={9.5} fontSize={9} fill="#334155" fontWeight={600}>AMBULANCE</text>
                  <circle cx={246} cy={6} r={4} fill="#2563EB" />
                  <text x={254} y={9.5} fontSize={9} fill="#334155" fontWeight={600}>POLICE</text>
                  <circle cx={308} cy={6} r={4} fill="#EA580C" />
                  <text x={316} y={9.5} fontSize={9} fill="#334155" fontWeight={600}>FIRE & RESCUE</text>
                </g>
              </svg>
            </div>
          </div>

          {/* Per-Intersection Signal Priority Requests */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {metrics.emergencyRequests.map((req) => {
              const badge = requestStatusBadge(req.status);
              const snap = metrics.intersections[req.intersectionId];
              return (
                <div key={req.intersectionId} className="panel-surface rounded-xl p-4 text-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-display font-bold text-slate-900">
                      {req.intersectionName}
                    </div>
                    <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${badge.classes}`}>
                      {badge.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-[#F7F9FC] p-2.5 font-mono text-[11px]">
                    <div>
                      <div className="text-[10px] text-slate-500 font-sans">Phase</div>
                      <div className="font-bold text-slate-900">{req.currentPhaseState}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 font-sans">Queue Ahead</div>
                      <div className="font-bold text-slate-900 tabular-nums">{req.queueAhead} veh</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 font-sans">Crossing Peds</div>
                      <div className="font-bold text-blue-700 tabular-nums">
                        {req.crossingPedestrians} ({req.waitingPedestrians} wait)
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>
                      NS: <strong style={{ color: signalDotColor(snap.nsPhase) }}>{snap.nsPhase}</strong>
                      {' · '}EW: <strong style={{ color: signalDotColor(snap.ewPhase) }}>{snap.ewPhase}</strong>
                      {' · '}Box: <strong>{snap.inBoxVehicles}</strong>
                    </span>
                    <span className="font-mono">
                      {req.requestedAxis
                        ? `${req.category ?? 'Unit'} ${req.requestedAxis} (${req.distanceToLineMeters ?? 0}m)`
                        : 'No active request'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Active Emergency Vehicles Table */}
      <div className="panel-surface overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#EEF3F8] px-4 py-3">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Active Emergency Vehicles in Simulation
          </h3>
          <span className="font-mono text-[11px] text-slate-600">
            {activeEmergVehicles.length} active unit{activeEmergVehicles.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-white text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Unit ID</th>
                <th className="px-4 py-2.5 font-semibold">Category</th>
                <th className="px-4 py-2.5 font-semibold">Selected Route</th>
                <th className="px-4 py-2.5 font-semibold">Current Location</th>
                <th className="px-4 py-2.5 font-semibold">Destination</th>
                <th className="px-4 py-2.5 font-semibold">Speed</th>
                <th className="px-4 py-2.5 font-semibold">Est. Sim Travel</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeEmergVehicles.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No emergency units currently traveling in the simulation. Select a category and
                    route above and click <strong>Activate Emergency Priority</strong>.
                  </td>
                </tr>
              ) : (
                activeEmergVehicles.map((v) => {
                  const cat = v.emergencyCategory ?? 'Ambulance';
                  const meta = CATEGORY_META[cat];
                  const road = ROADS[v.roadId];
                  const remainingMeters = road ? Math.max(0, road.length - v.progress) : 0;
                  const etaSec = Math.max(1, Math.round(remainingMeters / Math.max(2, v.speed)));
                  return (
                    <tr key={v.id} className="hover:bg-[#F7F9FC]">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">{v.id}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${meta.bg} ${meta.border} ${meta.text}`}>
                          {cat}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        {v.route.join(' → ')}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{v.currentRoad}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">{v.destination}</td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                        {Math.round(v.speed * 3.6)} km/h
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums text-teal-700">
                        ~{etaSec}s to exit
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleEndEvent(v.id)}
                          className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
                        >
                          End
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Split: Fictional Emergency Corridor Incident History + Live Signal/Safety Log */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="panel-surface overflow-hidden rounded-xl xl:col-span-7">
          <div className="border-b border-slate-200 bg-[#EEF3F8] px-4 py-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Emergency Event & Corridor History (DEMO DATA)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-white text-slate-600">
                  <th className="px-3.5 py-2.5 font-semibold">Unit / Incident</th>
                  <th className="px-3.5 py-2.5 font-semibold">Category</th>
                  <th className="px-3.5 py-2.5 font-semibold">Route</th>
                  <th className="px-3.5 py-2.5 font-semibold">ETA (Demo)</th>
                  <th className="px-3.5 py-2.5 font-semibold">Status</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {emergencies.map((emg) => {
                  const cat: EmergencyCategory =
                    emg.category ??
                    (emg.unitType === 'Fire Tender'
                      ? 'Fire and Rescue'
                      : emg.unitType === 'Police Escort'
                        ? 'Police'
                        : emg.unitType);
                  const isActive = emg.status === 'Active Simulation';
                  const isPaused = emg.status === 'Paused';
                  return (
                    <tr key={emg.id} className="hover:bg-[#F7F9FC]">
                      <td className="px-3.5 py-3">
                        <div className="font-mono text-[11px] font-bold text-slate-900">
                          {emg.unitCode}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {emg.incidentTitle ?? emg.origin}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 font-medium text-slate-800 whitespace-nowrap">
                        {cat}
                      </td>
                      <td className="px-3.5 py-3 text-[11px] text-slate-600">
                        <div>{emg.origin} → {emg.destination}</div>
                        <div className="text-[10px] text-slate-400">
                          {emg.signalStatus ?? 'Safe Interlocks Armed'}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 font-mono tabular-nums whitespace-nowrap">
                        <span className="font-bold text-emerald-700">{emg.greenCorridorEtaMin}m</span>
                        <span className="text-slate-400"> / {emg.baselineEtaMin}m</span>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${corridorStatusClasses(emg.status)}`}>
                          {emg.status}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(emg.id, 'Active Simulation')}
                              className="rounded border border-teal-200 bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                            >
                              {isPaused ? 'Resume' : 'Activate'}
                            </button>
                          )}
                          {isActive && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(emg.id, 'Paused')}
                              className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                            >
                              Pause
                            </button>
                          )}
                          {(isActive || isPaused) && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(emg.id, 'Ended')}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              End
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel-surface rounded-xl p-4 xl:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Live Signal & Safety Transition Log
            </h3>
            <CheckCircle2 className="h-4 w-4 text-teal-600" aria-hidden="true" />
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1 text-[11px]">
            {emergencyHistory.length === 0 ? (
              <div className="py-8 text-center text-slate-500">
                Signal transitions and emergency priority decisions appear here in real time.
              </div>
            ) : (
              emergencyHistory.map((ev) => (
                <div
                  key={ev.id}
                  className={`rounded-lg border px-3 py-2 ${
                    ev.category === 'emergency'
                      ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                      : ev.category === 'pedestrian'
                        ? 'border-blue-200 bg-blue-50/70 text-blue-950'
                        : 'border-slate-200 bg-[#F7F9FC] text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                    <span className="uppercase font-bold">{ev.category}</span>
                    <span>t={ev.simTimeSec.toFixed(1)}s</span>
                  </div>
                  <div className="mt-0.5 leading-snug">{ev.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
