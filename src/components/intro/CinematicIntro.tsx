import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ArrowRight, FastForward, Upload } from 'lucide-react';
import { INTRO_FALLBACK_IMAGE, INTRO_VIDEO_PATH } from '../../data/mediaAssets';
import { prefersReducedMotion } from '../../utils/formatters';

interface CinematicIntroProps {
  onEnter: () => void;
  reducedMotionOverride?: boolean;
}

const TOTAL_DURATION_MS = 9000;

export function CinematicIntro({ onEnter, reducedMotionOverride = false }: CinematicIntroProps) {
  const reduced = reducedMotionOverride || prefersReducedMotion();
  const [elapsedMs, setElapsedMs] = useState(reduced ? 6600 : 0);
  const [videoSrc, setVideoSrc] = useState<string>(INTRO_VIDEO_PATH);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [autoAdvancePaused, setAutoAdvancePaused] = useState(false);
  const [localVideoName, setLocalVideoName] = useState<string | null>(null);
  const customUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const enteredRef = useRef(false);

  const finishIntro = () => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    setExiting(true);
    window.setTimeout(() => {
      onEnter();
    }, reduced ? 120 : 600);
  };

  useEffect(() => {
    return () => {
      if (customUrlRef.current) {
        URL.revokeObjectURL(customUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (reduced || autoAdvancePaused) return;

    const startAt = performance.now() - elapsedMs;
    let raf = 0;

    const tick = (now: number) => {
      const next = Math.min(now - startAt, TOTAL_DURATION_MS);
      setElapsedMs(next);
      if (next >= TOTAL_DURATION_MS) {
        finishIntro();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, autoAdvancePaused]);

  const handleLoadLocalVideo = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('video/')) return;
    if (customUrlRef.current) URL.revokeObjectURL(customUrlRef.current);
    const url = URL.createObjectURL(file);
    customUrlRef.current = url;
    setLocalVideoName(file.name);
    setVideoSrc(url);
    setVideoFailed(false);
    setVideoReady(false);
    setElapsedMs(0);
    setAutoAdvancePaused(false);
  };

  const sec = elapsedMs / 1000;
  const showFramingAccent = sec >= 4.0 && !reduced;
  const showBrand = sec >= 5.8;
  const progressPct = Math.min(100, (elapsedMs / TOTAL_DURATION_MS) * 100);
  const playingRealVideo = !videoFailed && videoReady;

  let stageCaption = playingRealVideo
    ? 'Aerial traffic corridor · Indian smart-city network'
    : 'Static preview frame · Awaiting local drone MP4';
  if (sec >= 2 && sec < 4) {
    stageCaption = 'Signalized urban intersection · Smart mobility corridor';
  } else if (sec >= 4 && sec < 6) {
    stageCaption = 'Corridor framing · Dynamic signal optimization platform';
  } else if (sec >= 6 && sec < 8) {
    stageCaption = 'TRAFFIQ AI · Intelligent Mobility. Smarter Cities.';
  } else if (sec >= 8) {
    stageCaption = 'Entering control center...';
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#0F172A] text-white transition-opacity duration-700 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      role="dialog"
      aria-label="TRAFFIQ AI Introduction"
    >
      {/* Static fallback image shown cleanly without artificial zoom/pan until a real video is ready */}
      <img
        src={INTRO_FALLBACK_IMAGE}
        alt="Static daylight aerial preview of an Indian urban intersection"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover"
      />

      {/* Real local MP4 video layer (fades in smoothly once playable; falls back cleanly on error) */}
      {!videoFailed && (
        <video
          key={videoSrc}
          src={videoSrc}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          onLoadedData={() => setVideoReady(true)}
          onCanPlay={() => setVideoReady(true)}
          onError={() => {
            setVideoReady(false);
            setVideoFailed(true);
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Cinematic colour grade & contrast scrim */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: showBrand
            ? 'radial-gradient(circle at 50% 45%, rgba(15,23,42,0.28) 0%, rgba(15,23,42,0.68) 100%), linear-gradient(180deg, rgba(15,23,42,0.52) 0%, rgba(15,23,42,0.34) 45%, rgba(15,23,42,0.74) 100%)'
            : sec >= 4
              ? 'radial-gradient(circle at 50% 50%, rgba(13,148,136,0.08) 0%, rgba(15,23,42,0.38) 100%), linear-gradient(180deg, rgba(15,23,42,0.44) 0%, rgba(15,23,42,0.12) 48%, rgba(15,23,42,0.62) 100%)'
              : 'linear-gradient(180deg, rgba(15,23,42,0.42) 0%, rgba(15,23,42,0.08) 48%, rgba(15,23,42,0.58) 100%)',
          transition: 'background 900ms ease',
        }}
      />

      {/* Stage 3 (4–6s): Restrained architectural framing lines & soft edge ticks (no vehicle overlays) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${
          showFramingAccent ? (showBrand ? 'opacity-25' : 'opacity-75') : 'opacity-0'
        }`}
      >
        {/* Subtle perspective guide grid along lower edges */}
        <div
          className="absolute inset-x-0 bottom-0 h-1/3"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
            backgroundSize: '72px 72px',
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.65) 0%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.65) 0%, transparent 100%)',
          }}
        />
        {/* Four ultra-thin viewport corner framing brackets */}
        <div className="absolute left-6 top-20 h-7 w-7 border-l border-t border-teal-300/60 md:left-10" />
        <div className="absolute right-6 top-20 h-7 w-7 border-r border-t border-teal-300/60 md:right-10" />
        <div className="absolute bottom-20 left-6 h-7 w-7 border-b border-l border-teal-300/60 md:left-10" />
        <div className="absolute bottom-20 right-6 h-7 w-7 border-b border-r border-teal-300/60 md:right-10" />
      </div>

      {/* Top Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-6 py-5 md:px-10">
        <div className="text-xs font-medium tracking-wide text-slate-100 drop-shadow-sm">
          Andhra Pradesh Smart Mobility · IGNITE 2026 Problem Statement 10
        </div>

        <div className="flex items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={handleLoadLocalVideo}
            className="sr-only"
            id="intro-mp4-picker"
          />
          <button
            type="button"
            onClick={() => {
              setAutoAdvancePaused(true);
              fileInputRef.current?.click();
            }}
            className="hidden items-center gap-1.5 rounded-lg border border-white/25 bg-slate-900/55 px-3 py-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-slate-900/80 sm:inline-flex cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{localVideoName ? 'Change Intro MP4' : 'Preview Local MP4'}</span>
          </button>

          <button
            type="button"
            onClick={finishIntro}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-900 shadow-lg transition-colors hover:bg-teal-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Skip Intro</span>
            <FastForward className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Stage 4 (6–8s): TRAFFIQ AI Brand & Tagline reveal */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div
          className={`max-w-2xl transition-all duration-700 ease-out ${
            showBrand ? 'translate-y-0 opacity-100' : 'translate-y-5 opacity-0 pointer-events-none'
          }`}
        >
          <div className="mx-auto inline-flex items-center gap-2 rounded-lg border border-white/25 bg-slate-900/55 px-3.5 py-1 text-xs font-medium tracking-wide text-teal-200 backdrop-blur-sm">
            Dynamic Traffic Signal Optimization
          </div>

          <h1
            className="mt-5 font-display text-5xl font-extrabold tracking-tight text-white drop-shadow-md md:text-7xl"
            style={{ textWrap: 'balance' }}
          >
            TRAFFIQ <span className="text-teal-300">AI</span>
          </h1>
          <p className="mt-3 text-lg font-medium text-white/95 drop-shadow md:text-2xl">
            Intelligent Mobility. Smarter Cities.
          </p>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-slate-100/90">
            Unified traffic monitoring, adaptive signal simulation, and urban corridor analytics
            for modern Indian smart cities.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={finishIntro}
              className="inline-flex items-center gap-2.5 rounded-lg bg-teal-600 px-6 py-3 text-sm font-semibold text-white shadow-xl transition-colors hover:bg-teal-500 cursor-pointer whitespace-nowrap"
            >
              <span>Enter Control Center</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom timeline & honest video-asset status */}
      <div className="relative z-10 border-t border-white/15 bg-slate-950/65 px-6 py-4 backdrop-blur-sm md:px-10">
        <div className="mx-auto max-w-7xl">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-white">{stageCaption}</span>
            <span className="text-slate-300">
              {playingRealVideo
                ? localVideoName
                  ? `Playing local preview: ${localVideoName}`
                  : 'Playing local asset: /videos/city-traffic-intro.mp4'
                : 'Static fallback image · Add public/videos/city-traffic-intro.mp4 for real moving video'}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-400 via-blue-400 to-amber-400 transition-[width] duration-100"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
