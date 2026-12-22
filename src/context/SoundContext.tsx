import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { soundEngine, type SoundEffectId } from '../utils/soundEngine';
import { musicEngine } from '../utils/musicEngine';
import type { MusicThemeId } from '../types/traffic';

interface SoundContextValue {
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  toggleEnabled: () => void;
  volume: number;
  setVolume: (next: number) => void;
  sirensEnabled: boolean;
  setSirensEnabled: (next: boolean) => void;
  musicEnabled: boolean;
  setMusicEnabled: (next: boolean) => void;
  musicVolume: number;
  setMusicVolume: (next: number) => void;
  musicTheme: MusicThemeId;
  setMusicTheme: (next: MusicThemeId) => void;
  musicSuppressed: boolean;
  setMusicSuppressed: (next: boolean) => void;
  playEntranceTheme: (force?: boolean) => void;
  play: (id: SoundEffectId, opts?: { force?: boolean; pan?: number; gainScale?: number }) => void;
}

const SoundContext = createContext<SoundContextValue>({
  enabled: true,
  setEnabled: () => undefined,
  toggleEnabled: () => undefined,
  volume: 0.85,
  setVolume: () => undefined,
  sirensEnabled: true,
  setSirensEnabled: () => undefined,
  musicEnabled: true,
  setMusicEnabled: () => undefined,
  musicVolume: 0.45,
  setMusicVolume: () => undefined,
  musicTheme: 'horizon',
  setMusicTheme: () => undefined,
  musicSuppressed: false,
  setMusicSuppressed: () => undefined,
  playEntranceTheme: () => undefined,
  play: () => undefined,
});

interface SoundProviderProps {
  enabled: boolean;
  onChangeEnabled: (next: boolean) => void;
  volume?: number;
  onChangeVolume?: (next: number) => void;
  sirensEnabled?: boolean;
  onChangeSirensEnabled?: (next: boolean) => void;
  musicEnabled?: boolean;
  onChangeMusicEnabled?: (next: boolean) => void;
  musicVolume?: number;
  onChangeMusicVolume?: (next: number) => void;
  musicTheme?: MusicThemeId;
  onChangeMusicTheme?: (next: MusicThemeId) => void;
  children: ReactNode;
}

const AI_ACTION_PATTERN =
  /\b(run comparison|compare fixed|analyze|analyse|generate report|run simulation|run session|start analysis)\b/i;

function isOptedOut(el: Element | null): boolean {
  return Boolean(el?.closest('[data-sound="none"]'));
}

function getInteractiveTarget(target: EventTarget | null): {
  kind: 'button' | 'toggle' | 'card' | null;
  el: HTMLElement | null;
} {
  if (!(target instanceof Element)) return { kind: null, el: null };
  if (isOptedOut(target)) return { kind: null, el: null };

  const input = target.closest('input[type="checkbox"], input[type="radio"], [role="switch"]');
  if (input instanceof HTMLElement && !input.hasAttribute('disabled')) {
    return { kind: 'toggle', el: input };
  }

  const card = target.closest('[data-sound="card"]');
  if (card instanceof HTMLElement) {
    return { kind: 'card', el: card };
  }

  const btn = target.closest('button, a[href], [role="button"], [role="tab"]');
  if (btn instanceof HTMLElement && !btn.hasAttribute('disabled')) {
    if (btn.classList.contains('panel-surface')) {
      return { kind: 'card', el: btn };
    }
    return { kind: 'button', el: btn };
  }

  const panel = target.closest('.panel-surface');
  if (panel instanceof HTMLElement) {
    return { kind: 'card', el: panel };
  }

  return { kind: null, el: null };
}

function countOpenModals(): number {
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  let count = 0;
  for (const el of dialogs) {
    if (el.getAttribute('aria-label') === 'TRAFFIQ AI Introduction') continue;
    count++;
  }
  return count;
}

export function SoundProvider({
  enabled,
  onChangeEnabled,
  volume = 0.85,
  onChangeVolume,
  sirensEnabled = true,
  onChangeSirensEnabled,
  musicEnabled = true,
  onChangeMusicEnabled,
  musicVolume = 0.45,
  onChangeMusicVolume,
  musicTheme = 'horizon',
  onChangeMusicTheme,
  children,
}: SoundProviderProps) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const musicEnabledRef = useRef(musicEnabled);
  musicEnabledRef.current = musicEnabled;
  const [musicSuppressed, setMusicSuppressedState] = useState(false);

  useEffect(() => {
    soundEngine.setEnabled(enabled);
    musicEngine.setEnabled(enabled && musicEnabled);
  }, [enabled, musicEnabled]);

  useEffect(() => {
    soundEngine.setVolume(volume);
    musicEngine.setMasterVolume(volume);
  }, [volume]);

  useEffect(() => {
    soundEngine.setSirensEnabled(sirensEnabled);
  }, [sirensEnabled]);

  useEffect(() => {
    musicEngine.setMusicVolume(musicVolume);
  }, [musicVolume]);

  useEffect(() => {
    musicEngine.setTheme(musicTheme);
  }, [musicTheme]);

  // Global unlock + delegated subtle UI sounds (NO hover sounds, non-blocking).
  useEffect(() => {
    let prevModalCount = countOpenModals();
    let unlockedOnce = false;

    const unlockAudio = () => {
      if (unlockedOnce) return;
      unlockedOnce = true;
      soundEngine.unlock();
      musicEngine.unlock();
    };

    const handleClick = (e: MouseEvent) => {
      unlockAudio();
      if (!enabledRef.current) return;
      const { kind, el } = getInteractiveTarget(e.target);
      if (!el || !kind) return;

      const explicitSound = el.getAttribute('data-sound');
      if (explicitSound === 'hover-only') {
        return;
      }
      if (explicitSound && explicitSound !== 'none' && explicitSound !== 'card') {
        soundEngine.play(explicitSound as SoundEffectId);
        return;
      }

      if (kind === 'toggle') {
        const checked =
          el instanceof HTMLInputElement
            ? el.checked
            : el.getAttribute('aria-checked') === 'true';
        soundEngine.play(checked ? 'toggleOn' : 'toggleOff');
        return;
      }

      if (kind === 'card') {
        soundEngine.play('card');
        return;
      }

      const label = (el.textContent ?? '').trim();
      if (label.length > 0 && label.length < 48 && AI_ACTION_PATTERN.test(label)) {
        soundEngine.play('aiProcess');
        return;
      }

      soundEngine.play('click');
    };

    const handleSubmit = (e: SubmitEvent) => {
      unlockAudio();
      if (!enabledRef.current) return;
      if (isOptedOut(e.target instanceof Element ? e.target : null)) return;
      soundEngine.play('submit');
    };

    const handleChange = (e: Event) => {
      unlockAudio();
      if (!enabledRef.current) return;
      const target = e.target;
      if (!(target instanceof HTMLSelectElement)) return;
      if (target.disabled || isOptedOut(target)) return;
      soundEngine.play('select');
    };

    const handleInput = (e: Event) => {
      unlockAudio();
      if (!enabledRef.current) return;
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || target.type !== 'range') return;
      if (target.disabled || isOptedOut(target)) return;
      soundEngine.play('sliderTick');
    };

    const observer = new MutationObserver(() => {
      const nextCount = countOpenModals();
      if (enabledRef.current && nextCount !== prevModalCount) {
        soundEngine.play(nextCount > prevModalCount ? 'modalOpen' : 'modalClose');
      }
      prevModalCount = nextCount;
    });

    document.addEventListener('pointerdown', unlockAudio, { passive: true, capture: true });
    document.addEventListener('touchstart', unlockAudio, { passive: true, capture: true });
    document.addEventListener('keydown', unlockAudio, { passive: true, capture: true });
    document.addEventListener('click', handleClick, { passive: true });
    document.addEventListener('submit', handleSubmit, { passive: true });
    document.addEventListener('change', handleChange, { passive: true });
    document.addEventListener('input', handleInput, { passive: true });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      document.removeEventListener('pointerdown', unlockAudio, { capture: true });
      document.removeEventListener('touchstart', unlockAudio, { capture: true });
      document.removeEventListener('keydown', unlockAudio, { capture: true });
      document.removeEventListener('click', handleClick);
      document.removeEventListener('submit', handleSubmit);
      document.removeEventListener('change', handleChange);
      document.removeEventListener('input', handleInput);
      observer.disconnect();
    };
  }, []);

  const setEnabled = useCallback(
    (next: boolean) => {
      soundEngine.setEnabled(next);
      musicEngine.setEnabled(next && musicEnabledRef.current);
      onChangeEnabled(next);
      if (next) {
        soundEngine.unlock();
        musicEngine.unlock();
        soundEngine.play('toggleOn', { force: true });
      }
    },
    [onChangeEnabled],
  );

  const toggleEnabled = useCallback(() => {
    setEnabled(!enabledRef.current);
  }, [setEnabled]);

  const setVolume = useCallback(
    (next: number) => {
      const clamped = Number.isFinite(next) ? Math.max(0, Math.min(1.5, next)) : 1.0;
      soundEngine.setVolume(clamped);
      musicEngine.setMasterVolume(clamped);
      onChangeVolume?.(clamped);
      if (clamped > 0 && !enabledRef.current) {
        soundEngine.setEnabled(true);
        musicEngine.setEnabled(musicEnabledRef.current);
        onChangeEnabled(true);
      }
    },
    [onChangeEnabled, onChangeVolume],
  );

  const setSirensEnabled = useCallback(
    (next: boolean) => {
      soundEngine.setSirensEnabled(next);
      onChangeSirensEnabled?.(next);
    },
    [onChangeSirensEnabled],
  );

  const setMusicEnabled = useCallback(
    (next: boolean) => {
      musicEnabledRef.current = next;
      musicEngine.setEnabled(enabledRef.current && next);
      onChangeMusicEnabled?.(next);
      if (next && enabledRef.current) {
        musicEngine.unlock();
      }
    },
    [onChangeMusicEnabled],
  );

  const setMusicVolume = useCallback(
    (next: number) => {
      const clamped = Number.isFinite(next) ? Math.max(0, Math.min(1.5, next)) : 0.65;
      musicEngine.setMusicVolume(clamped);
      onChangeMusicVolume?.(clamped);
      if (clamped > 0 && !musicEnabledRef.current) {
        musicEnabledRef.current = true;
        musicEngine.setEnabled(enabledRef.current);
        onChangeMusicEnabled?.(true);
      }
    },
    [onChangeMusicEnabled, onChangeMusicVolume],
  );

  const setMusicTheme = useCallback(
    (next: MusicThemeId) => {
      musicEngine.setTheme(next);
      onChangeMusicTheme?.(next);
    },
    [onChangeMusicTheme],
  );

  const setMusicSuppressed = useCallback((next: boolean) => {
    setMusicSuppressedState(next);
    musicEngine.setSuppressed(next);
  }, []);

  const playEntranceTheme = useCallback((force = false) => {
    musicEngine.playEntranceTheme(force);
  }, []);

  const play = useCallback(
    (id: SoundEffectId, opts?: { force?: boolean; pan?: number; gainScale?: number }) => {
      soundEngine.play(id, opts);
    },
    [],
  );

  const value = useMemo<SoundContextValue>(
    () => ({
      enabled,
      setEnabled,
      toggleEnabled,
      volume,
      setVolume,
      sirensEnabled,
      setSirensEnabled,
      musicEnabled,
      setMusicEnabled,
      musicVolume,
      setMusicVolume,
      musicTheme,
      setMusicTheme,
      musicSuppressed,
      setMusicSuppressed,
      playEntranceTheme,
      play,
    }),
    [
      enabled,
      setEnabled,
      toggleEnabled,
      volume,
      setVolume,
      sirensEnabled,
      setSirensEnabled,
      musicEnabled,
      setMusicEnabled,
      musicVolume,
      setMusicVolume,
      musicTheme,
      setMusicTheme,
      musicSuppressed,
      setMusicSuppressed,
      playEntranceTheme,
      play,
    ],
  );

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

export function useSound() {
  return useContext(SoundContext);
}
