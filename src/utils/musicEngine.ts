/**
 * Generative ambient smart-city soundtrack engine for TRAFFIQ AI.
 * Synthesizes a subtle, warm, futuristic D-major-9 / B-minor-11 soundscape
 * strictly via Web Audio API so zero external audio files can 404 offline.
 *
 * Key behavior:
 * - Plays softly during the entrance & all dashboard views once unlocked.
 * - Immediately fades out and halts scheduling when entering 3D Simulation
 *   (setSuppressed(true)) so traffic horns, road hush, and emergency sirens
 *   have complete sonic clarity.
 * - Respects global mute, independent music toggle, and both master & music
 *   volume sliders.
 */

interface AudioWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface ChordDef {
  root: number;
  pad: number[];
  arp: number[];
}

// Warm, optimistic, futuristic smart-city progression (Dmaj9 -> Bm11 -> Gmaj9 -> Asus4/A)
const PROGRESSION: ChordDef[] = [
  {
    root: 73.42, // D2
    pad: [146.83, 220.0, 277.18, 329.63, 369.99], // D3 A3 C#4 E4 F#4
    arp: [440.0, 554.37, 659.25, 739.99, 659.25, 554.37],
  },
  {
    root: 61.74, // B1
    pad: [123.47, 185.0, 220.0, 293.66, 329.63], // B2 F#3 A3 D4 E4
    arp: [369.99, 440.0, 587.33, 659.25, 587.33, 493.88],
  },
  {
    root: 49.0, // G1
    pad: [98.0, 146.83, 185.0, 220.0, 293.66], // G2 D3 F#3 A3 D4
    arp: [369.99, 440.0, 587.33, 493.88, 440.0, 369.99],
  },
  {
    root: 55.0, // A1
    pad: [110.0, 164.81, 220.0, 246.94, 329.63], // A2 E3 A3 B3 E4
    arp: [329.63, 440.0, 493.88, 659.25, 554.37, 440.0],
  },
];

const CHORD_DURATION_MS = 5600;
const BASE_MUSIC_LEVEL = 0.24;

class MusicEngine {
  private ctx: AudioContext | null = null;
  private busGain: GainNode | null = null;
  private padBus: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private lfoOsc: OscillatorNode | null = null;

  private unlocked = false;
  private enabled = true; // global soundEnabled && musicEnabled
  private suppressed = false; // true while inside 3D Simulation
  private masterVolume = 0.85;
  private musicVolume = 0.45;

  private playing = false;
  private chordIndex = 0;
  private arpStep = 0;
  private chordTimer: number | null = null;
  private arpTimer: number | null = null;
  private stopFadeTimer: number | null = null;
  private activePadStops: Array<() => void> = [];
  private entrancePlayedAt = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const w = window as AudioWindow;
    const Ctx = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctx) return null;

    try {
      const ctx = new Ctx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-18, ctx.currentTime);
      compressor.knee.setValueAtTime(20, ctx.currentTime);
      compressor.ratio.setValueAtTime(3, ctx.currentTime);
      compressor.attack.setValueAtTime(0.015, ctx.currentTime);
      compressor.release.setValueAtTime(0.24, ctx.currentTime);

      const busGain = ctx.createGain();
      busGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      // Warm low-pass filter slowly modulated by an LFO for breathing ambient texture
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.setValueAtTime(920, ctx.currentTime);
      padFilter.Q.setValueAtTime(0.7, ctx.currentTime);

      const lfoOsc = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfoOsc.type = 'sine';
      lfoOsc.frequency.setValueAtTime(0.09, ctx.currentTime);
      lfoGain.gain.setValueAtTime(310, ctx.currentTime);
      lfoOsc.connect(lfoGain);
      lfoGain.connect(padFilter.frequency);
      lfoOsc.start(ctx.currentTime);

      const padBus = ctx.createGain();
      padBus.gain.setValueAtTime(0.58, ctx.currentTime);
      padBus.connect(padFilter);
      padFilter.connect(busGain);

      // Soft stereo-feel ambient feedback delay for crystalline arpeggios & entrance motif
      const delayL = ctx.createDelay(1.2);
      const delayR = ctx.createDelay(1.2);
      delayL.delayTime.setValueAtTime(0.42, ctx.currentTime);
      delayR.delayTime.setValueAtTime(0.63, ctx.currentTime);

      const fbL = ctx.createGain();
      const fbR = ctx.createGain();
      fbL.gain.setValueAtTime(0.32, ctx.currentTime);
      fbR.gain.setValueAtTime(0.28, ctx.currentTime);

      const wetFilter = ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.setValueAtTime(2200, ctx.currentTime);

      const delaySend = ctx.createGain();
      delaySend.gain.setValueAtTime(0.52, ctx.currentTime);

      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.38, ctx.currentTime);

      delaySend.connect(delayL);
      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);
      delayL.connect(wetFilter);
      delayR.connect(wetFilter);
      wetFilter.connect(wetGain);
      wetGain.connect(busGain);

      busGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.busGain = busGain;
      this.padBus = padBus;
      this.padFilter = padFilter;
      this.delaySend = delaySend;
      this.lfoOsc = lfoOsc;
      return ctx;
    } catch {
      return null;
    }
  }

  private getTargetGain(): number {
    return Math.max(0.0001, BASE_MUSIC_LEVEL * this.masterVolume * this.musicVolume);
  }

  private syncVolume(fadeTc = 0.08) {
    if (!this.ctx || !this.busGain) return;
    const target = this.playing && this.enabled && !this.suppressed ? this.getTargetGain() : 0.0001;
    try {
      this.busGain.gain.setTargetAtTime(target, this.ctx.currentTime, fadeTc);
    } catch {
      // ignore teardown errors
    }
  }

  private clearTimers() {
    if (this.chordTimer !== null) {
      window.clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.arpTimer !== null) {
      window.clearTimeout(this.arpTimer);
      this.arpTimer = null;
    }
    if (this.stopFadeTimer !== null) {
      window.clearTimeout(this.stopFadeTimer);
      this.stopFadeTimer = null;
    }
  }

  private releaseActivePads() {
    const stops = this.activePadStops;
    this.activePadStops = [];
    for (const fn of stops) {
      try {
        fn();
      } catch {
        // already stopped
      }
    }
  }

  private triggerChord(chord: ChordDef) {
    const ctx = this.ctx;
    const padBus = this.padBus;
    if (!ctx || !padBus || !this.playing) return;

    const now = ctx.currentTime;
    const durSec = CHORD_DURATION_MS / 1000 + 1.8;

    // Warm sub bass root note
    const subOsc = ctx.createOscillator();
    const subEnv = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(chord.root, now);
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(0.24, now + 0.8);
    subEnv.gain.setTargetAtTime(0.18, now + 1.4, 0.9);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
    subOsc.connect(subEnv);
    subEnv.connect(padBus);
    subOsc.start(now);
    subOsc.stop(now + durSec + 0.08);
    this.activePadStops.push(() => {
      subOsc.stop();
      subOsc.disconnect();
      subEnv.disconnect();
    });

    // Soft detuned futuristic pad stack
    const perNote = 0.085 / Math.sqrt(chord.pad.length);
    for (let i = 0; i < chord.pad.length; i++) {
      const freq = chord.pad[i];
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const env = ctx.createGain();

      o1.type = 'triangle';
      o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq, now);
      o2.frequency.setValueAtTime(freq, now);
      o1.detune.setValueAtTime(-5 + (i % 3) * 2, now);
      o2.detune.setValueAtTime(6 - (i % 2) * 3, now);

      const sawTrim = ctx.createGain();
      sawTrim.gain.setValueAtTime(0.22, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(perNote, now + 1.4);
      env.gain.setTargetAtTime(perNote * 0.72, now + 2.4, 1.1);
      env.gain.exponentialRampToValueAtTime(0.0001, now + durSec);

      o1.connect(env);
      o2.connect(sawTrim);
      sawTrim.connect(env);
      env.connect(padBus);

      o1.start(now);
      o2.start(now);
      o1.stop(now + durSec + 0.1);
      o2.stop(now + durSec + 0.1);

      this.activePadStops.push(() => {
        o1.stop();
        o2.stop();
        o1.disconnect();
        o2.disconnect();
        sawTrim.disconnect();
        env.disconnect();
      });
    }

    // Keep list bounded
    if (this.activePadStops.length > 24) {
      this.activePadStops = this.activePadStops.slice(-16);
    }
  }

  private triggerPluck(freq: number, gainLevel = 0.055) {
    const ctx = this.ctx;
    const bus = this.busGain;
    const delaySend = this.delaySend;
    if (!ctx || !bus || !this.playing) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'sine';
    overtone.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    overtone.frequency.setValueAtTime(freq * 2, now);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.14, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, now);
    filter.frequency.exponentialRampToValueAtTime(680, now + 1.4);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainLevel, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);

    osc.connect(filter);
    overtone.connect(overGain);
    overGain.connect(filter);
    filter.connect(env);
    env.connect(bus);
    if (delaySend) env.connect(delaySend);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 1.65);
    overtone.stop(now + 1.65);
  }

  private scheduleNextChord = () => {
    if (!this.playing || !this.enabled || this.suppressed) return;
    const chord = PROGRESSION[this.chordIndex % PROGRESSION.length];
    this.chordIndex = (this.chordIndex + 1) % PROGRESSION.length;
    this.triggerChord(chord);
    this.chordTimer = window.setTimeout(this.scheduleNextChord, CHORD_DURATION_MS);
  };

  private scheduleNextArp = () => {
    if (!this.playing || !this.enabled || this.suppressed) return;
    const chord = PROGRESSION[(this.chordIndex + PROGRESSION.length - 1) % PROGRESSION.length];
    // Sparse, breathing intervals so the soundtrack feels serene & premium
    if (this.arpStep % 8 !== 3 && this.arpStep % 8 !== 7) {
      const note = chord.arp[this.arpStep % chord.arp.length];
      this.triggerPluck(note, this.arpStep % 4 === 0 ? 0.062 : 0.038);
    }
    this.arpStep++;
    const nextMs = this.arpStep % 2 === 0 ? 940 : 680;
    this.arpTimer = window.setTimeout(this.scheduleNextArp, nextMs);
  };

  public unlock() {
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
    this.syncPlayback();
  }

  public setEnabled(next: boolean) {
    this.enabled = next;
    this.syncPlayback();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Immediately fades out and shuts down music when entering 3D Simulation
   * (`suppressed = true`), and gently resumes when leaving (`suppressed = false`).
   */
  public setSuppressed(suppressed: boolean) {
    if (this.suppressed === suppressed) return;
    this.suppressed = suppressed;
    this.syncPlayback();
  }

  public isSuppressed(): boolean {
    return this.suppressed;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public setMasterVolume(next: number) {
    this.masterVolume = Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : 0.85;
    this.syncVolume(0.05);
  }

  public setMusicVolume(next: number) {
    this.musicVolume = Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : 0.45;
    this.syncVolume(0.05);
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  private syncPlayback() {
    const want = this.unlocked && this.enabled && !this.suppressed;
    if (want) {
      if (this.stopFadeTimer !== null) {
        window.clearTimeout(this.stopFadeTimer);
        this.stopFadeTimer = null;
      }
      if (!this.playing) {
        this.start();
      } else {
        this.syncVolume(0.28);
      }
    } else if (this.playing) {
      this.stop(this.suppressed ? 0.14 : 0.1);
    }
  }

  private start() {
    const ctx = this.ensureContext();
    if (!ctx || !this.busGain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
    this.clearTimers();
    this.playing = true;
    const now = ctx.currentTime;
    try {
      this.busGain.gain.cancelScheduledValues(now);
      this.busGain.gain.setValueAtTime(Math.max(0.0001, this.busGain.gain.value), now);
      this.busGain.gain.setTargetAtTime(this.getTargetGain(), now, 0.36);
    } catch {
      // ignore gain init error
    }
    this.scheduleNextChord();
    this.arpTimer = window.setTimeout(this.scheduleNextArp, 820);
  }

  private stop(fadeTc = 0.14) {
    this.playing = false;
    if (this.chordTimer !== null) {
      window.clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.arpTimer !== null) {
      window.clearTimeout(this.arpTimer);
      this.arpTimer = null;
    }
    if (this.ctx && this.busGain) {
      try {
        const now = this.ctx.currentTime;
        this.busGain.gain.cancelScheduledValues(now);
        this.busGain.gain.setTargetAtTime(0.0001, now, fadeTc);
      } catch {
        // ignore teardown errors
      }
    }
    // Release lingering pad voices cleanly right after the fade-out finishes
    if (this.stopFadeTimer !== null) {
      window.clearTimeout(this.stopFadeTimer);
    }
    this.stopFadeTimer = window.setTimeout(() => {
      this.stopFadeTimer = null;
      if (!this.playing) {
        this.releaseActivePads();
      }
    }, Math.round(fadeTc * 4500));
  }

  /**
   * Lush rising 4-note harmonic entrance theme for the TRAFFIQ AI opening sequence.
   * Respects mute & 3D suppression (pass force=true only for manual Settings preview).
   */
  public playEntranceTheme(force = false) {
    if (!force && (!this.enabled || this.suppressed)) return;
    const nowMs = Date.now();
    if (!force && nowMs - this.entrancePlayedAt < 3500) return;
    this.entrancePlayedAt = nowMs;

    this.unlocked = true;
    const ctx = this.ensureContext();
    if (!ctx || !this.busGain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const peak = Math.max(0.0001, BASE_MUSIC_LEVEL * this.masterVolume * Math.max(0.35, this.musicVolume));

    // Ensure bus is audible during the entrance cue even if ambient bed hasn't started yet
    if (!this.playing) {
      try {
        this.busGain.gain.cancelScheduledValues(now);
        this.busGain.gain.setValueAtTime(Math.max(0.0001, this.busGain.gain.value), now);
        this.busGain.gain.setTargetAtTime(peak, now, 0.14);
      } catch {
        // ignore
      }
    }

    // Airy low-to-high Dmaj9 arrival chord swell
    const swellFreqs = [146.83, 220.0, 277.18, 369.99, 554.37];
    const dest = this.padBus ?? this.busGain;
    for (let i = 0; i < swellFreqs.length; i++) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(swellFreqs[i], now + i * 0.045);
      osc.detune.setValueAtTime(i % 2 === 0 ? -4 : 5, now);

      env.gain.setValueAtTime(0.0001, now + i * 0.045);
      env.gain.linearRampToValueAtTime(0.11 / Math.sqrt(swellFreqs.length), now + 0.55 + i * 0.06);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);

      osc.connect(env);
      env.connect(dest);
      osc.start(now + i * 0.045);
      osc.stop(now + 3.5);
    }

    // Signature ascending 4-note crystalline smart-city chime (D5 - F#5 - A5 - E6)
    const chimeNotes = [587.33, 739.99, 880.0, 1318.51];
    chimeNotes.forEach((freq, idx) => {
      const t0 = now + 0.18 + idx * 0.22;
      const osc = ctx.createOscillator();
      const over = ctx.createOscillator();
      const env = ctx.createGain();
      const overGain = ctx.createGain();

      osc.type = 'sine';
      over.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      over.frequency.setValueAtTime(freq * 2, t0);
      overGain.gain.setValueAtTime(0.12, t0);

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(idx === chimeNotes.length - 1 ? 0.12 : 0.09, t0 + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + (idx === chimeNotes.length - 1 ? 2.1 : 1.15));

      osc.connect(env);
      over.connect(overGain);
      overGain.connect(env);
      env.connect(this.busGain!);
      if (this.delaySend) env.connect(this.delaySend);

      osc.start(t0);
      over.start(t0);
      osc.stop(t0 + 2.2);
      over.stop(t0 + 2.2);
    });

    // If ambient music should keep playing after the entrance cue, ensure loop starts smoothly
    if (!force && this.enabled && !this.suppressed && !this.playing) {
      this.start();
    }
  }
}

export const musicEngine = new MusicEngine();
