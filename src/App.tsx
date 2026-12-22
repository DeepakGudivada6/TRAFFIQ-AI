import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CinematicIntro } from './components/intro/CinematicIntro';
import { ControlShell } from './components/layout/ControlShell';
import { ToastNotice } from './components/ui/ToastNotice';
import { OverviewPage } from './pages/OverviewPage';
import { MonitoringPage } from './pages/MonitoringPage';
import { Simulation3DPage } from './pages/Simulation3DPage';
import { ComparisonPage } from './pages/ComparisonPage';
import { DetectionPage } from './pages/DetectionPage';
import { ViolationsPage } from './pages/ViolationsPage';
import { ChallanDemoPage } from './pages/ChallanDemoPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { SmartRoutesPage } from './pages/SmartRoutesPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AdministrationPage } from './pages/AdministrationPage';
import { SettingsPage } from './pages/SettingsPage';
import {
  createCamera,
  createDemoChallan,
  createEmergencyEvent,
  createViolationEvent,
  fetchDemoChallans,
  fetchEmergencies,
  fetchOperators,
  fetchOverview,
  fetchRoutes,
  fetchViolations,
  resetDemoData,
  updateCamera,
  updateDemoChallanStatus,
  updateEmergencyStatus,
  updateViolationStatus,
} from './services/api';
import {
  INITIAL_OPERATORS,
  INITIAL_ROUTES,
} from './data/demoData';
import type {
  AdminOperator,
  AppSettings,
  CameraFeed,
  DemoChallanRecord,
  EmergencyCategory,
  EmergencyCorridor,
  NavPageId,
  OverviewPayload,
  SignalPhase,
  SmartRoute,
  ViolationCategory,
  ViolationRecord,
  ViolationReviewStatus,
} from './types/traffic';
import type { CvToSimPayload } from './types/cv';
import { formatClockTime } from './utils/formatters';

const SETTINGS_KEY = 'traffiq_ai_settings_v1';

const DEFAULT_SETTINGS: AppSettings = {
  showDemoOverlayOnOverview: false,
  simulationSpeedMultiplier: 1,
  reducedMotionOverride: false,
  autoCycleSignals: true,
  defaultCityFilter: 'All',
  refreshIntervalSec: 1,
  showDataSourceNotice: true,
};

function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function nextSignalPhase(current: SignalPhase): SignalPhase {
  if (current === 'GREEN') return 'AMBER';
  if (current === 'AMBER') return 'RED';
  return 'GREEN';
}

function durationForPhase(phase: SignalPhase): number {
  if (phase === 'AMBER') return 4;
  if (phase === 'RED') return 22;
  return 32;
}

export default function App() {
  const [showIntro, setShowIntro] = useState(true);
  const [activePage, setActivePage] = useState<NavPageId>('overview');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [cameras, setCameras] = useState<CameraFeed[]>([]);
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [demoChallans, setDemoChallans] = useState<DemoChallanRecord[]>([]);
  const [emergencies, setEmergencies] = useState<EmergencyCorridor[]>([]);
  const [routes, setRoutes] = useState<SmartRoute[]>(INITIAL_ROUTES);
  const [operators, setOperators] = useState<AdminOperator[]>(INITIAL_OPERATORS);

  const [selectedCameraId, setSelectedCameraId] = useState('cam-vja-01');
  const [challanViolationId, setChallanViolationId] = useState<string | undefined>(undefined);
  const [cvImport, setCvImport] = useState<CvToSimPayload | null>(null);
  const [simClock, setSimClock] = useState(() => formatClockTime(new Date()));
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'success' } | null>(null);

  const notify = useCallback((message: string, tone: 'info' | 'success' = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, vios, chls, emgs, rts, ops] = await Promise.all([
        fetchOverview(),
        fetchViolations(),
        fetchDemoChallans(),
        fetchEmergencies(),
        fetchRoutes(),
        fetchOperators(),
      ]);
      setOverview(ov);
      setCameras(ov.cameras);
      setViolations(vios);
      setDemoChallans(chls);
      setEmergencies(emgs);
      setRoutes(rts);
      setOperators(ops);
      if (ov.featuredCameraId) setSelectedCameraId(ov.featuredCameraId);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Persist user preferences in localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  // Live simulated clock & optional signal countdown progression
  useEffect(() => {
    const interval = window.setInterval(() => {
      setSimClock(formatClockTime(new Date()));
      if (!settings.autoCycleSignals) return;
      setCameras((prev) =>
        prev.map((cam) => {
          if (cam.status !== 'Active') return cam;
          if (cam.signalRemainingSec > 1) {
            return { ...cam, signalRemainingSec: cam.signalRemainingSec - 1 };
          }
          const next = nextSignalPhase(cam.signalPhase);
          return {
            ...cam,
            signalPhase: next,
            signalRemainingSec: durationForPhase(next),
          };
        }),
      );
    }, 1000);
    return () => clearInterval(interval);
  }, [settings.autoCycleSignals]);

  const handleCycleSignal = async (cam: CameraFeed) => {
    const next = nextSignalPhase(cam.signalPhase);
    setCameras((prev) =>
      prev.map((c) =>
        c.id === cam.id
          ? { ...c, signalPhase: next, signalRemainingSec: durationForPhase(next) }
          : c,
      ),
    );
    try {
      await updateCamera(cam.id, { signalPhase: next });
    } catch {
      // keep optimistic simulated state
    }
    notify(`${cam.code} signal stepped to ${next} (simulated).`);
  };

  const handleUpdateCamera = async (
    id: string,
    patch: Partial<Pick<CameraFeed, 'status' | 'signalMode'>>,
  ) => {
    setCameras((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    try {
      const updated = await updateCamera(id, patch);
      setCameras((prev) => prev.map((c) => (c.id === id ? updated : c)));
      setOverview((prev) => {
        if (!prev) return prev;
        const activeCount = cameras.filter((c) =>
          c.id === id ? (patch.status ?? c.status) === 'Active' : c.status === 'Active',
        ).length;
        return { ...prev, summary: { ...prev.summary, activeCameras: activeCount } };
      });
    } catch {
      // fallback silently keeps optimistic state in demo mode
    }
    notify('Camera configuration updated (simulated).', 'success');
  };

  const handleAddCamera = async (payload: {
    name: string;
    city: string;
    intersection: string;
    corridor: string;
  }) => {
    try {
      const created = await createCamera(payload);
      setCameras((prev) => [...prev, created]);
      notify(`Added simulated camera node "${created.name}".`, 'success');
    } catch {
      notify('Could not reach backend API to add camera node.');
    }
  };

  const handleUpdateViolation = async (
    id: string,
    reviewStatus: ViolationReviewStatus,
    meta?: { reviewedBy?: string; reviewerRemarks?: string },
  ) => {
    try {
      const updated = await updateViolationStatus(id, reviewStatus, meta);
      setViolations((prev) => prev.map((v) => (v.id === id ? updated : v)));
      notify(`Demo violation marked "${reviewStatus}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update review status.');
    }
  };

  const handleCreateViolation = async (payload: {
    type: ViolationCategory;
    demoVehicleId: string;
    cameraId: string;
    signalStateAtEvent?: SignalPhase;
    confidenceScore?: number;
    riderCount?: number;
    notes?: string;
  }) => {
    try {
      const created = await createViolationEvent(payload);
      setViolations((prev) => [created, ...prev]);
      notify(`Recorded ${created.referenceCode} as Pending Review (DEMO DATA).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not record demo violation event.');
    }
  };

  const handleCreateChallan = async (payload: {
    violationId: string;
    issuedByOfficer?: string;
    remarks?: string;
  }): Promise<DemoChallanRecord | null> => {
    try {
      const res = await createDemoChallan(payload);
      if (res.existing) {
        notify(`Opened existing demo challan ${res.challan.challanId}.`, 'info');
      } else {
        setDemoChallans((prev) => [res.challan, ...prev]);
        if (res.violation) {
          setViolations((prev) =>
            prev.map((v) => (v.id === res.violation!.id ? res.violation! : v)),
          );
        }
        notify(`Created demo challan draft ${res.challan.challanId} (DEMO ONLY).`, 'success');
      }
      return res.challan;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create demo challan draft.');
      return null;
    }
  };

  const handleUpdateChallanStatus = async (
    challanId: string,
    status: DemoChallanRecord['status'],
  ) => {
    try {
      const updated = await updateDemoChallanStatus(challanId, status);
      setDemoChallans((prev) =>
        prev.map((c) => (c.challanId === challanId ? updated : c)),
      );
      notify(`Demo challan ${challanId} updated to ${status}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update demo challan status.');
    }
  };

  const handleCreateEmergency = async (payload: {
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
  }): Promise<EmergencyCorridor | null> => {
    try {
      const created = await createEmergencyEvent(payload);
      setEmergencies((prev) => [created, ...prev]);
      notify(`Activated simulated ${created.category ?? created.unitType} corridor ${created.unitCode}.`, 'success');
      return created;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not log emergency event.');
      return null;
    }
  };

  const handleUpdateEmergency = async (id: string, status: EmergencyCorridor['status']) => {
    setEmergencies((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              status,
              activatedAt: status === 'Active Simulation' ? 'Just now (simulated)' : e.activatedAt,
            }
          : e,
      ),
    );
    try {
      await updateEmergencyStatus(id, status);
    } catch {
      // keep local optimistic update
    }
    notify(`Emergency corridor simulation status: ${status}.`, 'success');
  };

  const handleResetAll = async () => {
    await resetDemoData();
    await loadAll();
    notify('All simulated demo data restored to initial state.', 'success');
  };

  const renderPage = () => {
    if (loading || !overview) {
      return (
        <div className="space-y-5" aria-busy="true" aria-label="Loading control center">
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="aspect-[16/9] animate-pulse rounded-xl bg-slate-200/80 xl:col-span-8" />
            <div className="h-80 animate-pulse rounded-xl bg-slate-200/80 xl:col-span-4" />
          </div>
          <div className="h-24 animate-pulse rounded-xl bg-slate-200/80" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="h-64 animate-pulse rounded-xl bg-slate-200/80" />
            <div className="h-64 animate-pulse rounded-xl bg-slate-200/80" />
          </div>
        </div>
      );
    }

    switch (activePage) {
      case 'overview':
        return (
          <OverviewPage
            data={overview}
            cameras={cameras}
            selectedCameraId={selectedCameraId}
            onSelectCamera={setSelectedCameraId}
            defaultShowDemoOverlay={settings.showDemoOverlayOnOverview}
            onNavigate={setActivePage}
            onCycleSignal={handleCycleSignal}
          />
        );
      case 'monitoring':
        return (
          <MonitoringPage
            cameras={cameras}
            selectedCameraId={selectedCameraId}
            onSelectCamera={setSelectedCameraId}
            onToggleCameraStatus={(cam) =>
              void handleUpdateCamera(cam.id, {
                status: cam.status === 'Active' ? 'Standby' : 'Active',
              })
            }
            onNotify={notify}
          />
        );
      case 'simulation':
        return (
          <Simulation3DPage
            defaultSpeedMultiplier={settings.simulationSpeedMultiplier}
            onNotify={notify}
            onOpenComparison={() => setActivePage('comparison')}
            cvImport={cvImport}
            onClearCvImport={() => {
              setCvImport(null);
              notify('Cleared imported CV arrival rate; using manual simulation settings.', 'info');
            }}
          />
        );
      case 'comparison':
        return (
          <ComparisonPage
            onNotify={notify}
            onOpen3DSimulation={() => setActivePage('simulation')}
          />
        );
      case 'detection':
        return (
          <DetectionPage
            cameras={cameras}
            onNotify={notify}
            onSendToSimulation={(payload) => {
              setCvImport(payload);
              setActivePage('simulation');
              notify(
                `Imported ${payload.vehicleArrivalRatePerMin} veh/min & ${Math.round(
                  payload.densityMultiplier * 100,
                )}% density from ${payload.sourceLabel} into 3D Simulation.`,
                'success',
              );
            }}
          />
        );
      case 'violations':
        return (
          <ViolationsPage
            violations={violations}
            cameras={cameras}
            demoChallans={demoChallans}
            onUpdateStatus={(id, s, meta) => void handleUpdateViolation(id, s, meta)}
            onCreateViolation={handleCreateViolation}
            onOpenChallan={(id) => {
              setChallanViolationId(id);
              setActivePage('challan');
            }}
          />
        );
      case 'challan':
        return (
          <ChallanDemoPage
            violations={violations}
            demoChallans={demoChallans}
            initialViolationId={challanViolationId}
            onCreateChallan={handleCreateChallan}
            onUpdateChallanStatus={handleUpdateChallanStatus}
            onNotify={notify}
          />
        );
      case 'emergency':
        return (
          <EmergencyPage
            emergencies={emergencies}
            onUpdateStatus={(id, s) => void handleUpdateEmergency(id, s)}
            onCreateEmergency={handleCreateEmergency}
            onNavigate={setActivePage}
          />
        );
      case 'routes':
        return <SmartRoutesPage routes={routes} />;
      case 'analytics':
        return <AnalyticsPage onNotify={notify} />;
      case 'reports':
        return (
          <ReportsPage
            cameras={cameras}
            violations={violations}
            onNotify={notify}
          />
        );
      case 'administration':
        return (
          <AdministrationPage
            cameras={cameras}
            operators={operators}
            onAddCamera={handleAddCamera}
            onUpdateCamera={(id, patch) => void handleUpdateCamera(id, patch)}
          />
        );
      case 'settings':
        return (
          <SettingsPage
            settings={settings}
            onChange={setSettings}
            onReplayIntro={() => setShowIntro(true)}
            onResetAllData={handleResetAll}
          />
        );
    }
  };

  return (
    <>
      {showIntro && (
        <CinematicIntro
          onEnter={() => setShowIntro(false)}
          reducedMotionOverride={settings.reducedMotionOverride}
        />
      )}

      <ControlShell
        activePage={activePage}
        onNavigate={setActivePage}
        onReplayIntro={() => setShowIntro(true)}
        showNoticeBanner={settings.showDataSourceNotice}
        simClockLabel={simClock}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={activePage}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {renderPage()}
          </motion.div>
        </AnimatePresence>
      </ControlShell>

      <ToastNotice
        message={toast?.message ?? null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </>
  );
}
