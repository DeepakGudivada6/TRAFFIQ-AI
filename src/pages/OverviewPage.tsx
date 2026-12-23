import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Eye, EyeOff, Siren } from 'lucide-react';
import { CameraViewport } from '../components/ui/CameraViewport';
import { LiveEmptyState } from '../components/ui/LiveEmptyState';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { AiTrafficBriefing } from '../components/ui/AiTrafficBriefing';
import { useTrafficSimulation } from '../context/TrafficSimulationContext';
import type { CameraFeed, NavPageId, OverviewPayload } from '../types/traffic';
import { congestionColorClass, formatNumber, signalColorClass } from '../utils/formatters';

interface OverviewPageProps {
  data: OverviewPayload;
  cameras: CameraFeed[];
  selectedCameraId: string;
  onSelectCamera: (id: string) => void;
  defaultShowDemoOverlay: boolean;
  onNavigate: (page: NavPageId) => void;
  onCycleSignal: (cam: CameraFeed) => void;
  onNotify?: (msg: string, tone?: 'info' | 'success') => void;
}

const CLASS_BAR_COLORS = ['#0D9488', '#2563EB', '#F59E0B', '#4F46E5', '#EA580C'];

export function OverviewPage({
  data,
  cameras,
  selectedCameraId,
  onSelectCamera,
  defaultShowDemoOverlay,
  onNavigate,
  onCycleSignal,
  onNotify,
}: OverviewPageProps) {
  const [showOverlay, setShowOverlay] = useState(defaultShowDemoOverlay);
  const sim = useTrafficSimulation();
  const displayWaitDeltaPct =
    sim.adaptiveMeanWaitReductionPct ?? data.summary.adaptiveDelayReductionPct;

  const activeCamera =
    cameras.find((c) => c.id === selectedCameraId) ?? cameras[0];

  const classificationData = useMemo(
    () => [
      { category: 'Motorcycles', count: data.breakdown.motorcycles },
      { category: 'Cars', count: data.breakdown.cars },
      { category: 'Auto-Rickshaws', count: data.breakdown.autoRickshaws },
      { category: 'Buses', count: data.breakdown.buses },
      { category: 'Trucks', count: data.breakdown.trucks },
    ],
    [data.breakdown],
  );

  return (
    <div className="animate-fade-up space-y-6">
      {/* Live synchronized engine snapshot bar */}
      <section className="panel-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border-l-4 border-l-teal-500 px-5 py-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
          <span className="inline-flex items-center gap-2 font-display font-bold text-slate-900">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                sim.runState === 'running'
                  ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.18)]'
                  : 'bg-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.18)]'
              }`}
            />
            Live Simulation Engine
          </span>
          <span className="hidden h-3.5 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
          <span className="font-mono tabular-nums text-slate-600">
            t={sim.metrics.simTimeSec.toFixed(1)}s
          </span>
          <span className="font-mono tabular-nums text-slate-700">
            {sim.metrics.activeVehicles} active · {sim.metrics.queuedVehicles} queued
          </span>
          <span className="font-mono tabular-nums font-medium text-teal-700">
            avg wait {sim.metrics.avgWaitSec}s · {sim.metrics.throughputPerHour} v/h
          </span>
          <span className="hidden h-3.5 w-px bg-slate-200 md:inline-block" aria-hidden="true" />
          <span className="font-mono text-[11px] text-slate-600">
            INT-A:{' '}
            <strong className={signalColorClass(sim.metrics.intersections.INT_A.nsPhase)}>
              NS {sim.metrics.intersections.INT_A.nsPhase}
            </strong>{' '}
            · INT-B:{' '}
            <strong className={signalColorClass(sim.metrics.intersections.INT_B.ewPhase)}>
              EW {sim.metrics.intersections.INT_B.ewPhase}
            </strong>
          </span>
          {sim.metrics.activeEmergencyCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('emergency')}
              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <Siren className="h-3 w-3" aria-hidden="true" />
              {sim.metrics.activeEmergencyCount} emergency active
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => onNavigate('simulation')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-100 hover:text-teal-800 cursor-pointer whitespace-nowrap"
        >
          <span>Open 3D View</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </section>

      {/* Primary visual centerpiece: Live feed slot + signal controller */}
      <section className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        <div className="flex flex-col gap-3.5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Primary corridor feed
              </h2>
              <p className="text-xs text-slate-500">
                {activeCamera
                  ? `${activeCamera.intersection} · ${activeCamera.corridor}`
                  : 'Waiting for authorized camera feed connection'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeCamera && activeCamera.demoBoxes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOverlay((v) => !v)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    showOverlay
                      ? 'border-teal-600/30 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {showOverlay ? (
                    <Eye className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  )}
                  <span>{showOverlay ? 'Hide Overlay' : 'Show Overlay'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('monitoring')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-500/40 hover:text-blue-700 cursor-pointer whitespace-nowrap"
              >
                <span>{cameras.length > 0 ? `All ${cameras.length} Cameras` : 'Camera Wall'}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {activeCamera ? (
            <>
              <CameraViewport
                camera={activeCamera}
                showDemoBoxes={showOverlay}
                aspectClass="aspect-[16/9]"
              />

              {/* Camera switcher strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                {cameras.slice(0, 6).map((cam) => {
                  const selected = cam.id === activeCamera.id;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => onSelectCamera(cam.id)}
                      className={`rounded-lg border p-2.5 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-[#F7F9FC]'
                      }`}
                    >
                      <div className="truncate text-xs font-semibold text-slate-900">{cam.city}</div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{cam.code}</div>
                      <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] font-semibold tabular-nums">
                        <span className={congestionColorClass(cam.congestion)}>{cam.densityPercent}%</span>
                        <span className={signalColorClass(cam.signalPhase)}>{cam.signalPhase}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col justify-center">
              <LiveEmptyState
                title="Live Backend Not Connected — No CCTV Feed Linked"
                description="External CCTV camera streams are not connected. You can register intersection nodes in Administration, inspect local MP4 clips in Live Traffic Monitoring, or run the 3D Traffic Simulation."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('administration')}
                      className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-teal-500/40 hover:text-teal-700 cursor-pointer"
                    >
                      Register Camera Node
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('simulation')}
                      className="rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                    >
                      Open 3D Simulation
                    </button>
                  </div>
                }
              />
            </div>
          )}
        </div>

        {/* Right column: Signal phase controller & congestion overview */}
        <div className="flex flex-col gap-5 xl:col-span-4">
          <div className="panel-surface flex flex-col justify-between rounded-xl p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Signal phase status
                </h3>
                <span className="font-mono text-[11px] text-slate-500">
                  {activeCamera ? activeCamera.code : 'INT-A'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {activeCamera
                  ? `${activeCamera.intersection} · ${activeCamera.signalMode}`
                  : 'Synced with Simulation Engine (no field controller linked)'}
              </p>

              {/* Realistic traffic lamp housing */}
              {(() => {
                const displayPhase = activeCamera
                  ? activeCamera.signalPhase
                  : sim.metrics.intersections.INT_A.nsPhase;
                return (
                  <div className="mt-4 flex items-center justify-between rounded-lg border border-slate-200 bg-[#EEF3F8] px-4 py-3.5">
                    <div className="flex items-center gap-2.5 rounded-full bg-slate-900 px-3 py-2 shadow-inner">
                      {(['RED', 'AMBER', 'GREEN'] as const).map((lamp) => {
                        const isActive = displayPhase === lamp;
                        const bg =
                          lamp === 'RED'
                            ? isActive
                              ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.85)]'
                              : 'bg-red-950/70'
                            : lamp === 'AMBER'
                              ? isActive
                                ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.85)]'
                                : 'bg-amber-950/70'
                              : isActive
                                ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.85)]'
                                : 'bg-emerald-950/70';
                        return (
                          <span
                            key={lamp}
                            aria-label={`${lamp} signal ${isActive ? 'active' : 'off'}`}
                            className={`h-4 w-4 rounded-full transition-all duration-200 ${bg}`}
                          />
                        );
                      })}
                    </div>
                    <div className="text-right">
                      <div className={`font-mono text-sm font-bold ${signalColorClass(displayPhase)}`}>
                        {displayPhase}
                      </div>
                      <div className="font-mono text-xs tabular-nums text-slate-600">
                        {activeCamera
                          ? `${activeCamera.signalRemainingSec}s remaining`
                          : 'Simulation state'}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="mt-4 flex items-center gap-2.5">
              {activeCamera && (
                <button
                  type="button"
                  onClick={() => onCycleSignal(activeCamera)}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500/50 hover:text-teal-700 cursor-pointer whitespace-nowrap"
                >
                  Step Signal Phase
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('simulation')}
                className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 cursor-pointer whitespace-nowrap"
              >
                Open 3D View
              </button>
            </div>
          </div>

          {/* Congestion overview bars */}
          <div className="panel-surface flex-1 rounded-xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Congestion overview
              </h3>
              <span className="text-[11px] text-slate-500">
                {cameras.length > 0 ? 'Active feeds' : 'Awaiting feeds'}
              </span>
            </div>
            {cameras.length === 0 ? (
              <div className="mt-4">
                <LiveEmptyState
                  compact
                  title="Waiting for Live Data"
                  description="No corridor sensors connected yet."
                />
              </div>
            ) : (
              <div className="mt-4 space-y-3.5">
                {cameras.slice(0, 5).map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => onSelectCamera(cam.id)}
                    className="group block w-full text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-slate-700 group-hover:text-teal-700">
                        {cam.intersection}
                      </span>
                      <span className={`shrink-0 font-mono font-semibold tabular-nums ${congestionColorClass(cam.congestion)}`}>
                        {cam.densityPercent}% · {cam.congestion}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EEF3F8]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          cam.densityPercent >= 80
                            ? 'bg-red-500'
                            : cam.densityPercent >= 60
                              ? 'bg-amber-500'
                              : cam.densityPercent >= 45
                                ? 'bg-teal-600'
                                : 'bg-emerald-500'
                        }`}
                        style={{ width: `${cam.densityPercent}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Full-width crisp key metrics strip */}
      <section className="panel-surface grid grid-cols-2 divide-y divide-slate-200 rounded-xl sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Vehicles / hour</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900">
            {data.dataAvailable !== false && data.summary.activeCameras > 0 ? (
              <AnimatedNumber value={data.summary.totalVehiclesPerHour} />
            ) : (
              <span className="font-mono text-slate-400">—</span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {data.summary.activeCameras > 0 ? 'Live feed total' : 'Waiting for live data'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Traffic density</div>
          <div className="mt-1.5 text-2xl font-bold text-teal-700">
            {data.dataAvailable !== false && data.summary.activeCameras > 0 ? (
              <AnimatedNumber value={data.summary.avgDensityPercent} suffix="%" />
            ) : (
              <span className="font-mono text-slate-400">—</span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {data.summary.activeCameras > 0 ? 'Corridor average' : 'No sensor feed'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Congestion status</div>
          <div className={`mt-1.5 font-display text-xl font-bold ${data.summary.activeCameras > 0 ? congestionColorClass(data.summary.congestionStatus) : 'text-slate-400'}`}>
            {data.summary.activeCameras > 0 ? data.summary.congestionStatus : 'Waiting'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {data.summary.activeCameras > 0 ? 'Live estimate' : 'No active feeds'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Active cameras</div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-blue-700">
            {data.summary.activeCameras}/{data.summary.totalCameras}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Registered nodes</div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Avg wait time</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900">
            {data.dataAvailable !== false && data.summary.activeCameras > 0 ? (
              <AnimatedNumber value={data.summary.avgWaitTimeSec} suffix="s" />
            ) : (
              <span className="font-mono text-slate-400">—</span>
            )}
          </div>
          <div
            className={`mt-0.5 text-[11px] font-medium ${
              displayWaitDeltaPct > 0
                ? 'text-emerald-700'
                : displayWaitDeltaPct < 0
                  ? 'text-rose-700'
                  : 'text-slate-500'
            }`}
          >
            {displayWaitDeltaPct > 0
              ? `-${displayWaitDeltaPct}% avg wait (saved runs)`
              : displayWaitDeltaPct < 0
                ? `+${Math.abs(displayWaitDeltaPct)}% avg wait (saved runs)`
                : 'No live delay data'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Active alerts</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-600">
            <AnimatedNumber value={data.summary.activeAlertsCount} />
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Open or monitoring</div>
        </div>
      </section>

      {/* Analytics charts */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="panel-surface rounded-xl p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Traffic flow trend
              </h3>
              <p className="text-xs text-slate-500">
                Hourly traffic volume across connected corridors
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
            >
              Open analytics
            </button>
          </div>
          {data.hourlyFlow.length === 0 ? (
            <div className="mt-4 flex h-64 items-center justify-center">
              <LiveEmptyState
                compact
                title="Waiting for Live Data"
                description="Connect live traffic counters or inspect deterministic simulation runs in Traffic Analytics."
              />
            </div>
          ) : (
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.hourlyFlow} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="flowTealLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0D9488" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#0D9488" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="bikeBlueLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="hour" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '10px',
                      boxShadow: '0 12px 32px -6px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.05)',
                      fontSize: '12px',
                      color: '#0F172A',
                      padding: '8px 12px',
                    }}
                  />
                  <Area type="monotone" dataKey="total" name="Total vehicles" stroke="#0D9488" strokeWidth={2.4} fill="url(#flowTealLight)" animationDuration={650} />
                  <Area type="monotone" dataKey="motorcycles" name="Motorcycles" stroke="#2563EB" strokeWidth={1.9} fill="url(#bikeBlueLight)" animationDuration={700} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="panel-surface rounded-xl p-5 lg:col-span-5">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Vehicle classification
            </h3>
            <p className="text-xs text-slate-500">
              Hourly count by Indian vehicle category
            </p>
          </div>
          {classificationData.every((d) => d.count === 0) ? (
            <div className="mt-4 flex h-64 items-center justify-center">
              <LiveEmptyState
                compact
                title="Waiting for Live Data"
                description="No vehicle detection counts received from live feeds yet."
              />
            </div>
          ) : (
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classificationData} layout="vertical" margin={{ top: 4, right: 16, left: 18, bottom: 0 }}>
                  <CartesianGrid stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="category"
                    width={94}
                    stroke="#475569"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    formatter={(v) => [formatNumber(Number(v)), 'Vehicles/hr']}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '10px',
                      boxShadow: '0 12px 32px -6px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.05)',
                      fontSize: '12px',
                      color: '#0F172A',
                      padding: '8px 12px',
                    }}
                  />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={20} animationDuration={650}>
                    {classificationData.map((entry, idx) => (
                      <Cell
                        key={entry.category}
                        fill={CLASS_BAR_COLORS[idx % CLASS_BAR_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Recent alerts & incidents */}
      <section className="panel-surface rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Recent traffic alerts &amp; incidents
            </h3>
            <p className="text-xs text-slate-500">
              Operational advisories from connected monitoring feeds
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('violations')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
          >
            View violations log
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-2.5 pr-4">Advisory</th>
                <th className="py-2.5 pr-4">Location</th>
                <th className="py-2.5 pr-4">Severity</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.alerts.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                    Waiting for live data — no active alerts received.
                  </td>
                </tr>
              )}
              {data.alerts.map((alert) => (
                <tr key={alert.id} className="transition-colors hover:bg-[#F7F9FC]">
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-slate-900">{alert.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{alert.description}</div>
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-600 whitespace-nowrap">
                    {alert.location} · {alert.city}
                  </td>
                  <td className="py-3 pr-4 text-xs whitespace-nowrap">
                    <span
                      className={
                        alert.severity === 'High'
                          ? 'font-semibold text-red-700'
                          : alert.severity === 'Medium'
                            ? 'font-semibold text-amber-700'
                            : 'font-medium text-teal-700'
                      }
                    >
                      {alert.severity}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-600 whitespace-nowrap">
                    {alert.status}
                  </td>
                  <td className="py-3 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                    {alert.timestamp}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <AiTrafficBriefing onNotify={onNotify} />
    </div>
  );
}
