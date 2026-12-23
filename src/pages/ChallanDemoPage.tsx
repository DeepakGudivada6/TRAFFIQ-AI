import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FilePlus2,
  FileSpreadsheet,
  Lock,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { LiveEmptyState } from '../components/ui/LiveEmptyState';
import { DEMO_PRIVACY_DISCLAIMER, lookupDemoVehicle } from '../data/demoVehicleRegistry';
import type { DemoChallanRecord, ViolationRecord } from '../types/traffic';

interface ChallanDemoPageProps {
  violations: ViolationRecord[];
  demoChallans: DemoChallanRecord[];
  initialViolationId?: string;
  onCreateChallan: (payload: {
    violationId: string;
    issuedByOfficer?: string;
    remarks?: string;
  }) => Promise<DemoChallanRecord | null>;
  onUpdateChallanStatus: (
    challanId: string,
    status: DemoChallanRecord['status'],
  ) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success') => void;
}

function challanStatusClasses(status: DemoChallanRecord['status']): string {
  switch (status) {
    case 'DEMO_DRAFT':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'DEMO_ISSUED':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'DEMO_CANCELLED':
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function escapeCsvCell(val: string | number): string {
  let str = String(val);
  if (
    typeof val !== 'number' &&
    /^[=+\-@\t\r]/.test(str) &&
    !/^[+-]?\d+(\.\d+)?%?$/.test(str)
  ) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function ChallanDemoPage({
  violations,
  demoChallans,
  initialViolationId,
  onCreateChallan,
  onUpdateChallanStatus,
  onNotify,
}: ChallanDemoPageProps) {
  const verifiedViolations = useMemo(
    () => violations.filter((v) => v.reviewStatus === 'Verified Demo'),
    [violations],
  );
  const unreviewedCount = violations.length - verifiedViolations.length;

  const [selectedChallanId, setSelectedChallanId] = useState<string>(
    demoChallans[0]?.challanId ?? '',
  );
  const [draftViolationId, setDraftViolationId] = useState<string>(() => {
    if (initialViolationId && verifiedViolations.some((v) => v.id === initialViolationId)) {
      return initialViolationId;
    }
    return verifiedViolations[0]?.id ?? '';
  });
  const [officerLabel, setOfficerLabel] = useState('Demo Traffic Officer #01 (Authorized Reviewer)');
  const [remarks, setRemarks] = useState(
    'DEMO-ONLY record prepared after manual verification of evidence snapshot.',
  );
  const [creating, setCreating] = useState(false);

  // If user arrives from ViolationsPage with a verified violation ID, focus its challan or draft selector
  useEffect(() => {
    if (!initialViolationId) return;
    const existing = demoChallans.find((c) => c.violationId === initialViolationId);
    if (existing) {
      setSelectedChallanId(existing.challanId);
    } else if (verifiedViolations.some((v) => v.id === initialViolationId)) {
      setDraftViolationId(initialViolationId);
    }
  }, [initialViolationId, demoChallans, verifiedViolations]);

  useEffect(() => {
    if (!draftViolationId && verifiedViolations.length > 0) {
      setDraftViolationId(verifiedViolations[0].id);
    }
  }, [draftViolationId, verifiedViolations]);

  const activeChallan =
    demoChallans.find((c) => c.challanId === selectedChallanId) ?? demoChallans[0] ?? null;
  const activeReg = activeChallan ? lookupDemoVehicle(activeChallan.demoRegId) : undefined;
  const selectedDraftViolation = verifiedViolations.find((v) => v.id === draftViolationId);

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftViolationId) return;
    setCreating(true);
    try {
      const created = await onCreateChallan({
        violationId: draftViolationId,
        issuedByOfficer: officerLabel.trim() || 'Demo Traffic Officer (Authorized Reviewer)',
        remarks: remarks.trim() || 'DEMO-ONLY draft created after manual officer verification.',
      });
      if (created) {
        setSelectedChallanId(created.challanId);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleExportJson = () => {
    if (!activeChallan) return;
    const payload = {
      disclaimer:
        'DEMONSTRATION CHALLAN ONLY — Not an official government notice, no real enforcement, no personal data stored.',
      ...activeChallan,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeChallan.challanId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${activeChallan.challanId} as demo JSON.`, 'success');
  };

  const handleExportCsv = () => {
    if (demoChallans.length === 0) return;
    const headers = [
      'Challan ID (DEMO)',
      'Violation Ref',
      'Fictional Reg ID',
      'Vehicle Class',
      'Category',
      'Date',
      'Time',
      'Location',
      'City',
      'Demo Fine INR',
      'Evidence Ref',
      'Status',
      'Reviewed By',
      'Data Source',
    ];
    const rows = demoChallans.map((c) =>
      [
        c.challanId,
        c.referenceCode,
        c.demoRegId,
        c.vehicleClass,
        c.violationCategory,
        c.date,
        c.time,
        c.location,
        c.city,
        c.demoFineInr,
        c.evidenceRef,
        c.status,
        c.issuedByOfficer,
        c.dataSource,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'traffiq-demo-challans.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('Exported demonstration challan register (CSV).', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Prominent Ethics / Privacy Banner */}
      <div className="no-print flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              No Real Challans Issued — No Government Database Connectivity
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900/90">
              {DEMO_PRIVACY_DISCLAIMER} Only events manually verified by an authorized reviewer can
              generate a local draft record.
            </p>
          </div>
        </div>
        <span className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-mono text-[10px] font-bold tracking-wide text-amber-900">
          {demoChallans.length === 0 ? 'WAITING FOR LIVE DATA' : 'LOCAL DRAFT REGISTER'}
        </span>
      </div>

      {/* Header + Bulk CSV Export */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Challan draft records
          </h2>
          <p className="text-xs text-slate-500">
            Manage draft notices generated exclusively from human-verified events. Not connected to
            Vahan, Parivahan, or real enforcement systems.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={demoChallans.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export CSV Register</span>
        </button>
      </div>

      {/* Saved Demo Challans Table */}
      <div className="no-print panel-surface overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                <th className="px-4 py-3 font-semibold">Demo Challan ID</th>
                <th className="px-4 py-3 font-semibold">Fictional Reg ID</th>
                <th className="px-4 py-3 font-semibold">Violation Category</th>
                <th className="px-4 py-3 font-semibold">Date & Time</th>
                <th className="px-4 py-3 font-semibold">Demo Fine</th>
                <th className="px-4 py-3 font-semibold">Evidence Ref</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Officer Label</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {demoChallans.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-4">
                    <LiveEmptyState
                      compact
                      variant="waiting"
                      title="Waiting for Live Data — No Challan Records"
                      description="No challan drafts exist yet. Real records are never fabricated; only manually verified violation events can generate a draft below."
                    />
                  </td>
                </tr>
              ) : (
                demoChallans.map((c) => {
                  const isSelected = activeChallan?.challanId === c.challanId;
                  return (
                    <tr
                      key={c.challanId}
                      onClick={() => setSelectedChallanId(c.challanId)}
                      className={`cursor-pointer transition-colors hover:bg-[#F7F9FC] ${
                        isSelected ? 'bg-teal-50/75' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {c.challanId}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {c.demoRegId}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800 whitespace-nowrap">
                        {c.violationCategory}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {c.date} · {c.time}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        ₹{c.demoFineInr.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {c.evidenceRef}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${challanStatusClasses(c.status)}`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{c.issuedByOfficer}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Create Draft from Verified Events Only */}
        <div className="no-print panel-surface space-y-4 rounded-xl p-5 xl:col-span-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Create demo challan draft
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Strict human-review gate: only manually verified events appear below. Unreviewed or
              dismissed detections are blocked both in the UI and server-side (HTTP 409).
            </p>
          </div>

          {unreviewedCount > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                {unreviewedCount} event{unreviewedCount === 1 ? ' is' : 's are'} excluded until an
                authorized officer marks {unreviewedCount === 1 ? 'it' : 'them'}{' '}
                <span className="font-semibold">Verified Demo</span>.
              </span>
            </div>
          )}

          <form onSubmit={(e) => void handleCreateDraft(e)} className="space-y-3.5 text-xs">
            <label className="block space-y-1.5">
              <span className="font-medium text-slate-700">Verified event (DEMO)</span>
              <select
                value={draftViolationId}
                onChange={(e) => setDraftViolationId(e.target.value)}
                disabled={verifiedViolations.length === 0}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 disabled:bg-slate-50"
              >
                {verifiedViolations.length === 0 ? (
                  <option value="">No Verified Demo events available</option>
                ) : (
                  verifiedViolations.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.referenceCode} · {v.type} ({v.demoVehicleId})
                    </option>
                  ))
                )}
              </select>
            </label>

            {selectedDraftViolation && (
              <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-2.5 text-[11px] text-slate-600">
                Evidence: <span className="font-mono font-semibold text-slate-800">{selectedDraftViolation.evidenceRef}</span>
                {' · '}Demo Fine: <span className="font-mono font-semibold text-slate-800">₹{selectedDraftViolation.suggestedFineInr}</span>
              </div>
            )}

            <label className="block space-y-1.5">
              <span className="font-medium text-slate-700">Authorized officer display label</span>
              <input
                type="text"
                value={officerLabel}
                onChange={(e) => setOfficerLabel(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="font-medium text-slate-700">Demo verification remarks</span>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
              />
            </label>

            <button
              type="submit"
              disabled={creating || !draftViolationId}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{creating ? 'Creating Demo Draft...' : 'Save Demo Challan Draft'}</span>
            </button>
          </form>
        </div>

        {/* Right: Printable Demo Challan Preview Sheet */}
        <div className="xl:col-span-8">
          {activeChallan ? (
            <div className="panel-surface overflow-hidden rounded-xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs font-semibold text-amber-900">
                <span>DEMO CHALLAN — Fictional demonstration record · Not real enforcement</span>
                <span className="font-mono">{activeChallan.challanId}</span>
              </div>

              <div className="relative p-6 md:p-8">
                {/* Subtle diagonal watermark */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.04]"
                >
                  <span className="-rotate-12 font-display text-7xl font-black tracking-widest text-slate-900 select-none">
                    DEMO ONLY
                  </span>
                </div>

                <div className="relative space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
                    <div>
                      <div className="font-display text-2xl font-extrabold text-slate-900">
                        TRAFFIQ <span className="text-teal-600">AI</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Demonstration Traffic Violation Notice · IGNITE 2026 Problem Statement 10
                      </p>
                    </div>
                    <div className="text-right text-xs">
                      <div className="text-slate-500">Record Status</div>
                      <span
                        className={`mt-1 inline-block rounded-md border px-2.5 py-0.5 font-mono text-[11px] font-bold ${challanStatusClasses(activeChallan.status)}`}
                      >
                        {activeChallan.status}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-5 text-xs sm:grid-cols-2">
                    <div>
                      <div className="text-slate-500">Fictional Vehicle Reg ID</div>
                      <div className="mt-1 font-mono text-base font-bold text-slate-900">
                        {activeChallan.demoRegId}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {activeReg ? `${activeReg.bodyCategory} · ${activeReg.color}` : activeChallan.vehicleClass}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Demonstration Fine Amount</div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                        ₹{activeChallan.demoFineInr.toLocaleString('en-IN')} (Demo only)
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Illustrative schedule — no real payment requested
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Violation Category</div>
                      <div className="mt-1 font-semibold text-slate-900">
                        {activeChallan.violationCategory}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Date & Time (Demo)</div>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                        {activeChallan.date} · {activeChallan.time} IST
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Camera & Intersection</div>
                      <div className="mt-1 font-medium text-slate-900">
                        {activeChallan.location}, {activeChallan.city}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        Camera ID: {activeChallan.cameraId}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Evidence Reference</div>
                      <div className="mt-1 font-mono font-semibold text-teal-800">
                        {activeChallan.evidenceRef}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        Source Event: {activeChallan.referenceCode}
                      </div>
                    </div>
                  </div>

                  {/* Officer Verification & Privacy Block */}
                  <div className="rounded-lg border border-slate-200 bg-[#EEF3F8] p-4 text-xs text-slate-700 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                        <ShieldCheck className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                        Officer Verification Block (DEMO)
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        ZERO PERSONAL DATA STORED
                      </span>
                    </div>
                    <p className="leading-relaxed">{activeChallan.remarks}</p>
                    <div className="text-[11px] text-slate-500">
                      Authorized Reviewer: <span className="font-semibold text-slate-700">{activeChallan.issuedByOfficer}</span>
                      {' · '}Recorded: {activeChallan.issuedAt}
                    </div>
                  </div>

                  {/* Status Controls + Export Actions */}
                  <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-slate-500">Demo status:</span>
                      {(['DEMO_DRAFT', 'DEMO_ISSUED', 'DEMO_CANCELLED'] as const).map((st) => {
                        const blocked =
                          activeChallan.status === 'DEMO_CANCELLED' && st === 'DEMO_ISSUED';
                        return (
                          <button
                            key={st}
                            type="button"
                            disabled={blocked}
                            title={
                              blocked
                                ? 'Cancelled demo challans cannot be re-issued.'
                                : undefined
                            }
                            onClick={() => void onUpdateChallanStatus(activeChallan.challanId, st)}
                            className={`rounded-lg border px-2.5 py-1.5 font-mono text-[10px] font-bold transition-colors ${
                              activeChallan.status === st
                                ? 'border-teal-600 bg-teal-600 text-white cursor-pointer'
                                : blocked
                                  ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Export JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Print Preview</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <LiveEmptyState
              variant="waiting"
              title="No Challan Draft Selected"
              description="Once an event is manually verified in Traffic Violations, you can prepare and preview a local draft notice here. No real enforcement or government database write occurs."
            />
          )}
        </div>
      </div>
    </div>
  );
}
