import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, FastForward, Music, VolumeX } from 'lucide-react';
import { INTRO_FALLBACK_IMAGE, INTRO_VIDEO_PATH } from '../../data/mediaAssets';
import { prefersReducedMotion } from '../../utils/formatters';
import { useSound } from '../../context/SoundContext';

interface CinematicIntroProps {
  onEnter: () => void;
  reducedMotionOverride?: boolean;
}

const TOTAL_DURATION_MS = 5000;
const COORDINATION_START_MS = 1500;
const BRAND_REVEAL_START_MS = 3000;
const EXIT_START_MS = 4200;
const EXIT_DURATION_MS = TOTAL_DURATION_MS - EXIT_START_MS; // 800ms
const SKIP_EXIT_MS = 180;
const REDUCED_HOLD_MS = 1800;

export function CinematicIntro({ onEnter, reducedMotionOverride = false }: CinematicIntroProps) {
  const reduced = reducedMotionOverride || prefersReducedMotion();
  const sound = useSound();
  const [elapsedMs, setElapsedMs] = useState(reduced ? BRAND_REVEAL_START_MS : 0);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [introAudioStarted, setIntroAudioStarted] = useState(false);

  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;

  const enteredRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const clearTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const triggerComplete = useCallback(
    (fadeMs: number) => {
      if (enteredRef.current) return;
      enteredRef.current = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setExiting(true);
      if (fadeMs <= 0) {
        onEnterRef.current();
        return;
      }
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        onEnterRef.current();
      }, fadeMs);
    },
    [],
  );

  const handleSkip = useCallback(() => {
    triggerComplete(reduced ? 0 : SKIP_EXIT_MS);
  }, [reduced, triggerComplete]);

  useEffect(() => {
    const startAt = performance.now();

    if (reduced) {
      exitTimerRef.current = window.setTimeout(() => {
        triggerComplete(160);
      }, REDUCED_HOLD_MS);
      return clearTimers;
    }

    const tick = (now: number) => {
      if (enteredRef.current) return;
      const next = Math.min(now - startAt, TOTAL_DURATION_MS);
      setElapsedMs(next);

      if (next >= EXIT_START_MS && !enteredRef.current) {
        const remaining = Math.max(0, TOTAL_DURATION_MS - next);
        triggerComplete(remaining);
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return clearTimers;
  }, [reduced, triggerComplete, clearTimers]);

  // Never allow a slow or stalled video asset to block playback or exit.
  useEffect(() => {
    if (videoFailed) return;
    const vid = videoRef.current;
    if (!vid) return;
    const maybePromise = vid.play();
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // Autoplay blocked or file missing — fall back silently to the static frame.
      });
    }
  }, [videoFailed]);

  // Attempt the smart-city entrance theme (works immediately on replay or after user gesture).
  useEffect(() => {
    if (!sound.enabled || !sound.musicEnabled) return;
    sound.playEntranceTheme();
    setIntroAudioStarted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleIntroAudio = useCallback(() => {
    if (sound.enabled && sound.musicEnabled && introAudioStarted) {
      sound.setMusicEnabled(false);
      setIntroAudioStarted(false);
    } else {
      if (!sound.enabled) sound.setEnabled(true);
      sound.setMusicEnabled(true);
      sound.playEntranceTheme(true);
      setIntroAudioStarted(true);
    }
  }, [introAudioStarted, sound]);

  const inCoordination = !reduced && elapsedMs >= COORDINATION_START_MS && elapsedMs < EXIT_START_MS;
  const showBrand = reduced || elapsedMs >= BRAND_REVEAL_START_MS;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="TRAFFIQ AI Introduction"
      style={{
        transitionDuration: exiting ? `${reduced ? 120 : Math.min(EXIT_DURATION_MS, 760)}ms` : '0ms',
      }}
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#0B1220] text-white transition-opacity ease-out ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Honest early-evening aerial frame (no fake CSS Ken Burns pan/zoom) */}
      <img
        src={INTRO_FALLBACK_IMAGE}
        alt="Early evening aerial view of a modern multi-lane Indian city intersection"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover object-center"
      />

      {/* Real photorealistic local MP4 layer — plays automatically if /videos/city-traffic-intro.mp4 exists */}
      {!videoFailed && (
        <video
          ref={videoRef}
          src={INTRO_VIDEO_PATH}
          autoPlay
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onLoadedData={() => setVideoReady(true)}
          onCanPlay={() => setVideoReady(true)}
          onError={() => {
            setVideoReady(false);
            setVideoFailed(true);
          }}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-500 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Subtle natural dusk scrim for crisp brand readability */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-700 ease-out"
        style={{
          background: showBrand
            ? 'radial-gradient(circle at 50% 50%, rgba(11,18,32,0.48) 0%, rgba(11,18,32,0.72) 100%)'
            : 'linear-gradient(180deg, rgba(11,18,32,0.28) 0%, rgba(11,18,32,0.12) 48%, rgba(11,18,32,0.42) 100%)',
        }}
      />

      {/* 1.5s–3.0s: Restrained ambient blue/cyan coordination glow (no fake AI boxes or road text) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-700 ease-out ${
          inCoordination ? (showBrand ? 'opacity-30' : 'opacity-100') : 'opacity-0'
        }`}
      >
        <div
          className="h-[360px] w-[360px] rounded-full sm:h-[480px] sm:w-[480px]"
          style={{
            background:
              'radial-gradient(circle, rgba(34,211,238,0.16) 0%, rgba(14,165,233,0.07) 45%, rgba(14,165,233,0) 72%)',
          }}
        />
        <div
          className={`absolute h-[200px] w-[200px] rounded-full border border-cyan-300/30 transition-all duration-1000 ease-out sm:h-[260px] sm:w-[260px] ${
            inCoordination ? 'scale-125 opacity-60' : 'scale-75 opacity-0'
          }`}
        />
        <div
          className={`absolute h-[300px] w-[300px] rounded-full border border-sky-400/20 transition-all duration-1000 delay-150 ease-out sm:h-[400px] sm:w-[400px] ${
            inCoordination ? 'scale-110 opacity-45' : 'scale-90 opacity-0'
          }`}
        />
      </div>

      {/* One-tap entrance music unlock / mute pill (bottom-left) */}
      <button
        type="button"
        data-sound="none"
        onClick={handleToggleIntroAudio}
        aria-label={sound.enabled && sound.musicEnabled && introAudioStarted ? 'Mute intro music' : 'Play intro music'}
        className="absolute bottom-6 left-5 z-20 inline-flex items-center gap-2 rounded-lg border border-white/25 bg-slate-950/45 px-3 py-2 text-xs font-semibold tracking-wide text-white backdrop-blur-md transition-colors hover:bg-slate-950/75 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:bottom-8 sm:left-8 cursor-pointer"
      >
        {sound.enabled && sound.musicEnabled && introAudioStarted ? (
          <>
            <Music className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
            <span>Intro Music On</span>
          </>
        ) : (
          <>
            <VolumeX className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
            <span>Play Intro Music</span>
          </>
        )}
      </button>

      {/* Visible Skip Intro control */}
      <button
        type="button"
        onClick={handleSkip}
        className="absolute right-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-slate-950/45 px-3.5 py-2 text-xs font-semibold tracking-wide text-white backdrop-blur-md transition-colors hover:bg-slate-950/75 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:right-8 sm:top-7 cursor-pointer"
      >
        <span>Skip Intro</span>
        <FastForward className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
      </button>

      {/* 3.0s–4.2s: Clean centered TRAFFIQ AI brand reveal (only requested brand & subtitle) */}
      <div
        className={`relative z-10 flex flex-col items-center justify-center px-6 text-center transition-all duration-700 ease-out ${
          showBrand ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0 pointer-events-none'
        }`}
      >
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-blue-600 text-white shadow-[0_8px_32px_rgba(6,182,212,0.28)] sm:h-14 sm:w-14">
          <Activity className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
        </div>

        <h1 className="font-display text-4xl font-extrabold tracking-[0.06em] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)] sm:text-6xl md:text-7xl">
          TRAFFIQ <span className="text-cyan-300">AI</span>
        </h1>

        <div
          aria-hidden="true"
          className="mt-4 h-[2px] w-16 rounded-full bg-gradient-to-r from-teal-400 via-cyan-300 to-blue-500"
        />

        <p className="mt-4 font-display text-xs font-semibold uppercase tracking-[0.26em] text-slate-100/95 drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] sm:text-sm sm:tracking-[0.3em]">
          INTELLIGENT TRAFFIC MANAGEMENT
        </p>
      </div>
    </div>
  );
}
