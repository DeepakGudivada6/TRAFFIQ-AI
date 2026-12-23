import { useState } from 'react';
import { Download, FileJson, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import type { CameraFeed, ViolationRecord } from '../types/traffic';
import { useTrafficSimulation } from '../context/TrafficSimulationContext';
import { downloadSessionCsv, generateSimulationPdfReport } from '../utils/pdfReport';

interface ReportsPageProps {
  cameras: CameraFeed[];
  violations: ViolationRecord[];
  onNotify: (msg: string, tone?: 'info' | 'success') => void;
}

type ReportSection = 'comparison' | 'timeseries' | 'intersections' | 'violations';

export function ReportsPage({ cameras, violations, onNotify }: ReportsPageProps) {
  const {
    sessions,
    emergencySummary,
    selectedSessionId,
    setSelectedSessionId,
    analyticsLoading: loading,
    analyticsError,
  } = useTrafficSimulation();
  const [reportSection, setReportSection] = useState<ReportSection>('comparison');

  const session =
    sessions.find((s) => s.sessionId === selectedSessionId) ?? sessions[0] ?? null;

  const handleExportCsv = () => {
    if (reportSection === 'violations') {
      const link = document.createElement('a');
      link.href = '/api/reports/export?type=violations&format=csv';
      link.download = 'traffiq-violations-demo.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onNotify('Exporting violations log as CSV.', 'success');
      return;
    }
    if (!session) return;
    downloadSessionCsv(session, 'ALL', 'both');
    onNotify(`Downloaded CSV report for stored session ${session.sessionId}.`, 'success');
  };

  const handleExportPdf = () => {
    if (!session) return;
    generateSimulationPdfReport(session, {
      intersectionFilter: 'ALL',
      strategyFilter: 'both',
      emergencySummary,
    });
    onNotify(`Downloaded PDF simulation report for ${session.sessionId}.`, 'success');
  };

  const handleExportJson = () => {
    if (reportSection === 'violations') {
      const link = document.createElement('a');
      link.href = '/api/reports/export?type=violations&format=json';
      link.download = 'traffiq-violations-demo.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onNotify('Exporting violations log as JSON.', 'success');
      return;
    }
    if (!session) return;
    const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `traffiq-${session.sessionId}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify(`Exported stored simulation session ${session.sessionId} as JSON.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Simulation reports & downloads
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Download CSV traffic data, JSON payloads, or full PDF simulation reports directly in
            the browser without any paid services. Every number comes from actual stored simulation
            sessions.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!session && reportSection !== 'violations'}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download PDF Report</span>
          </button>
          <button
            type="button"
            disabled={!session && reportSection !== 'violations'}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-teal-500/50 hover:text-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            disabled={!session && reportSection !== 'violations'}
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-blue-500/40 hover:text-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {analyticsError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <span className="font-semibold">Unable to load stored simulation sessions:</span>{' '}
          {analyticsError}. Synthetic violation exports remain available below.
        </div>
      )}

      {/* Stored Session Selector */}
      <div className="panel-surface flex flex-wrap items-center justify-between gap-3 rounded-xl p-4">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <label className="min-w-[260px] flex-1 text-xs font-semibold text-slate-700">
            Stored Simulation Session
            <select
              value={session?.sessionId ?? ''}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              disabled={loading || sessions.length === 0}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-1.5 font-mono text-[11px] text-slate-900"
            >
              {sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionDate} · {s.scenarioLabel} · {s.durationSec}s · seed {s.seed} ({s.sessionId})
                </option>
              ))}
            </select>
          </label>
        </div>

        {session && (
          <div className="text-right text-[11px] text-slate-500">
            <div className="font-semibold text-slate-800">PDF Includes</div>
            <div>Metadata · KPIs · Fixed vs Adaptive · Pedestrians · Density · Phases · Observations</div>
          </div>
        )}
      </div>

      {/* Report Section Selector */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        {(
          [
            {
              id: 'comparison',
              title: 'Fixed vs Adaptive Summary',
              desc: session
                ? `${session.comparison.length} measured metrics on seed ${session.seed} (${session.durationSec}s).`
                : 'Loading session...',
            },
            {
              id: 'timeseries',
              title: 'Time-Series Traffic Data',
              desc: session
                ? `${session.timeSeries.length} sampled intervals of wait, queue, throughput, and congestion.`
                : 'Loading session...',
            },
            {
              id: 'intersections',
              title: 'Intersections & Signal Phases',
              desc: `INT-A & INT-B density, queues, and phase timing (${cameras.length} monitored nodes).`,
            },
            {
              id: 'violations',
              title: 'Violation Review Log',
              desc:
                violations.length === 0
                  ? 'Waiting for live data — 0 logged records.'
                  : `${violations.length} local records pending or verified by human review.`,
            },
          ] as const
        ).map((opt) => {
          const active = reportSection === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setReportSection(opt.id)}
              className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                active
                  ? 'border-teal-600 bg-teal-50/70 shadow-xs'
                  : 'border-slate-200 bg-white shadow-xs hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold text-slate-900">{opt.title}</span>
                <Download
                  className={`h-3.5 w-3.5 ${active ? 'text-teal-600' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{opt.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Preview Table */}
      <div className="panel-surface overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 text-xs">
          <span className="font-display font-bold text-slate-900">Report data preview</span>
          <span className="font-mono text-[11px] text-slate-500">
            {reportSection === 'violations'
              ? 'Source: DEMO_DATA'
              : `Source: STORED_SIMULATION (${session?.sessionId ?? 'loading'})`}
          </span>
        </div>

        <div className="overflow-x-auto">
          {reportSection !== 'violations' && !session && (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              {loading
                ? 'Loading stored simulation sessions...'
                : 'No stored simulation session available yet. Run a session from Traffic Analytics to generate comparison reports.'}
            </div>
          )}
          {reportSection === 'comparison' && session && (
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">Metric</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Fixed-Time</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Adaptive</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Diff (A − F)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">% Change</th>
                  <th className="px-4 py-2.5 font-semibold">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {session.comparison.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F7F9FC]">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{m.label}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-blue-700">
                      {m.fixedValue} {m.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-teal-700">
                      {m.adaptiveValue} {m.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {m.rawDiff > 0 ? '+' : ''}
                      {m.rawDiff}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {m.pctChange === null ? 'N/A' : `${m.pctChange > 0 ? '+' : ''}${m.pctChange.toFixed(1)}%`}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-[11px] font-semibold capitalize ${
                        m.outcome === 'improved'
                          ? 'text-emerald-700'
                          : m.outcome === 'deteriorated'
                            ? 'text-rose-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {m.outcome}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportSection === 'timeseries' && session && (
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">Time</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Wait (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Queue (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Throughput (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Congestion (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Ped Wait (F / A)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {session.timeSeries.map((pt) => (
                  <tr key={pt.timeSec} className="hover:bg-[#F7F9FC]">
                    <td className="px-4 py-2 font-mono font-semibold text-slate-900">{pt.label}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {pt.fixedAvgWaitSec}s / <span className="text-teal-700">{pt.adaptiveAvgWaitSec}s</span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {pt.fixedQueueLength} / <span className="text-teal-700">{pt.adaptiveQueueLength}</span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {pt.fixedThroughputPerHr} / <span className="text-teal-700">{pt.adaptiveThroughputPerHr}</span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {pt.fixedCongestionPct}% / <span className="text-teal-700">{pt.adaptiveCongestionPct}%</span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      {pt.fixedAvgPedWaitSec}s / <span className="text-teal-700">{pt.adaptiveAvgPedWaitSec}s</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportSection === 'intersections' && session && (
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">Intersection</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Avg Density (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Peak Density (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Avg Queue (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Avg Wait (F / A)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Phase Transitions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(['INT_A', 'INT_B'] as const).map((id) => {
                  const f = session.fixed.intersections[id];
                  const a = session.adaptive.intersections[id];
                  return (
                    <tr key={id} className="hover:bg-[#F7F9FC]">
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{a.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {f.avgDensityPct}% / <span className="text-teal-700">{a.avgDensityPct}%</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {f.peakDensityPct}% / <span className="text-teal-700">{a.peakDensityPct}%</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {f.avgQueueVeh} / <span className="text-teal-700">{a.avgQueueVeh}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {f.avgWaitSec}s / <span className="text-teal-700">{a.avgWaitSec}s</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {f.phaseTransitionCount} / {a.phaseTransitionCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {reportSection === 'violations' && (
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">Reference</th>
                  <th className="px-4 py-2.5 font-semibold">Demo Vehicle</th>
                  <th className="px-4 py-2.5 font-semibold">Type</th>
                  <th className="px-4 py-2.5 font-semibold">City</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Sample Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {violations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">
                      Waiting for live data — no violation records available to export.
                    </td>
                  </tr>
                ) : (
                  violations.map((v) => (
                    <tr key={v.id} className="hover:bg-[#F7F9FC]">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{v.referenceCode}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{v.demoVehicleId}</td>
                      <td className="px-4 py-2.5 text-slate-800">{v.type}</td>
                      <td className="px-4 py-2.5 text-slate-600">{v.city}</td>
                      <td className="px-4 py-2.5 text-slate-600">{v.reviewStatus}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        ₹{v.suggestedFineInr.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
