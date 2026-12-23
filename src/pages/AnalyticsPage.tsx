import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  FileText,
  Minus,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Siren,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AnalyticsIntersectionFilter,
  AnalyticsStrategyFilter,
  SignalPhaseDistribution,
} from '../types/analytics';
import type { EmergencyCategory } from '../types/traffic';
import { useTrafficSimulation } from '../context/TrafficSimulationContext';
import { ANALYTICS_SCENARIO_CATALOG } from '../simulation/analyticsEngine';
import { downloadSessionCsv, generateSimulationPdfReport } from '../utils/pdfReport';
import { formatNumber } from '../utils/formatters';

interface AnalyticsPageProps {
  onNotify?: (msg: string, tone?: 'info' | 'success') => void;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #E2E8F0',
  borderRadius: '10px',
  boxShadow: '0 12px 32px -6px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.05)',
  fontSize: '12px',
  color: '#0F172A',
  padding: '8px 12px',
};

const VEHICLE_COLORS: Record<string, string> = {
  Car: '#2563EB',
  Motorcycle: '#0D9488',
  Bus: '#4F46E5',
  Truck: '#EA580C',
  Emergency: '#E11D48',
};

const PHASE_COLORS = {
  'NS Green': '#0D9488',
  'EW Green': '#2563EB',
  'Ped Walk': '#10B981',
  'Yellow / Clear': '#F59E0B',
  'All-Red': '#E11D48',
};

function densityTone(pct: number): { bg: string; border: string; text: string; label: string } {
  if (pct >= 70) {
    return { bg: 'bg-rose-50', border: 'border-rose-300', text: 'text-rose-800', label: 'Congested' };
  }
  if (pct >= 45) {
    return { bg: 'bg-amber-50', border: 'border-amber-300', text: 'text-amber-800', label: 'Heavy' };
  }
  if (pct >= 25) {
    return { bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-800', label: 'Moderate' };
  }
  return { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-800', label: 'Smooth' };
}

function phaseDistToChart(d: SignalPhaseDistribution) {
  return [
    { name: 'NS Green', value: d.nsGreenSec, color: PHASE_COLORS['NS Green'] },
    { name: 'EW Green', value: d.ewGreenSec, color: PHASE_COLORS['EW Green'] },
    { name: 'Ped Walk', value: d.pedWalkSec, color: PHASE_COLORS['Ped Walk'] },
    { name: 'Yellow / Clear', value: d.clearanceAmberSec, color: PHASE_COLORS['Yellow / Clear'] },
    { name: 'All-Red', value: d.allRedSec, color: PHASE_COLORS['All-Red'] },
  ].filter((x) => x.value > 0);
}

export function AnalyticsPage({ onNotify }: AnalyticsPageProps) {
  const {
    sessions,
    emergencySummary,
    selectedSessionId,
    setSelectedSessionId,
    analyticsLoading: loading,
    analyticsError: error,
    refreshAnalytics: loadSessions,
    runAndSaveSession,
    removeSession,
  } = useTrafficSimulation();

  // Interactive Filters
  const [scenarioFilter, setScenarioFilter] = useState<string>('ALL');
  const [intersectionFilter, setIntersectionFilter] = useState<AnalyticsIntersectionFilter>('ALL');
  const [strategyFilter, setStrategyFilter] = useState<AnalyticsStrategyFilter>('both');
  const [trendMetric, setTrendMetric] = useState<
    'wait' | 'queue' | 'congestion' | 'throughput' | 'ped'
  >('wait');
  const [volumeMode, setVolumeMode] = useState<'hourly_rate' | 'by_class'>('by_class');

  // Run & Save New Simulation Session form
  const [showRunForm, setShowRunForm] = useState(false);
  const [runningSim, setRunningSim] = useState(false);
  const [runScenarioId, setRunScenarioId] = useState('ns_peak');
  const [runDuration, setRunDuration] = useState(180);
  const [runSeed, setRunSeed] = useState('202625');
  const [runEmergency, setRunEmergency] = useState(true);
  const [runEmCategory, setRunEmCategory] = useState<EmergencyCategory>('Ambulance');

  const scenarioOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) {
      map.set(s.scenarioId, s.scenarioLabel);
    }
    return Array.from(map.entries());
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    if (scenarioFilter === 'ALL') return sessions;
    return sessions.filter((s) => s.scenarioId === scenarioFilter);
  }, [sessions, scenarioFilter]);

  const session = useMemo(() => {
    return (
      filteredSessions.find((s) => s.sessionId === selectedSessionId) ??
      filteredSessions[0] ??
      null
    );
  }, [filteredSessions, selectedSessionId]);

  const handleRunAndSave = async () => {
    const tpl =
      ANALYTICS_SCENARIO_CATALOG.find((c) => c.scenarioId === runScenarioId) ??
      ANALYTICS_SCENARIO_CATALOG[0];
    const parsedSeed = Number.parseInt(runSeed, 10);
    const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : 202625;
    setRunningSim(true);
    try {
      const created = await runAndSaveSession({
        ...tpl,
        seed,
        durationSec: runDuration,
        includeEmergencyDrill: runEmergency,
        emergencyCategory: runEmCategory,
        isSeededBaseline: false,
      });
      setScenarioFilter('ALL');
      setShowRunForm(false);
      onNotify?.(
        `Saved new simulation session ${created.sessionId} (${created.scenarioLabel}, ${created.durationSec}s).`,
        'success',
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not run simulation session.');
    } finally {
      setRunningSim(false);
    }
  };

  const handleDeleteSession = async () => {
    if (!session || session.isSeededBaseline) return;
    try {
      await removeSession(session.sessionId);
      onNotify?.(`Removed stored session ${session.sessionId}.`, 'info');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not delete session.');
    }
  };

  const handleExportCsv = () => {
    if (!session) return;
    downloadSessionCsv(session, intersectionFilter, strategyFilter);
    onNotify?.(`Downloaded CSV for session ${session.sessionId}.`, 'success');
  };

  const handleExportPdf = () => {
    if (!session) return;
    generateSimulationPdfReport(session, {
      intersectionFilter,
      strategyFilter,
      emergencySummary,
    });
    onNotify?.(`Generated PDF report for session ${session.sessionId}.`, 'success');
  };

  // Scope-aware computed views strictly from the selected stored session
  const activeResult = useMemo(() => {
    if (!session) return null;
    return strategyFilter === 'fixed' ? session.fixed : session.adaptive;
  }, [session, strategyFilter]);

  const vehicleClassDonut = useMemo(() => {
    if (!activeResult) return [];
    return (['Car', 'Motorcycle', 'Bus', 'Truck', 'Emergency'] as const)
      .map((vc) => ({
        name: vc,
        value: activeResult.completedByType[vc],
        color: VEHICLE_COLORS[vc],
      }))
      .filter((d) => d.value > 0);
  }, [activeResult]);

  const phaseDonut = useMemo(() => {
    if (!activeResult) return [];
    const dist =
      intersectionFilter === 'ALL'
        ? activeResult.signalPhaseDistribution
        : activeResult.intersections[intersectionFilter].phaseDistribution;
    return phaseDistToChart(dist);
  }, [activeResult, intersectionFilter]);

  const trendData = useMemo(() => {
    if (!session) return [];
    return session.timeSeries.map((pt) => {
      if (trendMetric === 'wait') {
        return {
          label: pt.label,
          fixed: pt.fixedAvgWaitSec,
          adaptive: pt.adaptiveAvgWaitSec,
        };
      }
      if (trendMetric === 'queue') {
        return {
          label: pt.label,
          fixed:
            intersectionFilter === 'INT_A'
              ? pt.fixedIntAQueue
              : intersectionFilter === 'INT_B'
                ? pt.fixedIntBQueue
                : pt.fixedQueueLength,
          adaptive:
            intersectionFilter === 'INT_A'
              ? pt.adaptiveIntAQueue
              : intersectionFilter === 'INT_B'
                ? pt.adaptiveIntBQueue
                : pt.adaptiveQueueLength,
        };
      }
      if (trendMetric === 'congestion') {
        return {
          label: pt.label,
          fixed:
            intersectionFilter === 'INT_A'
              ? pt.fixedIntADensityPct
              : intersectionFilter === 'INT_B'
                ? pt.fixedIntBDensityPct
                : pt.fixedCongestionPct,
          adaptive:
            intersectionFilter === 'INT_A'
              ? pt.adaptiveIntADensityPct
              : intersectionFilter === 'INT_B'
                ? pt.adaptiveIntBDensityPct
                : pt.adaptiveCongestionPct,
        };
      }
      if (trendMetric === 'throughput') {
        return {
          label: pt.label,
          fixed: pt.fixedThroughputPerHr,
          adaptive: pt.adaptiveThroughputPerHr,
        };
      }
      return {
        label: pt.label,
        fixed: pt.fixedAvgPedWaitSec,
        adaptive: pt.adaptiveAvgPedWaitSec,
      };
    });
  }, [session, trendMetric, intersectionFilter]);

  const trendMeta = {
    wait: { title: 'Average Vehicle Waiting Time Over Session', unit: 's' },
    queue: { title: 'Queue Length Trajectory', unit: ' veh' },
    congestion: { title: 'Congestion / Density Index Trend', unit: '%' },
    throughput: { title: 'Cumulative Annualized Throughput Rate', unit: ' v/h' },
    ped: { title: 'Average Pedestrian Waiting Time', unit: 's' },
  }[trendMetric];

  const densityBarData = useMemo(() => {
    if (!session) return [];
    const ids: Array<'INT_A' | 'INT_B'> =
      intersectionFilter === 'ALL' ? ['INT_A', 'INT_B'] : [intersectionFilter];
    return ids.flatMap((id) =>
      (['N', 'S', 'E', 'W'] as const).map((dir) => ({
        label: `${id === 'INT_A' ? 'INT-A' : 'INT-B'} ${dir}`,
        fixed: session.fixed.intersections[id].approaches[dir].avgDensityPct,
        adaptive: session.adaptive.intersections[id].approaches[dir].avgDensityPct,
      })),
    );
  }, [session, intersectionFilter]);

  const shownIntersections: Array<'INT_A' | 'INT_B'> =
    intersectionFilter === 'ALL' ? ['INT_A', 'INT_B'] : [intersectionFilter];

  if (loading && sessions.length === 0) {
    return (
      <div className="space-y-4">
        <div className="h-20 animate-pulse rounded-xl bg-slate-200/80" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200/80" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl bg-slate-200/80" />
      </div>
    );
  }

  if (error || !session || !activeResult) {
    return (
      <div className="panel-surface rounded-xl p-8 text-center">
        <h2 className="font-display text-base font-bold text-slate-900">
          {error ? 'Live Backend Not Connected' : 'Waiting for Live Data — No Stored Sessions Yet'}
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-500">
          {error ??
            'No traffic analytics sessions are stored yet. Run an on-demand Fixed-Time vs Adaptive simulation session to generate real measured charts and PDF/CSV reports.'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {!error && (
            <button
              type="button"
              disabled={runningSim}
              onClick={() => void handleRunAndSave()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{runningSim ? 'Running Simulation...' : 'Run & Save Session'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSessions()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Traffic analytics & stored simulation reports
            </h2>
            <span className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-800">
              ACTUAL STORED RESULTS
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            All charts, comparisons, and exports derive directly from deterministic simulation
            sessions stored on the backend. No predetermined improvement numbers are used.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRunForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Run & Save Session</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-teal-500 hover:text-teal-700 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export PDF Report</span>
          </button>
        </div>
      </div>

      {/* Collapsible Run & Save New Simulation Panel */}
      {showRunForm && (
        <div className="panel-surface rounded-xl border-teal-200 bg-teal-50/40 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-display text-sm font-bold text-slate-900">
              Execute & persist a new simulation session
            </span>
            <span className="text-[11px] text-slate-500">
              Runs both Fixed-Time & Adaptive on identical arrival schedules
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-xs font-medium text-slate-700">
              Scenario
              <select
                value={runScenarioId}
                onChange={(e) => setRunScenarioId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                {ANALYTICS_SCENARIO_CATALOG.map((sc) => (
                  <option key={sc.scenarioId} value={sc.scenarioId}>
                    {sc.scenarioLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-700">
              Duration (seconds)
              <select
                value={runDuration}
                onChange={(e) => setRunDuration(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value={120}>120s (2 min)</option>
                <option value={180}>180s (3 min)</option>
                <option value={240}>240s (4 min)</option>
                <option value={300}>300s (5 min)</option>
              </select>
            </label>

            <label className="text-xs font-medium text-slate-700">
              Random Seed
              <input
                type="number"
                value={runSeed}
                onChange={(e) => setRunSeed(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
              />
            </label>

            <div className="text-xs font-medium text-slate-700">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={runEmergency}
                  onChange={(e) => setRunEmergency(e.target.checked)}
                  className="accent-teal-600"
                />
                <span>Include Emergency Drill</span>
              </label>
              <select
                value={runEmCategory}
                disabled={!runEmergency}
                onChange={(e) => setRunEmCategory(e.target.value as EmergencyCategory)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-50"
              >
                <option value="Ambulance">Ambulance</option>
                <option value="Police">Police</option>
                <option value="Fire and Rescue">Fire and Rescue</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                disabled={runningSim}
                onClick={() => void handleRunAndSave()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{runningSim ? 'Running…' : 'Run & Store'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar: Scenario / Session / Intersection / Strategy */}
      <div className="panel-surface grid grid-cols-1 gap-3 rounded-xl p-4 sm:grid-cols-2 lg:grid-cols-12">
        <label className="text-[11px] font-semibold text-slate-600 lg:col-span-3">
          Simulation Scenario
          <select
            value={scenarioFilter}
            onChange={(e) => setScenarioFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F7F9FC] px-2.5 py-1.5 text-xs font-medium text-slate-900"
          >
            <option value="ALL">All Scenarios ({sessions.length} stored)</option>
            {scenarioOptions.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-semibold text-slate-600 lg:col-span-4">
          Simulation Session / Date
          <div className="mt-1 flex items-center gap-1.5">
            <select
              value={session.sessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-[#F7F9FC] px-2.5 py-1.5 font-mono text-[11px] text-slate-900"
            >
              {filteredSessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionDate} · {s.scenarioLabel} · {s.durationSec}s · seed {s.seed}
                  {s.isSeededBaseline ? ' (Baseline)' : ' (Saved)'}
                </option>
              ))}
            </select>
            {!session.isSeededBaseline && (
              <button
                type="button"
                onClick={() => void handleDeleteSession()}
                title="Delete saved session"
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-300 hover:text-rose-700 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </label>

        <label className="text-[11px] font-semibold text-slate-600 lg:col-span-2">
          Intersection
          <select
            value={intersectionFilter}
            onChange={(e) => setIntersectionFilter(e.target.value as AnalyticsIntersectionFilter)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F7F9FC] px-2.5 py-1.5 text-xs font-medium text-slate-900"
          >
            <option value="ALL">All Corridor</option>
            <option value="INT_A">INT-A · Benz Circle</option>
            <option value="INT_B">INT-B · MG Road</option>
          </select>
        </label>

        <div className="text-[11px] font-semibold text-slate-600 lg:col-span-3">
          Control Strategy
          <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5">
            {(
              [
                ['both', 'Compare'],
                ['adaptive', 'Adaptive'],
                ['fixed', 'Fixed'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStrategyFilter(val)}
                className={`rounded-md py-1 text-[11px] font-semibold cursor-pointer ${
                  strategyFilter === val
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Strip (real stored session metrics) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <div className="panel-surface rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Total Vehicles</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatNumber(activeResult.completedVehicles)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
            of {session.totalScheduledVehicles} scheduled
          </div>
        </div>

        <div className="panel-surface rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Avg Vehicle Wait</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-teal-700">
            {activeResult.avgVehicleWaitSec}s
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
            F:{session.fixed.avgVehicleWaitSec}s · A:{session.adaptive.avgVehicleWaitSec}s
          </div>
        </div>

        <div className="panel-surface rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Max / Avg Queue</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {activeResult.maxQueueLength}
            <span className="text-sm font-medium text-slate-400"> / {activeResult.avgQueueLength}</span>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">vehicles queued</div>
        </div>

        <div className="panel-surface rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Throughput</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700">
            {formatNumber(activeResult.throughputPerHour)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500">veh/hr annualized</div>
        </div>

        <div className="panel-surface rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Pedestrian Wait</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-600">
            {activeResult.avgPedestrianWaitSec}s
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
            {activeResult.completedPedestrians} crossings done
          </div>
        </div>

        <div className="panel-surface rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-500">Safety & Emergency</div>
          <div className="mt-1 flex items-center gap-1 font-mono text-base font-bold text-emerald-700">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>{activeResult.safetyOk ? '0 Conflicts' : `${activeResult.safetyIssueCount} Issues`}</span>
          </div>
          <div
            className="mt-0.5 text-[10px] text-slate-500 tabular-nums"
            title={
              session.emergencyStats.enabled
                ? 'Includes a scripted emergency drill — differs from ComparisonPage presets (no drill).'
                : undefined
            }
          >
            {session.emergencyStats.enabled
              ? `Drill on · ${session.emergencyStats.adaptivePriorityGrants} grants`
              : `${emergencySummary?.totalLoggedEvents ?? 0} logged drills`}
          </div>
        </div>
      </div>

      {/* Row 1: Line Chart (Congestion Trends) + Bar Chart (Volume by Interval / Hourly Rate) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="panel-surface rounded-xl p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">{trendMeta.title}</h3>
              <p className="text-[11px] text-slate-500">
                Sampled every {session.sampleIntervalSec}s · Scope: {intersectionFilter} · Seed {session.seed}
              </p>
            </div>
            <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5">
              {(
                [
                  ['wait', 'Wait'],
                  ['queue', 'Queue'],
                  ['congestion', 'Congestion'],
                  ['throughput', 'Throughput'],
                  ['ped', 'Ped Wait'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTrendMetric(id)}
                  className={`rounded px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                    trendMetric === id ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} unit={trendMeta.unit} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                {strategyFilter !== 'adaptive' && (
                  <Line
                    type="monotone"
                    dataKey="fixed"
                    name="Fixed-Time"
                    stroke="#2563EB"
                    strokeWidth={2.2}
                    dot={{ r: 2.5 }}
                  />
                )}
                {strategyFilter !== 'fixed' && (
                  <Line
                    type="monotone"
                    dataKey="adaptive"
                    name="Adaptive"
                    stroke="#0D9488"
                    strokeWidth={2.4}
                    dot={{ r: 2.5 }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel-surface rounded-xl p-5 xl:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Traffic Volume by Interval
              </h3>
              <p className="text-[11px] text-slate-500">
                Derived directly from session completion timestamps
              </p>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5">
              <button
                type="button"
                onClick={() => setVolumeMode('by_class')}
                className={`rounded px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  volumeMode === 'by_class' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                By Class
              </button>
              <button
                type="button"
                onClick={() => setVolumeMode('hourly_rate')}
                className={`rounded px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  volumeMode === 'hourly_rate' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                Hourly Rate
              </button>
            </div>
          </div>

          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={session.volumeByInterval} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="bucket" stroke="#64748B" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                {volumeMode === 'by_class' ? (
                  <>
                    <Bar dataKey="motorcycles" name="Motorcycles" stackId="v" fill={VEHICLE_COLORS.Motorcycle} />
                    <Bar dataKey="cars" name="Cars" stackId="v" fill={VEHICLE_COLORS.Car} />
                    <Bar dataKey="buses" name="Buses" stackId="v" fill={VEHICLE_COLORS.Bus} />
                    <Bar dataKey="trucks" name="Trucks" stackId="v" fill={VEHICLE_COLORS.Truck} />
                    <Bar dataKey="emergency" name="Emergency" stackId="v" fill={VEHICLE_COLORS.Emergency} radius={[3, 3, 0, 0]} />
                  </>
                ) : (
                  <>
                    {strategyFilter !== 'adaptive' && (
                      <Bar dataKey="fixedHourlyRate" name="Fixed (v/h)" fill="#2563EB" radius={[3, 3, 0, 0]} />
                    )}
                    {strategyFilter !== 'fixed' && (
                      <Bar dataKey="adaptiveHourlyRate" name="Adaptive (v/h)" fill="#0D9488" radius={[3, 3, 0, 0]} />
                    )}
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Row 2: Two Donut Charts (Vehicle Classification + Signal Phase Distribution) + Emergency Stats */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="panel-surface rounded-xl p-5">
          <h3 className="font-display text-sm font-bold text-slate-900">Vehicle Classification</h3>
          <p className="text-[11px] text-slate-500">
            Completed vehicles ({activeResult.label})
          </p>
          <div className="mt-2 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={vehicleClassDonut}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={2}
                >
                  {vehicleClassDonut.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1.5 text-[11px]">
            {vehicleClassDonut.map((d) => (
              <div key={d.name} className="flex items-center justify-between rounded bg-[#F7F9FC] px-2 py-1">
                <span className="flex items-center gap-1.5 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                  {d.name}
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">{d.value}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel-surface rounded-xl p-5">
          <h3 className="font-display text-sm font-bold text-slate-900">Signal Phase Distribution</h3>
          <p className="text-[11px] text-slate-500">
            Exact time share · {intersectionFilter} · {activeResult.mode === 'fixed' ? 'Fixed-Time' : 'Adaptive'}
          </p>
          <div className="mt-2 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={phaseDonut}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={2}
                >
                  {phaseDonut.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val) => [`${val}s`, 'Duration']} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1.5 text-[11px]">
            {phaseDonut.map((d) => (
              <div key={d.name} className="flex items-center justify-between rounded bg-[#F7F9FC] px-2 py-1">
                <span className="flex items-center gap-1.5 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                  {d.name}
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">{d.value}s</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel-surface flex flex-col justify-between rounded-xl p-5">
          <div>
            <div className="flex items-center gap-2">
              <Siren className="h-4 w-4 text-rose-600" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Emergency Event Statistics
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              In-session priority drill + simulated officer incident log
            </p>

            <div className="mt-3 rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs">
              <div className="font-semibold text-slate-900">
                Session Drill:{' '}
                <span className={session.emergencyStats.enabled ? 'text-teal-700' : 'text-slate-500'}>
                  {session.emergencyStats.enabled ? session.emergencyStats.category : 'Disabled'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {session.emergencyStats.note}
                {session.emergencyStats.enabled
                  ? ' (Note: ComparisonPage presets run without an emergency drill, so absolute waits may differ slightly.)'
                  : ''}
              </p>
              {session.emergencyStats.enabled && (
                <div className="mt-2.5 grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="rounded bg-white p-1.5 border border-slate-200">
                    <div className="text-sm font-bold text-teal-700">
                      {session.emergencyStats.adaptivePriorityGrants}
                    </div>
                    <div className="text-[9px] text-slate-500">Grants</div>
                  </div>
                  <div className="rounded bg-white p-1.5 border border-slate-200">
                    <div className="text-sm font-bold text-amber-700">
                      {session.emergencyStats.adaptiveSafeClearances}
                    </div>
                    <div className="text-[9px] text-slate-500">Clearances</div>
                  </div>
                  <div className="rounded bg-white p-1.5 border border-slate-200">
                    <div className="text-sm font-bold text-blue-700">
                      {session.emergencyStats.adaptivePedProtectedHolds}
                    </div>
                    <div className="text-[9px] text-slate-500">Ped Holds</div>
                  </div>
                </div>
              )}
            </div>

            {emergencySummary && (
              <div className="mt-3 space-y-1.5 text-xs">
                <div className="text-[11px] font-semibold text-slate-600">
                  Officer Dashboard History ({emergencySummary.totalLoggedEvents} simulated events)
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  <div className="rounded border border-teal-200 bg-teal-50 py-1.5">
                    <div className="font-mono font-bold text-teal-800">
                      {emergencySummary.byCategory.Ambulance}
                    </div>
                    <div className="text-[10px] text-teal-700">Ambulance</div>
                  </div>
                  <div className="rounded border border-blue-200 bg-blue-50 py-1.5">
                    <div className="font-mono font-bold text-blue-800">
                      {emergencySummary.byCategory.Police}
                    </div>
                    <div className="text-[10px] text-blue-700">Police</div>
                  </div>
                  <div className="rounded border border-amber-200 bg-amber-50 py-1.5">
                    <div className="font-mono font-bold text-amber-800">
                      {emergencySummary.byCategory['Fire and Rescue']}
                    </div>
                    <div className="text-[10px] text-amber-700">Fire & Rescue</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:border-teal-500 hover:text-teal-700 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Full PDF Report</span>
          </button>
        </section>
      </div>

      {/* Row 3: Traffic Density Visualization (Intersection & Approach Heatmaps + Comparison Bar) */}
      <section className="panel-surface rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Traffic Density by Intersection & Approach
            </h3>
            <p className="text-[11px] text-slate-500">
              Mean carriageway occupancy (0–100%), queue length, and average approach wait ({activeResult.label})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
            <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">Smooth &lt;25%</span>
            <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-blue-800">Moderate 25–44%</span>
            <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-800">Heavy 45–69%</span>
            <span className="rounded border border-rose-300 bg-rose-50 px-2 py-0.5 text-rose-800">Congested ≥70%</span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            {shownIntersections.map((id) => {
              const info = activeResult.intersections[id];
              return (
                <div key={id} className="rounded-xl border border-slate-200 bg-[#F7F9FC] p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xs font-bold text-slate-900">{info.name}</span>
                    <span className="font-mono text-xs font-bold tabular-nums text-teal-700">
                      Avg {info.avgDensityPct}%
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {(['N', 'S', 'E', 'W'] as const).map((dir) => {
                      const ap = info.approaches[dir];
                      const tone = densityTone(ap.avgDensityPct);
                      return (
                        <div
                          key={dir}
                          className={`rounded-lg border p-2.5 ${tone.bg} ${tone.border}`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className={tone.text}>Approach {dir}</span>
                            <span className={`font-mono tabular-nums ${tone.text}`}>
                              {ap.avgDensityPct}%
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-600 tabular-nums">
                            <span>Q: {ap.avgQueueVeh} veh</span>
                            <span>Wait: {ap.avgWaitSec}s</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="h-56 w-full lg:col-span-5">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={densityBarData} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" stroke="#64748B" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} unit="%" />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                {strategyFilter !== 'adaptive' && (
                  <Bar dataKey="fixed" name="Fixed (%)" fill="#2563EB" radius={[3, 3, 0, 0]} />
                )}
                {strategyFilter !== 'fixed' && (
                  <Bar dataKey="adaptive" name="Adaptive (%)" fill="#0D9488" radius={[3, 3, 0, 0]} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Row 4: Fixed-Time vs Adaptive Performance Comparison Table */}
      <section className="panel-surface overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Fixed-Time vs. Adaptive Performance Comparison
            </h3>
            <p className="text-[11px] text-slate-500">
              Identical seed ({session.seed}), schedule ({session.scheduleFingerprint}), road geometry, and {session.durationSec}s window
            </p>
          </div>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
              session.overallVerdict === 'adaptive_better'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : session.overallVerdict === 'fixed_better'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {session.overallVerdict === 'adaptive_better'
              ? 'Adaptive Led Overall'
              : session.overallVerdict === 'fixed_better'
                ? 'Fixed-Time Led Overall'
                : 'Mixed Measured Outcome'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Metric</th>
                <th className="px-4 py-2.5 text-right font-semibold">Fixed-Time</th>
                <th className="px-4 py-2.5 text-right font-semibold">Adaptive</th>
                <th className="px-4 py-2.5 text-right font-semibold">Diff (A − F)</th>
                <th className="px-4 py-2.5 text-right font-semibold">% Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {session.comparison.map((row) => (
                <tr key={row.id} className="hover:bg-[#F7F9FC]">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900">{row.label}</div>
                    <div className="text-[10px] text-slate-500">{row.definition}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-blue-800">
                    {row.fixedValue} {row.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-teal-800">
                    {row.adaptiveValue} {row.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {row.rawDiff > 0 ? '+' : ''}
                    {row.rawDiff} {row.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {row.outcome === 'improved' ? (
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-700">
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        +{row.pctChange?.toFixed(1)}%
                      </span>
                    ) : row.outcome === 'deteriorated' ? (
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-rose-700">
                        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                        {row.pctChange?.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-slate-500">
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        {row.pctChange === null ? 'N/A' : '0.0%'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 5: Observations & Trade-Offs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="panel-surface rounded-xl p-5">
          <h3 className="font-display text-sm font-bold text-slate-900">Important Observations</h3>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-700">
            {session.observations.map((obs, idx) => (
              <li key={idx} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                <span>{obs}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel-surface rounded-xl p-5">
          <h3 className="font-display text-sm font-bold text-slate-900">Measured Trade-Offs & Notes</h3>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-700">
            {session.tradeoffs.map((t, idx) => (
              <li key={idx} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
