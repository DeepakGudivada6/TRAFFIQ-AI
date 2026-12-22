import type { CSSProperties } from 'react';
import { Music, Siren, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useSound } from '../../context/SoundContext';
import { MUSIC_THEMES, MUSIC_THEME_ORDER } from '../../utils/musicEngine';

interface SoundMixerBarProps {
  variant?: 'header' | 'dock';
  showMusicToggle?: boolean;
  showSirensToggle?: boolean;
  showQuickSteps?: boolean;
}

function getSliderStyle(pctValue: number, maxValue: number, tone: 'teal' | 'blue' | 'amber'): CSSProperties {
  const ratio = Math.max(0, Math.min(100, (pctValue / maxValue) * 100));
  const palette =
    tone === 'blue'
      ? { fill: '#2563eb', end: '#38bdf8' }
      : tone === 'amber'
        ? { fill: '#ea580c', end: '#f59e0b' }
        : { fill: '#0d9488', end: '#06b6d4' };
  return {
    ['--slider-pct' as string]: `${ratio}%`,
    ['--slider-fill' as string]: palette.fill,
    ['--slider-fill-end' as string]: palette.end,
  };
}

function VolumeLevelBars({ level, muted }: { level: number; muted: boolean }) {
  const active = !muted && level > 0;
  const barHeights = [0.42, 0.72, 1.0];
  return (
    <span className="inline-flex h-3.5 items-end gap-[2px]" aria-hidden="true">
      {barHeights.map((h, i) => {
        const threshold = (i + 1) * 0.38;
        const lit = active && level >= threshold * 0.65;
        return (
          <span
            key={i}
            className={`w-[2.5px] rounded-full transition-colors ${
              lit ? (level > 1.05 ? 'bg-amber-500' : 'bg-teal-600') : 'bg-slate-200'
            } ${lit ? 'traffiq-eq-bar' : ''}`}
            style={{
              height: `${Math.round(h * 100)}%`,
              animationDelay: `${i * 180}ms`,
            }}
          />
        );
      })}
    </span>
  );
}

export function SoundMixerBar({
  variant = 'dock',
  showMusicToggle = false,
  showSirensToggle = false,
  showQuickSteps = true,
}: SoundMixerBarProps) {
  const sound = useSound();
  const pct = sound.enabled ? Math.round(sound.volume * 100) : 0;
  const isBoosted = sound.enabled && pct > 100;
  const tone: 'teal' | 'amber' = isBoosted ? 'amber' : 'teal';

  const Icon =
    !sound.enabled || pct === 0
      ? VolumeX
      : pct < 65
        ? Volume1
        : Volume2;

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-lg border bg-white px-2.5 py-1.5 shadow-2xs shrink-0 ${
        isBoosted ? 'border-amber-200' : 'border-slate-200'
      }`}
      aria-label="Audio mixer controls"
    >
      <button
        type="button"
        data-sound="none"
        onClick={sound.toggleEnabled}
        aria-label={sound.enabled ? 'Mute audio' : 'Unmute audio'}
        aria-pressed={sound.enabled}
        title={
          sound.enabled
            ? `Master audio: ${pct}% (click to mute)`
            : 'Audio muted (click to enable)'
        }
        className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 ${
          sound.enabled && pct > 0
            ? isBoosted
              ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
              : 'bg-teal-50 text-teal-700 hover:bg-teal-100'
            : 'bg-slate-100 text-slate-400 hover:text-slate-600'
        }`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <VolumeLevelBars level={sound.volume} muted={!sound.enabled} />

      <div className={variant === 'header' ? 'hidden items-center gap-2 sm:flex' : 'flex items-center gap-2'}>
        <input
          type="range"
          data-sound="none"
          min={0}
          max={150}
          step={5}
          value={pct}
          onChange={(e) => sound.setVolume(Number(e.target.value) / 100)}
          aria-label="Master sound volume (up to 150% boost)"
          title={`Master volume: ${pct}%${isBoosted ? ' (Boost)' : ''}`}
          style={getSliderStyle(pct, 150, tone)}
          className={`traffiq-slider ${variant === 'header' ? 'w-24 md:w-28' : 'w-24 sm:w-28'}`}
        />
        <span
          className={`w-10 text-right font-mono text-[10px] font-bold tabular-nums ${
            !sound.enabled || pct === 0
              ? 'text-slate-400'
              : isBoosted
                ? 'text-amber-700'
                : 'text-slate-700'
          }`}
        >
          {sound.enabled && pct > 0 ? `${pct}%` : 'Mute'}
        </span>
      </div>

      {showQuickSteps && (
        <div
          className="hidden items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 lg:flex"
          role="group"
          aria-label="Quick volume presets"
        >
          {[50, 100, 150].map((preset) => {
            const active = sound.enabled && Math.abs(pct - preset) <= 2;
            return (
              <button
                key={preset}
                type="button"
                data-sound="none"
                onClick={() => sound.setVolume(preset / 100)}
                className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? preset === 150
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'bg-teal-600 text-white shadow-2xs'
                    : 'text-slate-500 hover:bg-white hover:text-slate-800'
                }`}
              >
                {preset === 150 ? '150%' : `${preset}%`}
              </button>
            );
          })}
        </div>
      )}

      {showSirensToggle && (
        <button
          type="button"
          onClick={() => sound.setSirensEnabled(!sound.sirensEnabled)}
          title={
            sound.sirensEnabled
              ? 'Mute emergency sirens, horns & road ambience'
              : 'Enable emergency sirens, horns & road ambience'
          }
          aria-label={sound.sirensEnabled ? 'Disable sirens and horns' : 'Enable sirens and horns'}
          aria-pressed={sound.sirensEnabled}
          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            sound.sirensEnabled && sound.enabled
              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-700'
          }`}
        >
          <Siren className="h-3 w-3" aria-hidden="true" />
          <span className="hidden sm:inline">Sirens</span>
        </button>
      )}

      {showMusicToggle && (
        <div className="inline-flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-sound="none"
            onClick={() => sound.setMusicEnabled(!sound.musicEnabled)}
            aria-label={
              sound.musicSuppressed
                ? 'Background music paused inside 3D Simulation'
                : sound.musicEnabled && sound.enabled
                  ? 'Mute background music'
                  : 'Enable background music'
            }
            aria-pressed={sound.musicEnabled && sound.enabled && !sound.musicSuppressed}
            title={
              sound.musicSuppressed
                ? 'Ambient music automatically stops during 3D Simulation'
                : sound.musicEnabled && sound.enabled
                  ? `Ambient music (${MUSIC_THEMES[sound.musicTheme].label}): ${Math.round(sound.musicVolume * 100)}% (click to mute)`
                  : 'Ambient music: Off (click to enable)'
            }
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 ${
              sound.musicSuppressed
                ? 'border-slate-100 bg-slate-50 text-slate-300'
                : sound.musicEnabled && sound.enabled
                  ? 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100'
                  : 'border-slate-200 bg-slate-50 text-slate-400 hover:text-slate-600'
            }`}
          >
            <Music className="h-3 w-3" aria-hidden="true" />
          </button>
          {sound.musicEnabled && sound.enabled && !sound.musicSuppressed && (
            <button
              type="button"
              data-sound="select"
              onClick={() => {
                const idx = MUSIC_THEME_ORDER.indexOf(sound.musicTheme);
                const next = MUSIC_THEME_ORDER[(idx + 1) % MUSIC_THEME_ORDER.length];
                sound.setMusicTheme(next);
              }}
              title={`Music mood: ${MUSIC_THEMES[sound.musicTheme].label} — ${MUSIC_THEMES[sound.musicTheme].description} (click to switch)`}
              className="hidden rounded-md border border-blue-200 bg-blue-50/70 px-1.5 py-0.5 text-[9px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer whitespace-nowrap xl:inline-flex"
            >
              {MUSIC_THEMES[sound.musicTheme].label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
