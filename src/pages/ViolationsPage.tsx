import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Cpu,
  Database,
  FilePlus2,
  HelpCircle,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { LiveEmptyState } from '../components/ui/LiveEmptyState';
import {
  DEMO_FINE_SCHEDULE_INR,
  DEMO_PRIVACY_DISCLAIMER,
  lookupDemoVehicle,
} from '../data/demoVehicleRegistry';
import { MEDIA_ASSETS } from '../data/mediaAssets';
import type {
  CameraFeed,
  DemoChallanRecord,
  SignalPhase,
  ViolationCategory,
  ViolationRecord,
  ViolationReviewStatus,
} from '../types/traffic';

interface ViolationsPageProps {
  violations: ViolationRecord[];
  cameras: CameraFeed[];
  demoChallans: DemoChallanRecord[];
  onUpdateStatus: (
    id: string,
    status: ViolationReviewStatus,
    meta?: { reviewedBy?: string; reviewerRemarks?: string },
  ) => Promise<void> | void;
  onCreateViolation: (payload: {
    type: ViolationCategory;
    demoVehicleId: string;
    cameraId: string;
    signalStateAtEvent?: SignalPhase;
    confidenceScore?: number;
    riderCount?: number;
    notes?: string;
  }) => Promise<void>;
  onOpenChallan: (violationId: string) => void;
}

type WorkbenchTab = 'queue' | 'registry' | 'capabilities';

const ALL_CATEGORIES: ViolationCategory[] = [
  'Red Signal Jump',
  'Stop Line Breach',
  'Missing Helmet',
  'Possible Triple-Riding',
  'Wrong-Way Movement',
  'Wrong Lane',
  'Overspeed Alert',
];

const ALL_STATUSES: ViolationReviewStatus[] = [
  'Pending Review',
  'Needs Evidence',
  'Verified Demo',
  'Dismissed',
];

function statusBadgeClasses(status: ViolationReviewStatus): string {
  switch (status) {
    case 'Verified Demo':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'Pending Review':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Needs Evidence':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'Dismissed':
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function severityTextClasses(severity: ViolationRecord['severity']): string {
  switch (severity) {
    case 'High':
      return 'text-red-700';
    case 'Medium':
      return 'text-amber-700';
    case 'Low':
      return 'text-teal-700';
  }
}

const CAPABILITY_MATRIX = [
  {
    name: 'Red-Light Violation Detection',
    engine: 'Vehicle tracking + signal state + stop-line crossing',
    status: 'Rule Engine Ready',
    note: 'Triggers only when a tracked vehicle crosses the configured stop-line while the signal phase is RED. Flagged for manual review.',
    tone: 'teal' as const,
  },
  {
    name: 'Stop-Line Encroachment',
    engine: 'Bounding-box bottom edge vs stop-line Y threshold',
    status: 'Rule Engine Ready',
    note: 'Detects vehicles halted or moving across the stop line boundary. Includes evidence frame reference and confidence score.',
    tone: 'teal' as const,
  },
  {
    name: 'Wrong-Way Movement Detection',
    engine: 'Track centroid displacement vs expected lane direction',
    status: 'Rule Engine Ready',
    note: 'Compares vertical track trajectory against expected approach direction across multiple frames before logging an event.',
    tone: 'teal' as const,
  },
  {
    name: 'Passenger Count & Possible Triple-Riding',
    engine: 'COCO person detections inside expanded Motorcycle box',
    status: 'Assisted Heuristic',
    note: 'Counts overlapping person boxes near a tracked motorcycle and flags >= 3 riders as "Possible Triple-Riding" — never auto-penalized.',
    tone: 'amber' as const,
  },
  {
    name: 'Motorcycle Helmet Detection',
    engine: 'Optional custom local weights (cv_service/models/helmet.pt)',
    status: 'Model Not Installed',
    note: 'Standard COCO YOLO weights do not classify helmets. System explicitly reports "Model Not Installed" until a local helmet.pt model is provided.',
    tone: 'slate' as const,
  },
];

export function ViolationsPage({
  violations,
  cameras,
  demoChallans,
  onUpdateStatus,
  onCreateViolation,
  onOpenChallan,
}: ViolationsPageProps) {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('queue');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ViolationCategory>('All');
  const [severityFilter, setSeverityFilter] = useState<'All' | ViolationRecord['severity']>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | ViolationReviewStatus>('All');
  const [selectedId, setSelectedId] = useState<string>(violations[0]?.id ?? '');

  // Officer review form fields
  const [officerLabel, setOfficerLabel] = useState('Demo Traffic Officer #01 (Authorized Reviewer)');
  const [reviewerRemarks, setReviewerRemarks] = useState('');

  // Registry search
  const [registryQuery, setRegistryQuery] = useState('');

  // Record event modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newType, setNewType] = useState<ViolationCategory>('Possible Triple-Riding');
  const [newVehicleId, setNewVehicleId] = useState('');
  const [newCameraId, setNewCameraId] = useState(cameras[0]?.id ?? '');
  useEffect(() => {
    if (!newCameraId && cameras.length > 0) {
      setNewCameraId(cameras[0].id);
    }
  }, [cameras, newCameraId]);
  const [newSignalState, setNewSignalState] = useState<SignalPhase>('RED');
  const [newConfidence, setNewConfidence] = useState(0.76);
  const [newRiderCount, setNewRiderCount] = useState(3);
  const [newNotes, setNewNotes] = useState('');

  const kpis = useMemo(() => {
    const pending = violations.filter((v) => v.reviewStatus === 'Pending Review').length;
    const needsEvidence = violations.filter((v) => v.reviewStatus === 'Needs Evidence').length;
    const verified = violations.filter((v) => v.reviewStatus === 'Verified Demo').length;
    const dismissed = violations.filter((v) => v.reviewStatus === 'Dismissed').length;
    return {
      total: violations.length,
      pending,
      needsEvidence,
      verified,
      dismissed,
      challans: demoChallans.length,
    };
  }, [violations, demoChallans]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return violations.filter((v) => {
      if (categoryFilter !== 'All' && v.type !== categoryFilter) return false;
      if (severityFilter !== 'All' && v.severity !== severityFilter) return false;
      if (statusFilter !== 'All' && v.reviewStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        v.referenceCode.toLowerCase().includes(q) ||
        v.demoVehicleId.toLowerCase().includes(q) ||
        v.location.toLowerCase().includes(q) ||
        v.city.toLowerCase().includes(q) ||
        v.type.toLowerCase().includes(q) ||
        v.evidenceRef.toLowerCase().includes(q)
      );
    });
  }, [violations, query, categoryFilter, severityFilter, statusFilter]);

  const active = filtered.find((v) => v.id === selectedId) ?? filtered[0] ?? null;
  const activeCamera = active ? cameras.find((c) => c.id === active.cameraId) ?? cameras[0] : undefined;
  const activeRegistryEntry = active ? lookupDemoVehicle(active.demoVehicleId) : undefined;
  const activeChallan = active ? demoChallans.find((c) => c.violationId === active.id) : undefined;

  const filteredRegistry = useMemo(() => {
    const q = registryQuery.trim().toLowerCase();
    const uniqueVehicles = Array.from(
      new Map(violations.map((v) => [v.demoVehicleId, v])).values(),
    );
    if (!q) return uniqueVehicles;
    return uniqueVehicles.filter(
      (r) =>
        r.demoVehicleId.toLowerCase().includes(q) ||
        r.vehicleClass.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q),
    );
  }, [registryQuery, violations]);

  const handleReviewAction = async (status: ViolationReviewStatus) => {
    if (!active) return;
    await onUpdateStatus(active.id, status, {
      reviewedBy: officerLabel.trim() || 'Demo Traffic Officer (Authorized Reviewer)',
      reviewerRemarks: reviewerRemarks.trim() || active.reviewerRemarks,
    });
    setReviewerRemarks('');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onCreateViolation({
        type: newType,
        demoVehicleId: newVehicleId,
        cameraId: newCameraId,
        signalStateAtEvent: newSignalState,
        confidenceScore: newConfidence,
        riderCount:
          newType === 'Possible Triple-Riding' || newType === 'Missing Helmet'
            ? newRiderCount
            : undefined,
        notes: newNotes.trim() || undefined,
      });
      setShowCreateModal(false);
      setNewNotes('');
      setActiveTab('queue');
    } finally {
      setSubmitting(false);
    }
  };

  const snapshotSrc = active?.evidenceImageUrl
    ? active.evidenceImageUrl
    : activeCamera
      ? MEDIA_ASSETS[activeCamera.imageKey]
      : MEDIA_ASSETS.benz_circle;

  return (
    <div className="space-y-5">
      {/* Honest Ethics / Privacy / Non-Government Connectivity Banner */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              AI-Assisted Human Review Workflow — No Government Database Connectivity
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900/90">
              {DEMO_PRIVACY_DISCLAIMER} No live Vahan, Parivahan, or automated penalty systems are
              connected. Every logged event requires manual officer review before drafting a record.
            </p>
          </div>
        </div>
        <span className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-mono text-[10px] font-bold tracking-wide text-amber-900">
          {violations.length === 0 ? 'WAITING FOR LIVE DATA' : 'LOCAL REVIEW ONLY'}
        </span>
      </div>

      {/* Header + Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Violation monitoring & review workbench
          </h2>
          <p className="text-xs text-slate-500">
            Review red-light jumps, stop-line breaches, wrong-way movements, rider counts, and
            helmet-model availability when connected to live detection streams.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Log Manual Event</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Total Events', value: kpis.total, tone: 'text-slate-900' },
          { label: 'Pending Review', value: kpis.pending, tone: 'text-amber-700' },
          { label: 'Needs Evidence', value: kpis.needsEvidence, tone: 'text-blue-700' },
          { label: 'Verified Demo', value: kpis.verified, tone: 'text-teal-700' },
          { label: 'Dismissed', value: kpis.dismissed, tone: 'text-slate-500' },
          { label: 'Demo Challans', value: kpis.challans, tone: 'text-slate-900' },
        ].map((item) => (
          <div key={item.label} className="panel-surface rounded-xl px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500">{item.label}</div>
            <div className={`mt-1 font-display text-2xl font-bold tabular-nums ${item.tone}`}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'queue' as const, label: 'Review Queue', icon: UserCheck },
          { id: 'registry' as const, label: 'Observed Vehicle Log', icon: Database },
          { id: 'capabilities' as const, label: 'Model Capability Matrix', icon: Cpu },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-teal-600 text-white'
                  : 'bg-[#EEF3F8] text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'queue' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:flex-none">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ref, DEMO ID, camera, location..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <select
              aria-label="Filter by violation category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | ViolationCategory)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="All">All Categories</option>
              {ALL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as 'All' | ViolationRecord['severity'])
              }
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="All">All Severities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              aria-label="Filter by review status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | ViolationReviewStatus)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="All">All Statuses</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Queue Table */}
            <div className="panel-surface overflow-hidden rounded-xl xl:col-span-7">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                      <th className="px-3.5 py-3 font-semibold">Reference</th>
                      <th className="px-3.5 py-3 font-semibold">Demo Reg ID</th>
                      <th className="px-3.5 py-3 font-semibold">Category</th>
                      <th className="px-3.5 py-3 font-semibold">Camera & Site</th>
                      <th className="px-3.5 py-3 font-semibold">Conf.</th>
                      <th className="px-3.5 py-3 font-semibold">Status</th>
                      <th className="px-3.5 py-3 text-right font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-4">
                          <LiveEmptyState
                            compact
                            variant="waiting"
                            title={
                              violations.length === 0
                                ? 'Waiting for Live Data'
                                : 'No Matching Violation Events'
                            }
                            description={
                              violations.length === 0
                                ? 'No real-time violation detections are available. Connect the optional Python CV backend and authorized camera feeds to populate this queue.'
                                : 'Adjust your search or status filters to view matching events.'
                            }
                          />
                        </td>
                      </tr>
                    ) : (
                      filtered.map((v) => {
                        const isSelected = active?.id === v.id;
                        return (
                          <tr
                            key={v.id}
                            onClick={() => setSelectedId(v.id)}
                            className={`cursor-pointer transition-colors hover:bg-[#F7F9FC] ${
                              isSelected ? 'bg-teal-50/75' : ''
                            }`}
                          >
                            <td className="px-3.5 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              <div>{v.referenceCode}</div>
                              <div className="text-[10px] font-normal text-slate-400">
                                {v.dataSource === 'LOCAL_CV_REVIEW' ? 'LOCAL CV' : 'DEMO DATA'}
                              </div>
                            </td>
                            <td className="px-3.5 py-3 font-mono text-slate-700 whitespace-nowrap">
                              {v.demoVehicleId}
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <div className="font-semibold text-slate-800">{v.type}</div>
                              <div className={`text-[10px] font-semibold ${severityTextClasses(v.severity)}`}>
                                {v.severity} priority
                              </div>
                            </td>
                            <td className="px-3.5 py-3 text-slate-600">
                              <div className="font-mono text-[10px] text-slate-500">
                                {v.cameraCode ?? v.cameraId}
                              </div>
                              <div>{v.city} · {v.location}</div>
                            </td>
                            <td className="px-3.5 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {typeof v.confidenceScore === 'number'
                                ? `${Math.round(v.confidenceScore * 100)}%`
                                : '—'}
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(v.reviewStatus)}`}
                              >
                                {v.reviewStatus}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              <div>{v.timestamp}</div>
                              <div className="text-[10px] text-slate-400">{v.date}</div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Evidence & Officer Review Inspector */}
            <div className="panel-surface rounded-xl p-5 xl:col-span-5">
              {active ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                        <span>{active.dataSource === 'LOCAL_CV_REVIEW' ? 'LOCAL CV FRAME' : 'DEMO DATA EVENT'}</span>
                        <span className="font-mono text-teal-700">{active.referenceCode}</span>
                      </div>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900">
                        {active.type}
                      </h3>
                    </div>
                    <span
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${statusBadgeClasses(active.reviewStatus)}`}
                    >
                      {active.reviewStatus}
                    </span>
                  </div>

                  {/* Evidence Snapshot Preview */}
                  <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                    <img
                      src={snapshotSrc}
                      alt={`Evidence frame preview for ${active.referenceCode}`}
                      className="aspect-[16/9] w-full object-cover opacity-90"
                    />
                    <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-slate-950/75 px-3 py-1.5 text-[10px] font-semibold text-white">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Camera className="h-3 w-3 text-teal-400" aria-hidden="true" />
                        {active.cameraCode ?? active.cameraId} · {active.date} {active.timestamp}
                      </span>
                      <span className="font-mono text-amber-300">
                        {active.evidenceType === 'LOCAL_CV_FRAME'
                          ? 'LOCAL CV EVIDENCE'
                          : 'DEMO EVIDENCE SNAPSHOT'}
                      </span>
                    </div>
                    <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 bg-slate-950/80 px-3 py-1.5 font-mono text-[10px] text-slate-100">
                      <span>REF: {active.evidenceRef}</span>
                      <span>
                        {active.signalStateAtEvent ? `SIGNAL: ${active.signalStateAtEvent}` : 'NOT ENFORCEMENT'}
                        {typeof active.confidenceScore === 'number'
                          ? ` · CONF: ${Math.round(active.confidenceScore * 100)}%`
                          : ''}
                      </span>
                    </div>
                  </div>

                  {/* Event Metadata */}
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs">
                    <div>
                      <dt className="text-[10px] text-slate-500">Fictional Reg ID</dt>
                      <dd className="font-mono font-bold text-slate-900">{active.demoVehicleId}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-500">Vehicle Class</dt>
                      <dd className="font-medium text-slate-800">{active.vehicleClass}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-500">Demo Fine Schedule</dt>
                      <dd className="font-mono font-semibold tabular-nums text-slate-900">
                        ₹{active.suggestedFineInr.toLocaleString('en-IN')} (Demo)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-500">Helmet Check</dt>
                      <dd className="font-medium text-slate-800">
                        {active.helmetStatus ?? 'Not Applicable'}
                      </dd>
                    </div>
                    {typeof active.riderCount === 'number' && (
                      <div>
                        <dt className="text-[10px] text-slate-500">Detected Rider Count</dt>
                        <dd className="font-mono font-semibold text-amber-800">
                          {active.riderCount} person{active.riderCount === 1 ? '' : 's'} (Review)
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-[10px] text-slate-500">Signal State</dt>
                      <dd className="font-mono font-semibold text-slate-800">
                        {active.signalStateAtEvent ?? 'N/A'}
                      </dd>
                    </div>
                  </dl>

                  {/* Privacy-Safe Fictional Vehicle Lookup */}
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <Lock className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                        Fictional Local Vehicle Lookup
                      </span>
                      <span className="font-mono text-[10px] font-semibold text-slate-500">
                        NO PII STORED
                      </span>
                    </div>
                    {activeRegistryEntry ? (
                      <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] text-slate-600">
                        <div>Body: <span className="font-medium text-slate-800">{activeRegistryEntry.bodyCategory}</span></div>
                        <div>Color: <span className="font-medium text-slate-800">{activeRegistryEntry.color}</span></div>
                        <div>Fuel: <span className="font-medium text-slate-800">{activeRegistryEntry.fuelCategory}</span></div>
                        <div>Zone: <span className="font-medium text-slate-800">{activeRegistryEntry.zoneLabel}</span></div>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        No matching entry in local fictional registry.
                      </p>
                    )}
                  </div>

                  {/* Notes & Previous Review */}
                  <div className="rounded-lg border border-slate-200 bg-[#EEF3F8] p-3 text-xs text-slate-700">
                    <div className="font-semibold text-slate-800">Event Notes</div>
                    <p className="mt-1 leading-relaxed">{active.notes}</p>
                    {active.reviewedBy && (
                      <div className="mt-2 border-t border-slate-300/60 pt-2 text-[11px] text-slate-600">
                        Last reviewed by <span className="font-semibold">{active.reviewedBy}</span>
                        {active.reviewedAt ? ` · ${active.reviewedAt}` : ''}
                        {active.reviewerRemarks ? ` — "${active.reviewerRemarks}"` : ''}
                      </div>
                    )}
                  </div>

                  {/* Authorized Demonstration Officer Controls */}
                  <div className="space-y-2.5 border-t border-slate-200 pt-3">
                    <div className="text-[11px] font-semibold text-slate-700">
                      Manual officer review (required before demo challan)
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={officerLabel}
                        onChange={(e) => setOfficerLabel(e.target.value)}
                        aria-label="Authorized officer display label"
                        placeholder="Officer display label"
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800"
                      />
                      <input
                        type="text"
                        value={reviewerRemarks}
                        onChange={(e) => setReviewerRemarks(e.target.value)}
                        aria-label="Officer review remarks"
                        placeholder="Optional review remarks..."
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleReviewAction('Verified Demo')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-2 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Verify Demo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReviewAction('Needs Evidence')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                      >
                        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Needs Evidence</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReviewAction('Dismissed')}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Dismiss</span>
                      </button>
                    </div>

                    {/* Human-Review Gate for Demo Challan Creation */}
                    {active.reviewStatus === 'Verified Demo' ? (
                      <button
                        type="button"
                        onClick={() => onOpenChallan(active.id)}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {activeChallan
                            ? `Open Demo Challan (${activeChallan.challanId})`
                            : 'Create Demo Challan Draft'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                        <span>
                          Demo challan drafting is locked until an authorized officer marks this event{' '}
                          <span className="font-semibold text-slate-800">Verified Demo</span>.
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center text-xs text-slate-500">
                  Select a violation event to inspect its evidence reference and review controls.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'registry' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Observed Vehicle Identifiers
              </h3>
              <p className="text-xs text-slate-500">
                Local event-derived identifiers only. No personal owner names, phone numbers,
                emails, or government registry lookups (not connected to Vahan or Parivahan).
              </p>
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={registryQuery}
                onChange={(e) => setRegistryQuery(e.target.value)}
                placeholder="Search identifier, class, city..."
                className="w-64 rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div className="panel-surface overflow-hidden rounded-xl">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                    <th className="px-4 py-3 font-semibold">Vehicle ID</th>
                    <th className="px-4 py-3 font-semibold">Class</th>
                    <th className="px-4 py-3 font-semibold">Last Location</th>
                    <th className="px-4 py-3 font-semibold">City</th>
                    <th className="px-4 py-3 font-semibold">Review Status</th>
                    <th className="px-4 py-3 font-semibold">Privacy Guard</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRegistry.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-4">
                        <LiveEmptyState
                          compact
                          variant="waiting"
                          title="Waiting for Live Data"
                          description="No vehicle identifiers have been recorded yet. Connect a live detection backend to populate observed vehicles without storing personal data."
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredRegistry.map((r) => (
                      <tr key={r.demoVehicleId} className="hover:bg-[#F7F9FC]">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {r.demoVehicleId}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800 whitespace-nowrap">
                          {r.vehicleClass}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{r.location}</td>
                        <td className="px-4 py-3 text-slate-600">{r.city}</td>
                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{r.reviewStatus}</td>
                        <td className="px-4 py-3 text-[11px] font-medium text-teal-700">
                          No PII / No Vahan lookup
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'capabilities' && (
        <div className="space-y-4">
          <div className="panel-surface rounded-xl p-5">
            <h3 className="font-display text-base font-bold text-slate-900">
              Honest Computer-Vision Violation Capability Matrix
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Capabilities below reflect the actual local Python OpenCV + YOLO pipeline in{' '}
              <span className="font-mono text-slate-700">cv_service/violations.py</span>. When optional
              model weights are missing, TRAFFIQ AI explicitly reports them unavailable rather than
              fabricating detections.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {CAPABILITY_MATRIX.map((cap) => (
                <div
                  key={cap.name}
                  className="rounded-xl border border-slate-200 bg-[#F7F9FC] p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900">{cap.name}</div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                        cap.tone === 'teal'
                          ? 'border-teal-200 bg-teal-50 text-teal-800'
                          : cap.tone === 'amber'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-slate-300 bg-slate-100 text-slate-700'
                      }`}
                    >
                      {cap.status}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">{cap.engine}</div>
                  <p className="text-xs leading-relaxed text-slate-600">{cap.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Record Demo Event Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-demo-event-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
        >
          <div className="panel-surface w-full max-w-lg rounded-2xl p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="record-demo-event-title" className="font-display text-base font-bold text-slate-900">
                  Record demo violation event
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  New events always start in <span className="font-semibold">Pending Review</span>{' '}
                  and require manual officer verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateSubmit(e)} className="mt-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Violation category</span>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as ViolationCategory)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c} (₹{DEMO_FINE_SCHEDULE_INR[c]} demo)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Vehicle identifier</span>
                  <input
                    type="text"
                    required
                    value={newVehicleId}
                    onChange={(e) => setNewVehicleId(e.target.value)}
                    placeholder="e.g. REF-CAM-0102"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Camera source</span>
                  {cameras.length > 0 ? (
                    <select
                      value={newCameraId}
                      onChange={(e) => setNewCameraId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      {cameras.map((cam) => (
                        <option key={cam.id} value={cam.id}>
                          {cam.code} · {cam.city}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={newCameraId}
                      onChange={(e) => setNewCameraId(e.target.value)}
                      placeholder="No cameras connected (optional ID)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  )}
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Signal state at event</span>
                  <select
                    value={newSignalState}
                    onChange={(e) => setNewSignalState(e.target.value as SignalPhase)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <option value="RED">RED</option>
                    <option value="AMBER">AMBER</option>
                    <option value="GREEN">GREEN</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">
                    CV confidence ({Math.round(newConfidence * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.25}
                    max={0.98}
                    step={0.01}
                    value={newConfidence}
                    onChange={(e) => setNewConfidence(Number(e.target.value))}
                    className="w-full accent-teal-600"
                  />
                </label>

                {(newType === 'Possible Triple-Riding' || newType === 'Missing Helmet') && (
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700">Detected rider count</span>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={newRiderCount}
                      onChange={(e) => setNewRiderCount(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </label>
                )}
              </div>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Notes (optional)</span>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Describe what should be manually inspected..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Logging...' : 'Log as Pending Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
