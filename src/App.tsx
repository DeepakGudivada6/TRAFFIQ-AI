import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CinematicIntro } from './components/intro/CinematicIntro';
import { ControlShell } from './components/layout/ControlShell';
import { LiveEmptyState } from './components/ui/LiveEmptyState';
import { ToastNotice } from './components/ui/ToastNotice';
import { AuthModal } from './components/ui/AuthModal';
import { AuthProvider } from './context/AuthContext';
import {
  TrafficSimulationProvider,
  useTrafficSimulation,
} from './context/TrafficSimulationContext';
import { SoundProvider, useSound } from './context/SoundContext';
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
  renderQuality: 'standard',
  soundEnabled: true,
  soundVolume: 0.85,
  sirensEnabled: true,
  musicEnabled: true,
  musicVolume: 0.45,
  musicTheme: 'horizon',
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

const VALID_PAGES = new Set<NavPageId>([
  'overview',
  'monitoring',
  'simulation',
  'comparison',
  'detection',
  'violations',
  'challan',
  'emergency',
  'routes',
  'analytics',
  'reports',
  'administration',
  'settings',
]);

function readInitialHashPage(): NavPageId {
  try {
    const raw = window.location.hash.replace(/^#\/?/, '').trim() as NavPageId;
    return VALID_PAGES.has(raw) ? raw : 'overview';
  } catch {
    return 'overview';
  }
}

function AppShell({
  settings,
  onSettingsChange,
}: {
  settings: AppSettings;
  onSettingsChange: (next: AppSettings) => void;
}) {
  const sim = useTrafficSimulation();
  const sound = useSound();
  const [showIntro, setShowIntro] = useState(true);
  const [activePage, setActivePage] = useState<NavPageId>(() => readInitialHashPage());
  const [navHistory, setNavHistory] = useState<NavPageId[]>([]);

  const navigate = useCallback(
    (page: NavPageId) => {
      if (page === activePage) return;
      sound.play('nav');
      setNavHistory((prev) => [...prev.slice(-19), activePage]);
      setActivePage(page);
      try {
        window.history.pushState({ page }, '', `#${page}`);
      } catch {
        // ignore history API errors in sandboxed iframes
      }
    },
    [activePage, sound],
  );

  const handleBack = useCallback(() => {
    setNavHistory((prev) => {
      if (prev.length === 0) return prev;
      sound.play('nav');
      const target = prev[prev.length - 1];
      setActivePage(target);
      try {
        window.history.pushState({ page: target }, '', `#${target}`);
      } catch {
        // ignore history API errors
      }
      return prev.slice(0, -1);
    });
  }, [sound]);

  useEffect(() => {
    const onPopState = () => {
      const next = readInitialHashPage();
      setActivePage(next);
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onPopState);
    };
  }, []);

  // Automatically shut down ambient entrance/website music whenever inside 3D Simulation
  const setMusicSuppressed = sound.setMusicSuppressed;
  useEffect(() => {
    setMusicSuppressed(activePage === 'simulation');
  }, [activePage, setMusicSuppressed]);

  const [loading, setLoading] = useState(true);
  const [backendConnected, setBackendConnected] = useState(true);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [cameras, setCameras] = useState<CameraFeed[]>([]);
  const camerasRef = useRef<CameraFeed[]>([]);
  camerasRef.current = cameras;
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [demoChallans, setDemoChallans] = useState<DemoChallanRecord[]>([]);
  const [emergencies, setEmergencies] = useState<EmergencyCorridor[]>([]);
  const [routes, setRoutes] = useState<SmartRoute[]>([]);
  const [operators, setOperators] = useState<AdminOperator[]>([]);

  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [challanViolationId, setChallanViolationId] = useState<string | undefined>(undefined);
  const [cvImport, setCvImport] = useState<CvToSimPayload | null>(null);
  const [simClock, setSimClock] = useState(() => formatClockTime(new Date()));
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'success' } | null>(null);

  const notify = useCallback(
    (message: string, tone: 'info' | 'success' = 'info') => {
      setToast({ message, tone });
      if (tone === 'success') {
        sound.play('success');
      } else if (
        /\b(error|failed|unable|invalid|unavailable|could not|not connected|please choose)\b/i.test(
          message,
        )
      ) {
        sound.play('error');
      }
    },
    [sound],
  );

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
      setBackendConnected(true);
      setOverview(ov);
      setCameras(ov.cameras);
      setViolations(vios);
      setDemoChallans(chls);
      setEmergencies(emgs);
      setRoutes(rts);
      setOperators(ops);
      setSelectedCameraId(ov.featuredCameraId ?? '');
    } catch {
      setBackendConnected(false);
      setOverview(null);
      setCameras([]);
      setViolations([]);
      setDemoChallans([]);
      setEmergencies([]);
      setRoutes([]);
      setOperators([]);
      setSelectedCameraId('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Live clock; only cycle synthetic camera timers when explicitly running in DEMO mode
  useEffect(() => {
    const interval = window.setInterval(() => {
      setSimClock(formatClockTime(new Date()));
      if (!settings.autoCycleSignals || overview?.mode !== 'DEMO') return;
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
  }, [settings.autoCycleSignals, overview?.mode]);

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
    const syncOverviewFrom = (list: CameraFeed[]) => {
      const activeList = list.filter((c) => c.status === 'Active');
      const totalVehiclesPerHour = activeList.reduce((acc, c) => acc + c.vehicleCountHour, 0);
      const avgWaitTimeSec = activeList.length
        ? Math.round(activeList.reduce((acc, c) => acc + c.avgWaitSec, 0) / activeList.length)
        : 0;
      const avgDensityPercent = activeList.length
        ? Math.round(activeList.reduce((acc, c) => acc + c.densityPercent, 0) / activeList.length)
        : 0;
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              summary: {
                ...prev.summary,
                activeCameras: activeList.length,
                totalCameras: list.length,
                totalVehiclesPerHour,
                avgWaitTimeSec,
                avgDensityPercent,
              },
            }
          : prev,
      );
    };

    const optimisticNext = camerasRef.current.map((c) =>
      c.id === id ? { ...c, ...patch } : c,
    );
    camerasRef.current = optimisticNext;
    setCameras(optimisticNext);
    syncOverviewFrom(optimisticNext);
    try {
      const updated = await updateCamera(id, patch);
      const serverNext = camerasRef.current.map((c) => (c.id === id ? updated : c));
      camerasRef.current = serverNext;
      setCameras(serverNext);
      syncOverviewFrom(serverNext);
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
      const next = [...camerasRef.current, created];
      camerasRef.current = next;
      setCameras(next);
      const activeList = next.filter((c) => c.status === 'Active');
      setOverview((ov) =>
        ov
          ? {
              ...ov,
              summary: {
                ...ov.summary,
                activeCameras: activeList.length,
                totalCameras: next.length,
                totalVehiclesPerHour: activeList.reduce((acc, c) => acc + c.vehicleCountHour, 0),
                avgWaitTimeSec: activeList.length
                  ? Math.round(activeList.reduce((acc, c) => acc + c.avgWaitSec, 0) / activeList.length)
                  : 0,
                avgDensityPercent: activeList.length
                  ? Math.round(activeList.reduce((acc, c) => acc + c.densityPercent, 0) / activeList.length)
                  : 0,
              },
            }
          : ov,
      );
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
      notify(`Violation event marked "${reviewStatus}".`, 'success');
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
      notify(`Logged ${created.referenceCode} as Pending Review.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not log violation event.');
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
        notify(`Opened existing draft ${res.challan.challanId}.`, 'info');
      } else {
        setDemoChallans((prev) => [res.challan, ...prev]);
        if (res.violation) {
          setViolations((prev) =>
            prev.map((v) => (v.id === res.violation!.id ? res.violation! : v)),
          );
        }
        notify(`Created local challan draft ${res.challan.challanId}.`, 'success');
      }
      return res.challan;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create challan draft.');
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
    try {
      await resetDemoData();
      await loadAll();
      await sim.refreshAnalytics();
      sim.reset();
      notify('All simulated demo data, stored sessions, and engine state restored.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reset backend data right now.');
    }
  };

  const renderPage = () => {
    if (loading) {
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

    if (!overview && activePage === 'overview') {
      return (
        <LiveEmptyState
          variant="disconnected"
          title="Live Backend Not Connected"
          description="Unable to reach the TRAFFIQ AI server API (/api/overview). No fabricated traffic figures are shown."
          action={
            <button
              type="button"
              onClick={() => void loadAll()}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              Retry Connection
            </button>
          }
        />
      );
    }

    switch (activePage) {
      case 'overview':
        return (
          <OverviewPage
            data={overview!}
            cameras={cameras}
            selectedCameraId={selectedCameraId}
            onSelectCamera={setSelectedCameraId}
            defaultShowDemoOverlay={settings.showDemoOverlayOnOverview}
            onNavigate={navigate}
            onCycleSignal={handleCycleSignal}
            onNotify={notify}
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
            onNavigate={navigate}
            onNotify={notify}
          />
        );
      case 'simulation':
        return (
          <Simulation3DPage
            defaultSpeedMultiplier={settings.simulationSpeedMultiplier}
            renderQuality={settings.renderQuality ?? 'standard'}
            onChangeRenderQuality={(mode) =>
              onSettingsChange({ ...settings, renderQuality: mode })
            }
            onNotify={notify}
            onOpenComparison={() => navigate('comparison')}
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
            onOpen3DSimulation={() => navigate('simulation')}
          />
        );
      case 'detection':
        return (
          <DetectionPage
            cameras={cameras}
            onNotify={notify}
            onSendToSimulation={(payload) => {
              setCvImport(payload);
              navigate('simulation');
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
              navigate('challan');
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
            onNavigate={navigate}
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
            onChange={onSettingsChange}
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
        onNavigate={navigate}
        canGoBack={navHistory.length > 0}
        onBack={handleBack}
        onReplayIntro={() => setShowIntro(true)}
        showNoticeBanner={settings.showDataSourceNotice}
        simClockLabel={simClock}
        backendConnected={backendConnected}
        dataMode={overview?.mode ?? 'LIVE'}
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

      <AuthModal onNotify={notify} />
    </>
  );
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  const handleSoundEnabledChange = useCallback((next: boolean) => {
    setSettings((prev) => ({ ...prev, soundEnabled: next }));
  }, []);

  const handleSoundVolumeChange = useCallback((next: number) => {
    setSettings((prev) => ({ ...prev, soundVolume: next }));
  }, []);

  const handleSirensEnabledChange = useCallback((next: boolean) => {
    setSettings((prev) => ({ ...prev, sirensEnabled: next }));
  }, []);

  const handleMusicEnabledChange = useCallback((next: boolean) => {
    setSettings((prev) => ({ ...prev, musicEnabled: next }));
  }, []);

  const handleMusicVolumeChange = useCallback((next: number) => {
    setSettings((prev) => ({ ...prev, musicVolume: next }));
  }, []);

  const handleMusicThemeChange = useCallback((next: AppSettings['musicTheme']) => {
    setSettings((prev) => ({ ...prev, musicTheme: next }));
  }, []);

  return (
    <AuthProvider>
      <SoundProvider
        enabled={settings.soundEnabled !== false}
        onChangeEnabled={handleSoundEnabledChange}
        volume={settings.soundVolume ?? 0.85}
        onChangeVolume={handleSoundVolumeChange}
        sirensEnabled={settings.sirensEnabled !== false}
        onChangeSirensEnabled={handleSirensEnabledChange}
        musicEnabled={settings.musicEnabled !== false}
        onChangeMusicEnabled={handleMusicEnabledChange}
        musicVolume={settings.musicVolume ?? 0.45}
        onChangeMusicVolume={handleMusicVolumeChange}
        musicTheme={settings.musicTheme ?? 'horizon'}
        onChangeMusicTheme={handleMusicThemeChange}
      >
        <TrafficSimulationProvider defaultSpeedMultiplier={settings.simulationSpeedMultiplier}>
          <AppShell settings={settings} onSettingsChange={setSettings} />
        </TrafficSimulationProvider>
      </SoundProvider>
    </AuthProvider>
  );
}
