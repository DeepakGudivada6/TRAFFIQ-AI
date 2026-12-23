import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Box,
  Camera,
  FileText,
  LayoutDashboard,
  LogIn,
  Menu,
  Pause,
  Play,
  Receipt,
  RotateCcw,
  Route,
  Scale,
  ScanEye,
  Settings,
  ShieldAlert,
  Siren,
  User,
  Users,
  X,
} from 'lucide-react';
import type { NavPageId } from '../../types/traffic';
import { useTrafficSimulation } from '../../context/TrafficSimulationContext';
import { useAuth } from '../../context/AuthContext';
import { SoundMixerBar } from '../ui/SoundMixerBar';

export interface NavItem {
  id: NavPageId;
  label: string;
  section: 'Control' | 'Enforcement' | 'Insights' | 'System';
  icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', section: 'Control', icon: LayoutDashboard },
  { id: 'monitoring', label: 'Live Traffic Monitoring', section: 'Control', icon: Camera },
  { id: 'simulation', label: '3D Traffic Simulation', section: 'Control', icon: Box },
  { id: 'comparison', label: 'Signal Comparison', section: 'Control', icon: Scale },
  { id: 'detection', label: 'AI Vehicle Detection', section: 'Control', icon: ScanEye },
  { id: 'violations', label: 'Traffic Violations', section: 'Enforcement', icon: ShieldAlert },
  { id: 'challan', label: 'Challan Demonstration', section: 'Enforcement', icon: Receipt },
  { id: 'emergency', label: 'Emergency Response', section: 'Enforcement', icon: Siren },
  { id: 'routes', label: 'Smart Route Monitoring', section: 'Insights', icon: Route },
  { id: 'analytics', label: 'Traffic Analytics', section: 'Insights', icon: BarChart3 },
  { id: 'reports', label: 'Reports', section: 'Insights', icon: FileText },
  { id: 'administration', label: 'Administration', section: 'System', icon: Users },
  { id: 'settings', label: 'Settings', section: 'System', icon: Settings },
];

interface ControlShellProps {
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  canGoBack?: boolean;
  onBack?: () => void;
  onReplayIntro: () => void;
  showNoticeBanner: boolean;
  simClockLabel: string;
  backendConnected?: boolean;
  dataMode?: 'LIVE' | 'DEMO';
  children: ReactNode;
}

const SECTIONS: NavItem['section'][] = ['Control', 'Enforcement', 'Insights', 'System'];

export function ControlShell({
  activePage,
  onNavigate,
  canGoBack = false,
  onBack,
  onReplayIntro,
  showNoticeBanner,
  simClockLabel,
  backendConnected = true,
  dataMode = 'LIVE',
  children,
}: ControlShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const sim = useTrafficSimulation();
  const auth = useAuth();

  const currentItem = NAV_ITEMS.find((i) => i.id === activePage) ?? NAV_ITEMS[0];

  const handleSelect = (id: NavPageId) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const navContent = (
    <div className="flex h-full flex-col border-r border-slate-200/80 bg-white/95 shadow-[1px_0_16px_-8px_rgba(15,23,42,0.08)]">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-5">
        <button
          type="button"
          onClick={() => handleSelect('overview')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 via-cyan-600 to-blue-600 text-white shadow-[0_6px_16px_-4px_rgba(13,148,136,0.45),inset_0_1px_0_rgba(255,255,255,0.3)]">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="font-display text-[15px] font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
              TRAFFIQ <span className="text-teal-600">AI</span>
            </span>
            <span className="mt-0.5 text-[10px] font-medium tracking-wide text-slate-400">
              Smart Traffic Command
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden cursor-pointer"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Navigation groups */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-5">
        {SECTIONS.map((section) => {
          const items = NAV_ITEMS.filter((i) => i.section === section);
          return (
            <div key={section} className="mb-6 last:mb-0">
              <div className="mb-2 px-3 text-[11px] font-semibold tracking-wide text-slate-400">
                {section}
              </div>
              <ul className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        data-sound="hover-only"
                        onClick={() => handleSelect(item.id)}
                        aria-current={active ? 'page' : undefined}
                        className={`relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-gradient-to-r from-teal-50 via-teal-50/75 to-sky-50/50 text-teal-800 shadow-[inset_0_0_0_1px_rgba(13,148,136,0.2)]'
                            : 'text-slate-600 hover:bg-[#EDF2F8] hover:text-slate-900'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="activeNavRail"
                            aria-hidden="true"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-gradient-to-b from-teal-500 to-cyan-500"
                          />
                        )}
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-colors ${
                            active ? 'text-teal-600' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Bottom system info block */}
      <div className="border-t border-slate-200/80 bg-gradient-to-b from-slate-50/70 to-slate-100/70 p-4 text-xs text-slate-600">
        <div className="font-display font-bold text-slate-900">
          {!backendConnected
            ? 'Live Backend Not Connected'
            : dataMode === 'DEMO'
              ? 'Demo Control Mode'
              : 'Live Data Mode'}
        </div>
        <div className="mt-1 text-[11px] leading-relaxed text-slate-500">
          Not connected to external CCTV, Vahan, or Parivahan databases.
        </div>
        <button
          type="button"
          onClick={onReplayIntro}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200/90 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition-all hover:border-teal-500/50 hover:text-teal-700 hover:shadow-sm cursor-pointer whitespace-nowrap"
        >
          <Play className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
          <span>Replay Introduction</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-transparent text-slate-900 lg:flex">
      {/* Desktop persistent sidebar */}
      <aside className="no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {navContent}
      </aside>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <motion.button
              type="button"
              aria-label="Close navigation backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-68 max-w-[85vw] shadow-2xl"
            >
              {navContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main content area */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        {/* Clean 3-zone top bar */}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/88 px-4 shadow-[0_1px_12px_-6px_rgba(15,23,42,0.08)] backdrop-blur-md md:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            {canGoBack && onBack && (
              <button
                type="button"
                data-sound="hover-only"
                onClick={onBack}
                title="Go back to previous page"
                aria-label="Go back to previous page"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:border-teal-500/40 hover:text-teal-700 cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="hidden text-slate-400 hover:text-teal-700 sm:inline cursor-pointer whitespace-nowrap"
              >
                Control Center
              </button>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">/</span>
              <span className="hidden text-slate-500 md:inline whitespace-nowrap">
                {currentItem.section}
              </span>
              <span className="hidden text-slate-300 md:inline" aria-hidden="true">/</span>
              <h1 className="truncate font-display text-base font-bold text-slate-900 md:text-lg">
                {currentItem.label}
              </h1>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden items-center gap-2 text-xs text-slate-500 md:flex">
              {!backendConnected ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                  Live Backend Not Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50/80 px-2 py-0.5 text-[11px] font-semibold text-teal-800 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden="true" />
                  {dataMode === 'DEMO' ? 'Demo Mode' : 'Live Mode · Awaiting Feeds'}
                </span>
              )}
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-mono tabular-nums text-slate-700">{simClockLabel} IST</span>
            </div>
            <SoundMixerBar variant="header" showMusicToggle showQuickSteps={false} />
            <button
              type="button"
              data-sound="hover-only"
              onClick={auth.openModal}
              title={auth.user ? `Signed in as ${auth.user.name}` : 'Sign in with Google or Demo Operator'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                auth.user
                  ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-teal-500/40 hover:text-teal-700'
              }`}
            >
              {auth.user?.picture ? (
                <img
                  src={auth.user.picture}
                  alt={auth.user.name}
                  className="h-4 w-4 rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : auth.user ? (
                <User className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              ) : (
                <LogIn className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              )}
              <span className="hidden xl:inline">
                {auth.user ? auth.user.name.split(' ')[0] : 'Sign In'}
              </span>
            </button>
            <button
              type="button"
              data-sound="hover-only"
              onClick={() => onNavigate('simulation')}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-teal-600 to-cyan-600 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(13,148,136,0.55)] transition-all hover:from-teal-700 hover:to-cyan-700 hover:shadow-[0_8px_18px_-6px_rgba(13,148,136,0.65)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open 3D Intersection</span>
            </button>
          </div>
        </header>

        {/* System-wide shared simulation controls strip */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/75 bg-white/80 px-4 py-1.5 text-[11px] md:px-7">
          <div className="flex flex-wrap items-center gap-2.5 text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <span
                className={`h-2 w-2 rounded-full ${
                  sim.runState === 'running' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              Shared Engine
            </span>
            <span className="font-mono tabular-nums text-slate-700">
              t={sim.metrics.simTimeSec.toFixed(1)}s
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {sim.metrics.activeVehicles} active / {sim.metrics.queuedVehicles} queued
            </span>
            <span className="hidden text-slate-300 sm:inline" aria-hidden="true">·</span>
            <span className="hidden capitalize text-slate-700 sm:inline">
              {sim.signalMode === 'adaptive' ? 'Adaptive' : 'Fixed-Time'}
            </span>
            {sim.metrics.activeEmergencyCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('emergency')}
                className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <Siren className="h-3 w-3" aria-hidden="true" />
                {sim.metrics.activeEmergencyCount} emergency active
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-md border border-slate-200 bg-[#EEF3F8] p-0.5" role="group" aria-label="Selected intersection">
              {(['INT_A', 'INT_B'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => sim.setSelectedIntersection(id)}
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                    sim.selectedIntersection === id
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {id === 'INT_A' ? 'INT-A' : 'INT-B'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={sim.toggleRun}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-500/40 hover:text-teal-700 cursor-pointer"
            >
              {sim.runState === 'running' ? (
                <>
                  <Pause className="h-3 w-3 text-amber-600" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  <span>Resume</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => sim.reset()}
              title="Reset shared simulation engine"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-slate-300 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3 text-slate-500" aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <select
              aria-label="Simulation speed"
              value={sim.speed}
              onChange={(e) => sim.setSpeed(Number(e.target.value))}
              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 font-mono text-[10px] font-semibold text-slate-700 cursor-pointer"
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={4}>4×</option>
            </select>
          </div>
        </div>

        {/* Honest connectivity disclosure */}
        {showNoticeBanner && (
          <div className="no-print border-b border-slate-200 bg-[#EEF3F8] px-4 py-1.5 text-[11px] font-medium text-slate-600 md:px-7">
            {!backendConnected
              ? 'Live Backend Not Connected · External CCTV, Vahan, and Parivahan databases are not linked.'
              : dataMode === 'DEMO'
                ? 'Demo mode active · Not connected to live CCTV, Vahan, or Parivahan databases.'
                : 'No fabricated live records displayed · External CCTV, Vahan, and Parivahan databases are not connected. Connect authorized feeds or run the optional Python CV service.'}
          </div>
        )}

        {/* Active page viewport */}
        <main className="flex-1 p-4 md:p-6 lg:p-7">{children}</main>
      </div>
    </div>
  );
}
