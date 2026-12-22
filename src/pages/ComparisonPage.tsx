import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Minus,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  COMPARISON_PRESETS,
  DEFAULT_COMPARISON_CONFIG,
  runComparisonExperiment,
  type ComparisonExperimentConfig,
  type ComparisonExperimentResult,
  type ComparisonPresetId,
  type MetricComparisonRow,
} from '../simulation/comparison';
import { formatNumber } from '../utils/formatters';

interface ComparisonPageProps {
  onNotify?: (msg: string, tone?: 'info' | 'success') => void;
  onOpen3DSimulation?: () => void;
}

const FIXED_COLOR = '#2563EB';
const ADAPTIVE_COLOR = '#0D9488';
const AMBER_COLOR = '#F59E0B';

const TOOLTIP_STYLE = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #E2E8F0',
  borderRadius: '10px',
  boxShadow: '0 12px 32px -6px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.05)',
  fontSize: '12px',
  color: '#0F172A',
  padding: '8px 12px',
};

function formatSignedDiff(diff: number, unit: string): string {
  const abs = Math.abs(diff);
  const formatted = Number.isInteger(abs) ? String(abs) : abs.toFixed(1);
  if (abs < 0.05) return `0 ${unit}`;
  return `${diff > 0 ? '+' : '−'}${formatted} ${unit}`;
}

function OutcomeBadgeText({ row }: { row: MetricComparisonRow }) {
  const { outcome, formatted } = row.change;
  if (outcome === 'na') {
    return <span className="font-mono text-xs text-slate-500">N/A (baseline 0)</span>;
  }
  if (outcome === 'neutral') {
    return (
      <span className="inline-flex items-center justify-end gap-1 font-mono text-xs font-semibold text-slate-600">
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        <span>0.0% · Tied</span>
      </span>
    );
  }
  if (outcome === 'improved') {
    return (
      <span className="inline-flex items-center justify-end gap-1 font-mono text-xs font-semibold text-emerald-700">
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{formatted} · Better</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-end gap-1 font-mono text-xs font-semibold text-rose-700">
      <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{formatted} · Worse</span>
    </span>
  );
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ComparisonPage({ onNotify, onOpen3DSimulation }: ComparisonPageProps) {
  const [config, setConfig] = useState<ComparisonExperimentConfig>(DEFAULT_COMPARISON_CONFIG);
  const [showCustomControls, setShowCustomControls] = useState(false);
  const [result, setResult] = useState<ComparisonExperimentResult | null>(null);
  const [history, setHistory] = useState<ComparisonExperimentResult[]>([]);
  const [running, setRunning] = useState(false);
  const [chartTab, setChartTab] = useState<'wait' | 'throughput' | 'queue' | 'flow' | 'before_after'>('wait');
  const didAutoRunRef = useRef(false);

  const executeRun = useCallback(
    (cfg: ComparisonExperimentConfig, silent = false) => {
      setRunning(true);
      // Yield one frame so the button/loading feedback paints before deterministic simulation runs
      window.setTimeout(() => {
        try {
          const next = runComparisonExperiment(cfg);
          setResult(next);
          setHistory((prev) => [next, ...prev.filter((r) => r.runId !== next.runId)].slice(0, 6));
          if (!silent && onNotify) {
            const waitRow = next.metrics.find((m) => m.id === 'avg_vehicle_wait');
            onNotify(
              `Comparison complete (seed ${next.verification.seed}, ${next.verification.durationSec}s): avg vehicle wait ${next.fixed.avgVehicleWaitSec}s Fixed vs ${next.adaptive.avgVehicleWaitSec}s Adaptive (${waitRow?.change.formatted ?? 'N/A'}).`,
              'success',
            );
          }
        } finally {
          setRunning(false);
        }
      }, 16);
    },
    [onNotify],
  );

  useEffect(() => {
    if (didAutoRunRef.current) return;
    didAutoRunRef.current = true;
    executeRun(DEFAULT_COMPARISON_CONFIG, true);
  }, [executeRun]);

  const handleSelectPreset = (presetId: ComparisonPresetId) => {
    if (presetId === 'custom') {
      setConfig((prev) => ({ ...prev, presetId: 'custom', scenarioLabel: 'Custom Scenario' }));
      setShowCustomControls(true);
      return;
    }
    const found = COMPARISON_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const nextCfg: ComparisonExperimentConfig = {
      ...config,
      ...found.config,
      presetId: found.id,
      scenarioLabel: found.label,
    };
    setConfig(nextCfg);
    executeRun(nextCfg);
  };

  const handleRandomizeSeed = () => {
    const randomSeed = Math.floor(100000 + Math.random() * 899999);
    const nextCfg = { ...config, seed: randomSeed };
    setConfig(nextCfg);
    executeRun(nextCfg);
  };

  const handleExportCsv = () => {
    if (!result) return;
    const headers = [
      'Metric',
      'Unit',
      'Direction',
      'Fixed-Time',
      'Adaptive',
      'Difference (Adaptive - Fixed)',
      'Improvement (%)',
      'Outcome',
      'Formula',
    ];
    const lines = [
      `# TRAFFIQ AI Fixed-Time vs Adaptive Signal Comparison`,
      `# Scenario: ${result.config.scenarioLabel} | Seed: ${result.verification.seed} | Duration: ${result.verification.durationSec}s | Schedule Fingerprint: ${result.verification.scheduleFingerprint}`,
      `# Scheduled Vehicles: ${result.verification.totalScheduledVehicles} | Scheduled Pedestrians: ${result.verification.totalScheduledPedestrians}`,
      headers.join(','),
      ...result.metrics.map((m) =>
        [
          `"${m.label}"`,
          m.unit,
          m.direction === 'lower_better' ? 'Lower is better' : 'Higher is better',
          m.fixedValue,
          m.adaptiveValue,
          m.rawDiff,
          m.change.pct === null ? 'N/A' : `${m.change.pct}%`,
          m.change.outcome,
          `"${m.formulaLabel}"`,
        ].join(','),
      ),
    ];
    triggerDownload(
      lines.join('\n'),
      `traffiq-comparison-seed-${result.verification.seed}-${result.verification.durationSec}s.csv`,
      'text/csv;charset=utf-8',
    );
    onNotify?.('Exported comparison results CSV.', 'success');
  };

  const handleExportJson = () => {
    if (!result) return;
    triggerDownload(
      JSON.stringify(result, null, 2),
      `traffiq-comparison-seed-${result.verification.seed}-${result.verification.durationSec}s.json`,
      'application/json;charset=utf-8',
    );
    onNotify?.('Exported full comparison dataset JSON.', 'success');
  };

  const queueSummaryBars = useMemo(() => {
    if (!result) return [];
    return [
      {
        label: 'Peak Queue',
        fixed: result.fixed.maxQueueLength,
        adaptive: result.adaptive.maxQueueLength,
      },
      {
        label: 'Average Queue',
        fixed: result.fixed.avgQueueLength,
        adaptive: result.adaptive.avgQueueLength,
      },
      {
        label: 'End Queue (INT-A)',
        fixed: result.fixed.intAEndQueue,
        adaptive: result.adaptive.intAEndQueue,
      },
      {
        label: 'End Queue (INT-B)',
        fixed: result.fixed.intBEndQueue,
        adaptive: result.adaptive.intBEndQueue,
      },
    ];
  }, [result]);

  const beforeAfterBars = useMemo(() => {
    if (!result) return [];
    return [
      {
        metric: 'Avg Vehicle Wait (s)',
        fixed: result.fixed.avgVehicleWaitSec,
        adaptive: result.adaptive.avgVehicleWaitSec,
      },
      {
        metric: 'Avg Ped Wait (s)',
        fixed: result.fixed.avgPedestrianWaitSec,
        adaptive: result.adaptive.avgPedestrianWaitSec,
      },
      {
        metric: 'Vehicles Completed',
        fixed: result.fixed.completedVehicles,
        adaptive: result.adaptive.completedVehicles,
      },
      {
        metric: 'Ped Crossings Done',
        fixed: result.fixed.completedPedestrians,
        adaptive: result.adaptive.completedPedestrians,
      },
      {
        metric: 'Peak Queue (veh)',
        fixed: result.fixed.maxQueueLength,
        adaptive: result.adaptive.maxQueueLength,
      },
      {
        metric: 'Avg Queue (veh)',
        fixed: result.fixed.avgQueueLength,
        adaptive: result.adaptive.avgQueueLength,
      },
    ];
  }, [result]);

  const headlineCards = useMemo(() => {
    if (!result) return [];
    const byId = new Map(result.metrics.map((m) => [m.id, m]));
    return [
      byId.get('avg_vehicle_wait')!,
      byId.get('throughput_hr')!,
      byId.get('max_queue')!,
      byId.get('avg_ped_wait')!,
    ];
  }, [result]);

  const activePresetDesc =
    COMPARISON_PRESETS.find((p) => p.id === config.presetId)?.description ??
    'Custom arrival rates, directional demand split, seed, and signal timing constraints.';

  return (
    <div className="space-y-6">
      {/* Page Header & Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Fixed-Time vs Adaptive Signal Performance Comparison
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Two independent simulations run side-by-side on the exact same pre-generated vehicle and
            pedestrian arrival schedule, random seed, road geometry, and duration. Only the signal
            control strategy differs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => executeRun(config)}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{running ? 'Running simulation…' : 'Rerun Comparison'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!result || running}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!result || running}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Scenario Selector & Experiment Controls */}
      <section className="panel-surface rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-1">
            {COMPARISON_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                disabled={running}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  config.presetId === preset.id
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleSelectPreset('custom')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                config.presetId === 'custom'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Custom
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <span>Seed</span>
              <input
                type="number"
                value={config.seed}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setConfig((prev) => ({
                    ...prev,
                    seed: Number.isFinite(val) && val > 0 ? val : prev.seed,
                    presetId: 'custom',
                  }));
                }}
                className="w-24 rounded-lg border border-slate-200 bg-[#F7F9FC] px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                aria-label="Experiment random seed"
              />
            </label>
            <button
              type="button"
              onClick={handleRandomizeSeed}
              disabled={running}
              title="Pick a random seed and rerun"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Seed</span>
            </button>
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5">
              {([120, 180, 300, 600] as const).map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => {
                    const next = { ...config, durationSec: dur };
                    setConfig(next);
                    executeRun(next);
                  }}
                  disabled={running}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer ${
                    config.durationSec === dur
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {dur}s
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowCustomControls((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showCustomControls ? 'Hide Parameters' : 'Parameters'}</span>
            </button>
          </div>
        </div>

        <p className="mt-2.5 text-xs text-slate-500">{activePresetDesc}</p>

        {showCustomControls && (
          <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>Base Veh Arrival / min</span>
                <span className="font-mono font-semibold tabular-nums">{config.vehicleArrivalRatePerMin}</span>
              </div>
              <input
                type="range"
                min={4}
                max={28}
                step={1}
                value={config.vehicleArrivalRatePerMin}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    vehicleArrivalRatePerMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-teal-600"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>Pedestrian Arrival / min</span>
                <span className="font-mono font-semibold tabular-nums">{config.pedestrianArrivalRatePerMin}</span>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={config.pedestrianArrivalRatePerMin}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    pedestrianArrivalRatePerMin: Number(e.target.value),
                  }))
                }
                className="w-full accent-amber-500"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>N-S Demand Multiplier</span>
                <span className="font-mono font-semibold tabular-nums">{config.nsArrivalMultiplier.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={2.2}
                step={0.05}
                value={config.nsArrivalMultiplier}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    nsArrivalMultiplier: Number(e.target.value),
                  }))
                }
                className="w-full accent-blue-600"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>E-W Demand Multiplier</span>
                <span className="font-mono font-semibold tabular-nums">{config.ewArrivalMultiplier.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={2.2}
                step={0.05}
                value={config.ewArrivalMultiplier}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    ewArrivalMultiplier: Number(e.target.value),
                  }))
                }
                className="w-full accent-blue-600"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>Fixed NS / EW Green</span>
                <span className="font-mono font-semibold tabular-nums">
                  {config.nsGreenSec}s / {config.ewGreenSec}s
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={24}
                step={1}
                value={config.nsGreenSec}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setConfig((p) => ({ ...p, presetId: 'custom', nsGreenSec: val, ewGreenSec: val }));
                }}
                className="w-full accent-blue-600"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>Adaptive Min Green</span>
                <span className="font-mono font-semibold tabular-nums">{config.minGreenSec}s</span>
              </div>
              <input
                type="range"
                min={6}
                max={16}
                step={1}
                value={config.minGreenSec}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    minGreenSec: val,
                    maxGreenSec: Math.max(val + 4, p.maxGreenSec),
                  }));
                }}
                className="w-full accent-teal-600"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>Adaptive Max Green</span>
                <span className="font-mono font-semibold tabular-nums">{config.maxGreenSec}s</span>
              </div>
              <input
                type="range"
                min={16}
                max={40}
                step={2}
                value={config.maxGreenSec}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    maxGreenSec: Math.max(p.minGreenSec + 4, Number(e.target.value)),
                  }))
                }
                className="w-full accent-teal-600"
              />
            </label>

            <label className="space-y-1 text-xs text-slate-700">
              <div className="flex justify-between font-medium">
                <span>Traffic Density Scale</span>
                <span className="font-mono font-semibold tabular-nums">
                  {Math.round(config.densityMultiplier * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.1}
                value={config.densityMultiplier}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    presetId: 'custom',
                    densityMultiplier: Number(e.target.value),
                  }))
                }
                className="w-full accent-teal-600"
              />
            </label>
          </div>
        )}
      </section>

      {!result ? (
        <div className="space-y-4" aria-busy="true">
          <div className="h-28 animate-pulse rounded-xl bg-slate-200/80" />
          <div className="h-80 animate-pulse rounded-xl bg-slate-200/80" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-200/80" />
        </div>
      ) : (
        <>
          {/* Headline 4-Column Before/After KPI Strip */}
          <section className="panel-surface grid grid-cols-1 divide-y divide-slate-200 rounded-xl sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            {headlineCards.map((row) => (
              <div key={row.id} className="p-5">
                <div className="text-xs font-medium text-slate-500">{row.label}</div>
                <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums">
                  <div>
                    <div className="text-[11px] font-medium text-blue-700">Fixed</div>
                    <div className="text-xl font-bold text-slate-900">
                      {row.unit === 'veh/hr' ? formatNumber(row.fixedValue) : row.fixedValue}
                      <span className="ml-0.5 text-xs font-normal text-slate-500">
                        {row.unit === 'veh/hr' ? '/h' : row.unit}
                      </span>
                    </div>
                  </div>
                  <span className="text-slate-300" aria-hidden="true">→</span>
                  <div>
                    <div className="text-[11px] font-medium text-teal-700">Adaptive</div>
                    <div className="text-xl font-bold text-teal-800">
                      {row.unit === 'veh/hr' ? formatNumber(row.adaptiveValue) : row.adaptiveValue}
                      <span className="ml-0.5 text-xs font-normal text-slate-500">
                        {row.unit === 'veh/hr' ? '/h' : row.unit}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                  <OutcomeBadgeText row={row} />
                  <span className="font-mono text-[11px] text-slate-400">
                    {formatSignedDiff(row.rawDiff, row.unit)}
                  </span>
                </div>
              </div>
            ))}
          </section>

          {/* Identical Scenario Verification & Result Explanation Split */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Plain-Language Judge Explanation */}
            <section className="panel-surface rounded-xl p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-800">Result Interpretation</span>
                <span>
                  {result.config.scenarioLabel} · Seed {result.verification.seed} ·{' '}
                  {result.verification.durationSec}s run
                </span>
              </div>
              <h3 className="mt-2 font-display text-lg font-bold text-slate-900">
                {result.explanation.headline}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {result.explanation.summary}
              </p>

              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <div className="text-xs font-semibold text-slate-800">Key observations</div>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
                  {result.explanation.keyObservations.map((item, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <div className="text-xs font-semibold text-slate-800">Tradeoffs & context</div>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
                  {result.explanation.tradeoffs.map((item, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-teal-800">
                  <ShieldCheck className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  <span>
                    Safety invariant:{' '}
                    {result.fixed.safetyOk && result.adaptive.safetyOk
                      ? 'Passed on both runs (0 conflicts)'
                      : `Fixed ${result.fixed.safetyIssueCount} · Adaptive ${result.adaptive.safetyIssueCount}`}
                  </span>
                </div>
                {onOpen3DSimulation && (
                  <button
                    type="button"
                    onClick={onOpen3DSimulation}
                    className="font-semibold text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
                  >
                    Inspect live in 3D Simulation →
                  </button>
                )}
              </div>
            </section>

            {/* Identical Test Conditions Proof */}
            <section className="panel-surface rounded-xl p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Identical Test Conditions
                </h3>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Matched
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Both runs consumed the same pre-generated arrival queue so upstream backpressure
                cannot alter future arrivals.
              </p>

              <dl className="mt-4 divide-y divide-slate-100 text-xs">
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Schedule fingerprint</dt>
                  <dd className="font-mono font-semibold text-slate-900">
                    {result.verification.scheduleFingerprint}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Random seed / Duration</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {result.verification.seed} · {result.verification.durationSec}s (
                    {result.verification.totalTicks} ticks)
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Scheduled vehicles</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {result.verification.totalScheduledVehicles} total
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Vehicle distribution</dt>
                  <dd className="font-mono tabular-nums text-right text-slate-800">
                    {result.verification.vehicleClassCounts.Car} Car ·{' '}
                    {result.verification.vehicleClassCounts.Motorcycle} Moto ·{' '}
                    {result.verification.vehicleClassCounts.Bus} Bus ·{' '}
                    {result.verification.vehicleClassCounts.Truck} Truck
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Scheduled pedestrians</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {result.verification.totalScheduledPedestrians} ({result.verification.pedestrianArrivalRatePerMin}/min/int)
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Directional split</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    N-S {result.verification.nsArrivalMultiplier.toFixed(2)}x · E-W{' '}
                    {result.verification.ewArrivalMultiplier.toFixed(2)}x
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Road geometry</dt>
                  <dd className="text-right text-slate-800">2 linked 4-way LHT junctions (76m)</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-slate-500">Shared safety limits</dt>
                  <dd className="text-right font-mono text-[11px] text-slate-700">
                    {result.verification.sharedConstraintsSummary}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-blue-700 font-medium">Fixed strategy</dt>
                  <dd className="text-right text-slate-800">{result.verification.fixedStrategySummary}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-teal-700 font-medium">Adaptive strategy</dt>
                  <dd className="text-right text-slate-800">{result.verification.adaptiveStrategySummary}</dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Interactive Charts Suite */}
          <section className="panel-surface rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Performance Visualizations
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sampled every {result.config.sampleIntervalSec}s from both simulation clocks ·{' '}
                  <span className="font-medium text-blue-700">Blue: Fixed-Time</span> ·{' '}
                  <span className="font-medium text-teal-700">Teal: Adaptive</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-1">
                {(
                  [
                    ['wait', 'Waiting Time'],
                    ['throughput', 'Throughput'],
                    ['queue', 'Queue Length'],
                    ['flow', 'Traffic Flow'],
                    ['before_after', 'Before & After'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setChartTab(id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      chartTab === id
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {chartTab === 'wait' && (
              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Average vehicle waiting time (seconds)
                  </h4>
                  <p className="text-xs text-slate-500">Lower curve indicates less time stopped in queues</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={result.timeSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} unit="s" />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="fixedAvgWaitSec"
                          name="Fixed-Time Avg Wait (s)"
                          stroke={FIXED_COLOR}
                          strokeWidth={2.4}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="adaptiveAvgWaitSec"
                          name="Adaptive Avg Wait (s)"
                          stroke={ADAPTIVE_COLOR}
                          strokeWidth={2.6}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Average pedestrian waiting time (seconds)
                  </h4>
                  <p className="text-xs text-slate-500">Tracks kerbside wait across protected crosswalk phases</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={result.timeSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} unit="s" />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="fixedAvgPedWaitSec"
                          name="Fixed-Time Ped Wait (s)"
                          stroke={FIXED_COLOR}
                          strokeWidth={2.2}
                          strokeDasharray="5 3"
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="adaptiveAvgPedWaitSec"
                          name="Adaptive Ped Wait (s)"
                          stroke={AMBER_COLOR}
                          strokeWidth={2.5}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {chartTab === 'throughput' && (
              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Cumulative vehicles completed
                  </h4>
                  <p className="text-xs text-slate-500">Higher curve means more vehicles exited the network</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={result.timeSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="fixedCompletedVehicles"
                          name="Fixed-Time Completed"
                          stroke={FIXED_COLOR}
                          strokeWidth={2.4}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="adaptiveCompletedVehicles"
                          name="Adaptive Completed"
                          stroke={ADAPTIVE_COLOR}
                          strokeWidth={2.6}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Normalized throughput rate (vehicles/hour)
                  </h4>
                  <p className="text-xs text-slate-500">Cumulative exit rate scaled to vehicles per hour</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={result.timeSeries} margin={{ top: 8, right: 12, left: -6, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="fixedThroughputPerHr"
                          name="Fixed-Time (veh/hr)"
                          stroke={FIXED_COLOR}
                          strokeWidth={2.4}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="adaptiveThroughputPerHr"
                          name="Adaptive (veh/hr)"
                          stroke={ADAPTIVE_COLOR}
                          strokeWidth={2.6}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {chartTab === 'queue' && (
              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Network queue length over time (vehicles)
                  </h4>
                  <p className="text-xs text-slate-500">Total stopped vehicles including spillback entry backlog</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={result.timeSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="fixedQueueLength"
                          name="Fixed-Time Queue"
                          stroke={FIXED_COLOR}
                          strokeWidth={2.2}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="adaptiveQueueLength"
                          name="Adaptive Queue"
                          stroke={ADAPTIVE_COLOR}
                          strokeWidth={2.5}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Peak, average, and ending queues
                  </h4>
                  <p className="text-xs text-slate-500">Lower bars indicate faster queue dissipation</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={queueSummaryBars} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="fixed" name="Fixed-Time" fill={FIXED_COLOR} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="adaptive" name="Adaptive" fill={ADAPTIVE_COLOR} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {chartTab === 'flow' && (
              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Traffic discharge flow per {result.config.sampleIntervalSec}s interval
                  </h4>
                  <p className="text-xs text-slate-500">Vehicles exiting the corridor in each sampling window</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={result.timeSeries.slice(1)} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="label" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="fixedIntervalFlow" name="Fixed-Time Flow" fill={FIXED_COLOR} radius={[3, 3, 0, 0]} />
                        <Bar dataKey="adaptiveIntervalFlow" name="Adaptive Flow" fill={ADAPTIVE_COLOR} radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Completed flow by vehicle class (vs scheduled fleet)
                  </h4>
                  <p className="text-xs text-slate-500">Identical scheduled vehicle counts across both controllers</p>
                  <div className="mt-3 h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={result.vehicleClasses} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="vehicleClass" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="scheduled" name="Scheduled" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="fixedCompleted" name="Fixed Completed" fill={FIXED_COLOR} radius={[3, 3, 0, 0]} />
                        <Bar dataKey="adaptiveCompleted" name="Adaptive Completed" fill={ADAPTIVE_COLOR} radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {chartTab === 'before_after' && (
              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Before (Fixed-Time) vs After (Adaptive) side-by-side
                  </h4>
                  <p className="text-xs text-slate-500">Direct comparison of core measured outcomes at t={result.verification.durationSec}s</p>
                  <div className="mt-3 h-80 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={beforeAfterBars}
                        layout="vertical"
                        margin={{ top: 8, right: 20, left: 24, bottom: 0 }}
                      >
                        <CartesianGrid stroke="#E2E8F0" horizontal={false} />
                        <XAxis type="number" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis
                          type="category"
                          dataKey="metric"
                          width={132}
                          stroke="#334155"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="fixed" name="Before: Fixed-Time" fill={FIXED_COLOR} radius={[0, 4, 4, 0]} />
                        <Bar dataKey="adaptive" name="After: Adaptive" fill={ADAPTIVE_COLOR} radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Pedestrian crossings & corridor link trips
                  </h4>
                  <p className="text-xs text-slate-500">Secondary operational totals measured over the full window</p>
                  <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-[#F7F9FC] p-4 text-xs tabular-nums">
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Connecting link trips (INT-A ↔ INT-B)</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.fixed.linkTripsCompleted} → {result.adaptive.linkTripsCompleted}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Phase transitions (both junctions)</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.fixed.phaseTransitionCount} → {result.adaptive.phaseTransitionCount}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Completed pedestrian crossings</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.fixed.completedPedestrians} → {result.adaptive.completedPedestrians}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">Active vehicles remaining at end</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.fixed.activeVehiclesEnd} → {result.adaptive.activeVehiclesEnd}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">INT-A avg approach wait (end)</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.fixed.intAEndWaitSec}s → {result.adaptive.intAEndWaitSec}s
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-600">INT-B avg approach wait (end)</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {result.fixed.intBEndWaitSec}s → {result.adaptive.intBEndWaitSec}s
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Complete 8-Metric Comparison Table */}
          <section className="panel-surface overflow-hidden rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Full 8-Metric Performance Table
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Lower-is-better: ((Fixed − Adaptive) / Fixed) × 100 · Higher-is-better: ((Adaptive − Fixed) / Fixed) × 100
                </p>
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Zero baselines return N/A
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                    <th className="px-4 py-3 font-semibold">Metric & Definition</th>
                    <th className="px-4 py-3 text-right font-semibold text-blue-800">Fixed-Time</th>
                    <th className="px-4 py-3 text-right font-semibold text-teal-800">Adaptive</th>
                    <th className="px-4 py-3 text-right font-semibold">Difference</th>
                    <th className="px-4 py-3 text-right font-semibold">% Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.metrics.map((row) => (
                    <tr key={row.id} className="hover:bg-[#F7F9FC]">
                      <td className="max-w-md px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-900">{row.label}</div>
                        <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                          {row.definition}
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
                          {row.direction === 'lower_better' ? 'Lower is better' : 'Higher is better'} ·{' '}
                          {row.formulaLabel}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono text-sm font-semibold tabular-nums text-slate-800">
                        {row.unit === 'veh/hr' ? formatNumber(row.fixedValue) : row.fixedValue}{' '}
                        <span className="text-xs font-normal text-slate-500">{row.unit}</span>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono text-sm font-semibold tabular-nums text-teal-800">
                        {row.unit === 'veh/hr' ? formatNumber(row.adaptiveValue) : row.adaptiveValue}{' '}
                        <span className="text-xs font-normal text-slate-500">{row.unit}</span>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono text-xs tabular-nums text-slate-700">
                        {formatSignedDiff(row.rawDiff, row.unit)}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                        <OutcomeBadgeText row={row} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Session Run History */}
          {history.length > 1 && (
            <section className="panel-surface overflow-hidden rounded-xl">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Recent Experiment Runs (This Session)
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs tabular-nums">
                  <thead className="bg-[#EEF3F8] text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Scenario</th>
                      <th className="px-4 py-2.5 font-semibold">Seed / Duration</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Fixed Wait</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Adaptive Wait</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Wait Change</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Throughput</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((run) => {
                      const w = run.metrics.find((m) => m.id === 'avg_vehicle_wait')!;
                      const isCurrent = run.runId === result.runId;
                      return (
                        <tr key={run.runId} className={isCurrent ? 'bg-teal-50/40' : 'hover:bg-[#F7F9FC]'}>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {run.config.scenarioLabel}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-600">
                            {run.verification.seed} · {run.verification.durationSec}s
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-800">
                            {run.fixed.avgVehicleWaitSec}s
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-teal-800 font-semibold">
                            {run.adaptive.avgVehicleWaitSec}s
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <OutcomeBadgeText row={w} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                            {run.fixed.completedVehicles} → {run.adaptive.completedVehicles}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setResult(run);
                                setConfig(run.config);
                              }}
                              disabled={isCurrent}
                              className="text-xs font-semibold text-teal-700 hover:underline disabled:text-slate-400 cursor-pointer"
                            >
                              {isCurrent ? 'Viewing' : 'Load'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
