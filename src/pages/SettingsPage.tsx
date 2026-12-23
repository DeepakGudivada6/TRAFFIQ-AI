import { Music, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { AppSettings } from '../types/traffic';
import { useSound } from '../context/SoundContext';
import type { SoundEffectId } from '../utils/soundEngine';
import { MUSIC_THEMES, MUSIC_THEME_ORDER } from '../utils/musicEngine';

const SOUND_PREVIEW_ITEMS: Array<{ id: SoundEffectId; label: string }> = [
  { id: 'click', label: 'Click' },
  { id: 'nav', label: 'Transition' },
  { id: 'aiProcess', label: 'AI Pulse' },
  { id: 'success', label: 'Success' },
  { id: 'error', label: 'Alert' },
  { id: 'toggleOn', label: 'Toggle' },
  { id: 'card', label: 'Card Pop' },
  { id: 'modalOpen', label: 'Modal Open' },
  { id: 'modalClose', label: 'Modal Close' },
  { id: 'submit', label: 'Submit' },
  { id: 'select', label: 'Dropdown' },
  { id: 'sliderTick', label: 'Slider' },
  { id: 'pedWalk', label: 'Crosswalk Walk' },
  { id: 'signalChime', label: 'Signal Chime' },
  { id: 'emergencyDispatch', label: 'Dispatch Chime' },
  { id: 'laneBlockAlert', label: 'Lane Block Alert' },
  { id: 'carHorn', label: 'Car Horn' },
  { id: 'autoHorn', label: 'Auto-Rickshaw Horn' },
  { id: 'busHorn', label: 'Bus Horn' },
  { id: 'ambulanceSiren', label: 'Ambulance Siren' },
  { id: 'policeSiren', label: 'Police Siren' },
  { id: 'fireSiren', label: 'Fire Engine Siren' },
];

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
  const sound = useSound();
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
              Enable bounding-box overlays when a connected camera stream provides detections.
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
              Show data connectivity notice bar
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              Display the reminder showing live backend, CCTV, and government registry connection status.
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

        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                {sound.enabled ? (
                  <Volume2 className="h-4 w-4 text-teal-600" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
                <span>Interface sound effects</span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                Subtle synthesized cues for clicks, toggles, navigation, modals, confirmations, and
                alerts. Off whenever muted and always respects browser autoplay rules.
              </div>
            </div>
            <input
              type="checkbox"
              data-sound="none"
              checked={settings.soundEnabled !== false}
              onChange={(e) => {
                sound.setEnabled(e.target.checked);
              }}
              className="h-4 w-4 accent-teal-600 cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <label htmlFor="settings-master-volume" className="text-xs font-semibold text-slate-700">
              Master volume (up to 150% boost)
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                id="settings-master-volume"
                type="range"
                data-sound="none"
                min={0}
                max={150}
                step={5}
                value={sound.enabled ? Math.round(sound.volume * 100) : 0}
                onChange={(e) => sound.setVolume(Number(e.target.value) / 100)}
                aria-label="Master sound volume"
                style={{
                  ['--slider-pct' as string]: `${sound.enabled ? Math.min(100, (sound.volume / 1.5) * 100) : 0}%`,
                  ['--slider-fill' as string]: sound.enabled && sound.volume > 1.0 ? '#ea580c' : '#0d9488',
                  ['--slider-fill-end' as string]: sound.enabled && sound.volume > 1.0 ? '#f59e0b' : '#06b6d4',
                }}
                className="traffiq-slider w-40 sm:w-52"
              />
              <span className={`w-11 text-right font-mono text-xs font-bold tabular-nums ${sound.enabled && sound.volume > 1.0 ? 'text-amber-700' : 'text-slate-800'}`}>
                {sound.enabled ? `${Math.round(sound.volume * 100)}%` : '0%'}
              </span>
              <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5">
                {[50, 100, 150].map((val) => (
                  <button
                    key={val}
                    type="button"
                    data-sound="none"
                    onClick={() => sound.setVolume(val / 100)}
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold transition-colors cursor-pointer ${
                      sound.enabled && Math.abs(Math.round(sound.volume * 100) - val) <= 2
                        ? val === 150
                          ? 'bg-amber-500 text-white'
                          : 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {val}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <div>
              <div className="text-xs font-semibold text-slate-800">
                Emergency sirens, vehicle horns &amp; road ambience
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Toggle live looping Ambulance, Police, and Fire Engine sirens plus horns and road
                hush independently of subtle UI clicks.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.sirensEnabled !== false}
              onChange={(e) => sound.setSirensEnabled(e.target.checked)}
              className="h-4 w-4 accent-teal-600 cursor-pointer"
            />
          </div>

          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Music className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  <span>Entrance &amp; ambient background music</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Calm smart-city soundscape played during the opening sequence and dashboard pages.
                  Automatically fades out inside the 3D Traffic Simulation so horns and sirens stay
                  clear.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.musicEnabled !== false}
                onChange={(e) => sound.setMusicEnabled(e.target.checked)}
                className="h-4 w-4 accent-blue-600 cursor-pointer"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor="settings-music-volume" className="text-[11px] font-semibold text-slate-600">
                Music volume
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="settings-music-volume"
                  type="range"
                  data-sound="none"
                  min={0}
                  max={150}
                  step={5}
                  value={settings.musicEnabled !== false ? Math.round((settings.musicVolume ?? 0.45) * 100) : 0}
                  onChange={(e) => sound.setMusicVolume(Number(e.target.value) / 100)}
                  aria-label="Background music volume"
                  style={{
                    ['--slider-pct' as string]: `${settings.musicEnabled !== false ? Math.min(100, ((settings.musicVolume ?? 0.45) / 1.5) * 100) : 0}%`,
                    ['--slider-fill' as string]: '#2563eb',
                    ['--slider-fill-end' as string]: '#38bdf8',
                  }}
                  className="traffiq-slider w-36 sm:w-44"
                />
                <span className="w-10 text-right font-mono text-[11px] font-bold tabular-nums text-slate-700">
                  {settings.musicEnabled !== false ? `${Math.round((settings.musicVolume ?? 0.45) * 100)}%` : '0%'}
                </span>
                <button
                  type="button"
                  data-sound="none"
                  onClick={() => sound.playEntranceTheme(true)}
                  className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                >
                  Preview Entrance
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] font-semibold text-slate-600">Ambient music theme</span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ambient music themes">
                {MUSIC_THEME_ORDER.map((id) => {
                  const theme = MUSIC_THEMES[id];
                  const active = (settings.musicTheme ?? 'horizon') === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => sound.setMusicTheme(id)}
                      title={theme.description}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-700'
                      }`}
                    >
                      {theme.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {sound.enabled && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {SOUND_PREVIEW_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-sound="none"
                  onClick={() => sound.play(item.id, { force: true })}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-teal-500/40 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="panel-surface flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
        <div>
          <div className="text-sm font-semibold text-slate-900">
            Introduction & local state controls
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Replay the cinematic opening sequence or clear stored backend records back to default empty state.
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
            <span>Clear Stored Records</span>
          </button>
        </div>
      </div>
    </div>
  );
}
