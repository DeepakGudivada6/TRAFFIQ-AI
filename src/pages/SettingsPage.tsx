import { Play, RotateCcw } from 'lucide-react';
import type { AppSettings } from '../types/traffic';

interface SettingsPageProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onReplayIntro: () => void;
  onResetAllData: () => Promise<void>;
}

export function SettingsPage({
  settings,
  onChange,
  onReplayIntro,
  onResetAllData,
}: SettingsPageProps) {
  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">Application settings</h2>
        <p className="mt-1 text-xs text-slate-500">
          Preferences are saved locally in your browser via localStorage.
        </p>
      </div>

      <div className="panel-surface divide-y divide-slate-200 rounded-xl">
        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Show demo detection boxes on Overview
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              Enable synthetic bounding-box annotations on the primary camera scene by default.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.showDemoOverlayOnOverview}
            onChange={(e) => update('showDemoOverlayOnOverview', e.target.checked)}
            className="h-4 w-4 accent-teal-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">Auto-cycle signal countdowns</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Continuously advance simulated signal timers across dashboard cameras.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoCycleSignals}
            onChange={(e) => update('autoCycleSignals', e.target.checked)}
            className="h-4 w-4 accent-teal-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Show simulated-data disclosure bar
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              Display the reminder that TRAFFIQ AI uses synthetic demonstration data.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.showDataSourceNotice}
            onChange={(e) => update('showDataSourceNotice', e.target.checked)}
            className="h-4 w-4 accent-teal-600 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">Reduced motion preference</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Disable glide and auto-advance effects inside the opening sequence.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.reducedMotionOverride}
            onChange={(e) => update('reducedMotionOverride', e.target.checked)}
            className="h-4 w-4 accent-teal-600 cursor-pointer"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">Default 3D simulation speed</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Initial playback multiplier when opening the 3D Traffic Simulation page.
            </div>
          </div>
          <select
            value={settings.simulationSpeedMultiplier}
            onChange={(e) => update('simulationSpeedMultiplier', Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value={0.75}>0.75x (Slow study)</option>
            <option value={1}>1.0x (Standard)</option>
            <option value={1.5}>1.5x (Fast demo)</option>
            <option value={2}>2.0x (Rapid preview)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">3D rendering quality</div>
            <div className="mt-0.5 text-xs text-slate-500">
              Choose Eco mode to disable shadows and cap pixel ratio on older Windows laptops or
              integrated GPUs.
            </div>
          </div>
          <select
            value={settings.renderQuality ?? 'standard'}
            onChange={(e) =>
              update('renderQuality', e.target.value === 'eco' ? 'eco' : 'standard')
            }
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="standard">Standard (Shadows &amp; Crisp DPI)</option>
            <option value="eco">Eco (Low-Spec / Smooth FPS)</option>
          </select>
        </div>
      </div>

      <div className="panel-surface flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
        <div>
          <div className="text-sm font-semibold text-slate-900">
            Introduction & demo data controls
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Replay the cinematic opening sequence or restore all synthetic backend records.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onReplayIntro}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:border-teal-500/50 hover:text-teal-700 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            <span>Replay Introduction</span>
          </button>
          <button
            type="button"
            onClick={onResetAllData}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Demo Data</span>
          </button>
        </div>
      </div>
    </div>
  );
}
