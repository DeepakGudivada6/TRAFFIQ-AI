export type SoundEffectId =
  | 'click'
  | 'nav'
  | 'aiProcess'
  | 'success'
  | 'error'
  | 'toggleOn'
  | 'toggleOff'
  | 'card'
  | 'modalOpen'
  | 'modalClose'
  | 'submit'
  | 'select'
  | 'sliderTick'
  | 'pedWalk'
  | 'carHorn'
  | 'autoHorn'
  | 'busHorn'
  | 'ambulanceSiren'
  | 'policeSiren'
  | 'fireSiren'
  | 'sirenChirp'
  | 'signalChime'
  | 'emergencyDispatch'
  | 'laneBlockAlert';

const COOLDOWN_MS: Record<SoundEffectId, number> = {
  click: 85,
  nav: 160,
  aiProcess: 900,
  success: 260,
  error: 320,
  toggleOn: 85,
  toggleOff: 85,
  card: 120,
  modalOpen: 200,
  modalClose: 200,
  submit: 240,
  select: 80,
  sliderTick: 75,
  pedWalk: 4500,
  carHorn: 4800,
  autoHorn: 4200,
  busHorn: 6500,
  ambulanceSiren: 5800,
  policeSiren: 5200,
  fireSiren: 6800,
  sirenChirp: 5400,
  signalChime: 900,
  emergencyDispatch: 1400,
  laneBlockAlert: 1000,
};

export function emergencyCategorySound(
  category?: 'Ambulance' | 'Police' | 'Fire and Rescue',
): SoundEffectId {
  if (category === 'Police') return 'policeSiren';
  if (category === 'Fire and Rescue') return 'fireSiren';
  return 'ambulanceSiren';
}

const MAX_CONCURRENT_VOICES = 6;
const BASE_MASTER_VOLUME = 0.62;

/**
 * Generates a short, warm procedural outdoor urban impulse response for ConvolverNode
 * so sirens, horns, and chimes gain subtle spatial depth with zero external assets.
 */
function createUrbanImpulseBuffer(ctx: BaseAudioContext, durationSec = 0.58): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(128, Math.floor(rate * durationSec));
  const buf = ctx.createBuffer(2, length, rate);
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return ((seed - 1) / 2147483646) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, 2.8);
      // Softly darken tail for natural air absorption
      const raw = rand();
      lp = lp * 0.62 + raw * 0.38;
      data[i] = lp * env * 0.42;
    }
    // Add subtle early outdoor facade reflections
    const earlyMs = ch === 0 ? [0.022, 0.056, 0.118] : [0.031, 0.072, 0.136];
    earlyMs.forEach((sec, idx) => {
      const pos = Math.floor(sec * rate);
      if (pos < length) {
        data[pos] += (idx === 0 ? 0.38 : 0.22 / idx) * (ch === 0 ? 1 : -0.92);
      }
    });
  }
  return buf;
}

interface AudioWindow extends Window {
  AudioContext?: typeof AudioContext;
  OfflineAudioContext?: typeof OfflineAudioContext;
  webkitAudioContext?: typeof AudioContext;
  webkitOfflineAudioContext?: typeof OfflineAudioContext;
}

function createToneEnvelope(
  ctx: BaseAudioContext,
  dest: AudioNode,
  opts: {
    type?: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    gain: number;
    attack?: number;
    filterFreq?: number;
    filterQ?: number;
    filterType?: BiquadFilterType;
  },
) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.startFreq, opts.startTime);
  if (opts.endFreq !== undefined && opts.endFreq !== opts.startFreq) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, opts.endFreq),
      opts.startTime + opts.duration,
    );
  }

  const attack = Math.min(opts.attack ?? 0.01, opts.duration * 0.42);
  env.gain.setValueAtTime(0.0001, opts.startTime);
  env.gain.linearRampToValueAtTime(opts.gain, opts.startTime + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

  if (opts.filterFreq) {
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? 'lowpass';
    filter.frequency.setValueAtTime(opts.filterFreq, opts.startTime);
    if (opts.filterQ !== undefined) filter.Q.setValueAtTime(opts.filterQ, opts.startTime);
    osc.connect(filter);
    filter.connect(env);
  } else {
    osc.connect(env);
  }

  env.connect(dest);
  osc.start(opts.startTime);
  osc.stop(opts.startTime + opts.duration + 0.02);
}

const HORN_SAT_CURVES = new Map<number, Float32Array<ArrayBuffer>>();
function getHornSaturationCurve(drive = 2.4): Float32Array<ArrayBuffer> {
  const key = Math.round(drive * 100);
  const existing = HORN_SAT_CURVES.get(key);
  if (existing) return existing;
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  HORN_SAT_CURVES.set(key, curve);
  return curve;
}

/**
 * Adds subtle outdoor city reflections (2 short building slapback echoes + damped high rolloff)
 * so sirens and horns sound genuinely outdoors across a city road rather than dry synth tones.
 */
function createOutdoorHornBus(
  ctx: BaseAudioContext,
  dest: AudioNode,
  opts: {
    startTime: number;
    formantHz: number;
    formantQ: number;
    lowpassHz: number;
    echoMix?: number;
    drive?: number;
  },
): AudioNode {
  const input = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  shaper.curve = getHornSaturationCurve(opts.drive ?? 2.2);
  shaper.oversample = '2x';

  // Compression-driver PA horn midrange formant resonance
  const formant = ctx.createBiquadFilter();
  formant.type = 'peaking';
  formant.frequency.setValueAtTime(opts.formantHz, opts.startTime);
  formant.Q.setValueAtTime(opts.formantQ, opts.startTime);
  formant.gain.setValueAtTime(5.5, opts.startTime);

  // Remove harsh digital top-end while preserving realistic outdoor projection
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(160, opts.startTime);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(opts.lowpassHz, opts.startTime);
  lp.Q.setValueAtTime(0.8, opts.startTime);

  input.connect(shaper);
  shaper.connect(hp);
  hp.connect(formant);
  formant.connect(lp);
  lp.connect(dest);

  const echoMix = opts.echoMix ?? 0.22;
  if (echoMix > 0.01) {
    // Two soft urban facade reflections (68ms near curb/building, 152ms opposite block)
    const taps: [number, number, number][] = [
      [0.068, echoMix * 0.72, 1650],
      [0.152, echoMix * 0.38, 1200],
    ];
    for (const [delaySec, gainVal, tapLpHz] of taps) {
      const delay = ctx.createDelay(0.4);
      delay.delayTime.setValueAtTime(delaySec, opts.startTime);
      const tapLp = ctx.createBiquadFilter();
      tapLp.type = 'lowpass';
      tapLp.frequency.setValueAtTime(tapLpHz, opts.startTime);
      const tapGain = ctx.createGain();
      tapGain.gain.setValueAtTime(gainVal, opts.startTime);

      lp.connect(delay);
      delay.connect(tapLp);
      tapLp.connect(tapGain);
      tapGain.connect(dest);
    }
  }

  return input;
}

/** Tiny burst of filtered air noise for authentic pneumatic truck/bus/fire-engine air-horn attack */
function scheduleAirPuff(
  ctx: BaseAudioContext,
  dest: AudioNode,
  startTime: number,
  duration: number,
  centerHz: number,
  gain: number,
) {
  const len = Math.max(64, Math.ceil(ctx.sampleRate * duration));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 1973;
  for (let i = 0; i < len; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = ((seed - 1) / 2147483646) * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(centerHz, startTime);
  bp.Q.setValueAtTime(1.4, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain, startTime + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(bp);
  bp.connect(env);
  env.connect(dest);
  src.start(startTime);
  src.stop(startTime + duration + 0.01);
}

/** Realistic dual-diaphragm automotive or twin-trumpet pneumatic horn pulse */
function scheduleHornPulse(
  ctx: BaseAudioContext,
  dest: AudioNode,
  freqA: number,
  freqB: number,
  startTime: number,
  duration: number,
  gain: number,
  cutoffHz: number,
  opts?: { airAttack?: boolean; detuneCents?: number; echoMix?: number },
) {
  const bus = createOutdoorHornBus(ctx, dest, {
    startTime,
    formantHz: (freqA + freqB) * 1.45,
    formantQ: 1.8,
    lowpassHz: cutoffHz,
    echoMix: opts?.echoMix ?? 0.18,
    drive: 2.3,
  });

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain, startTime + 0.016);
  env.gain.setValueAtTime(gain * 0.94, startTime + Math.max(0.024, duration - 0.032));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  env.connect(bus);

  const freqs = [freqA, freqB];
  for (let i = 0; i < freqs.length; i++) {
    const f = freqs[i];
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    // Slight real-world diaphragm startup pitch snap & natural detune beating
    osc.frequency.setValueAtTime(f * 0.985, startTime);
    osc.frequency.exponentialRampToValueAtTime(f, startTime + 0.022);
    osc.detune.setValueAtTime((i === 0 ? -1 : 1) * (opts?.detuneCents ?? 4), startTime);

    const g = ctx.createGain();
    g.gain.setValueAtTime(i === 0 ? 0.56 : 0.48, startTime);
    osc.connect(g);
    g.connect(env);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  if (opts?.airAttack) {
    scheduleAirPuff(ctx, bus, startTime, 0.075, cutoffHz * 0.85, gain * 0.28);
  }
}

function scheduleSound(ctx: BaseAudioContext, dest: AudioNode, id: SoundEffectId, t = 0) {
  switch (id) {
    case 'click':
      // Soft studio wood-glass tap (warm, gentle, zero harsh click even at 150%)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 494,
        endFreq: 370,
        startTime: t,
        duration: 0.072,
        gain: 0.2,
        attack: 0.008,
        filterFreq: 1380,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 988,
        endFreq: 740,
        startTime: t,
        duration: 0.045,
        gain: 0.042,
        attack: 0.006,
        filterFreq: 1550,
      });
      break;

    case 'nav':
      // Silky airy rising fifth transition (G4 -> D5 warm shimmer)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 392,
        endFreq: 523.25,
        startTime: t,
        duration: 0.18,
        gain: 0.17,
        attack: 0.026,
        filterFreq: 1450,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 587.33,
        endFreq: 783.99,
        startTime: t + 0.032,
        duration: 0.16,
        gain: 0.06,
        attack: 0.028,
        filterFreq: 1620,
      });
      break;

    case 'aiProcess':
      // Calm breathing harmonic chord (D4-A4-E5, velvet pad)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 293.66,
        endFreq: 329.63,
        startTime: t,
        duration: 0.56,
        gain: 0.12,
        attack: 0.13,
        filterFreq: 980,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 440,
        endFreq: 493.88,
        startTime: t + 0.06,
        duration: 0.5,
        gain: 0.085,
        attack: 0.13,
        filterFreq: 1180,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 659.25,
        endFreq: 739.99,
        startTime: t + 0.12,
        duration: 0.42,
        gain: 0.042,
        attack: 0.12,
        filterFreq: 1380,
      });
      break;

    case 'success':
      // Warm acoustic two-note confirmation marimba chime (E5 -> B5)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 659.25,
        startTime: t,
        duration: 0.21,
        gain: 0.18,
        attack: 0.014,
        filterFreq: 1950,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 987.77,
        startTime: t + 0.095,
        duration: 0.3,
        gain: 0.16,
        attack: 0.016,
        filterFreq: 2150,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 1318.5,
        startTime: t + 0.095,
        duration: 0.22,
        gain: 0.04,
        attack: 0.018,
        filterFreq: 2100,
      });
      break;

    case 'error':
      // Warm muted low alert (A3 -> F3, soft, never alarming)
      createToneEnvelope(ctx, dest, {
        type: 'triangle',
        startFreq: 220,
        endFreq: 196,
        startTime: t,
        duration: 0.15,
        gain: 0.2,
        attack: 0.018,
        filterFreq: 460,
      });
      createToneEnvelope(ctx, dest, {
        type: 'triangle',
        startFreq: 174.61,
        endFreq: 155.56,
        startTime: t + 0.115,
        duration: 0.21,
        gain: 0.17,
        attack: 0.018,
        filterFreq: 420,
      });
      break;

    case 'toggleOn':
      // Soft rounded rising tactile chime
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 560,
        endFreq: 880,
        startTime: t,
        duration: 0.068,
        gain: 0.17,
        attack: 0.007,
        filterFreq: 1750,
      });
      break;

    case 'toggleOff':
      // Soft rounded falling tactile settle
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 690,
        endFreq: 430,
        startTime: t,
        duration: 0.068,
        gain: 0.15,
        attack: 0.007,
        filterFreq: 1480,
      });
      break;

    case 'card':
      // Warm rounded marimba-like tap
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 440,
        endFreq: 660,
        startTime: t,
        duration: 0.082,
        gain: 0.15,
        attack: 0.01,
        filterFreq: 1550,
      });
      break;

    case 'modalOpen':
      // Warm ascending velvet swell
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 440,
        endFreq: 659.25,
        startTime: t,
        duration: 0.21,
        gain: 0.15,
        attack: 0.025,
        filterFreq: 1480,
      });
      break;

    case 'modalClose':
      // Warm descending velvet settle
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 659.25,
        endFreq: 440,
        startTime: t,
        duration: 0.19,
        gain: 0.135,
        attack: 0.022,
        filterFreq: 1280,
      });
      break;

    case 'submit':
      // Crisp warm double chime (D5 -> A5)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 587.33,
        startTime: t,
        duration: 0.13,
        gain: 0.17,
        attack: 0.011,
        filterFreq: 1850,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 880,
        startTime: t + 0.075,
        duration: 0.2,
        gain: 0.16,
        attack: 0.012,
        filterFreq: 2050,
      });
      break;

    case 'select':
      // Soft wooden-glass dropdown tick
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 540,
        endFreq: 680,
        startTime: t,
        duration: 0.064,
        gain: 0.135,
        attack: 0.007,
        filterFreq: 1680,
      });
      break;

    case 'sliderTick':
      // Whisper-quiet soft mechanical detent tick
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 760,
        endFreq: 620,
        startTime: t,
        duration: 0.03,
        gain: 0.065,
        attack: 0.005,
        filterFreq: 1500,
      });
      break;

    case 'pedWalk':
      // Gentle urban crosswalk WALK acoustic beacon (soft distant dual chime)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 1046.5,
        startTime: t,
        duration: 0.105,
        gain: 0.07,
        attack: 0.01,
        filterFreq: 1900,
      });
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 1318.5,
        startTime: t + 0.115,
        duration: 0.13,
        gain: 0.06,
        attack: 0.01,
        filterFreq: 2050,
      });
      break;

    case 'carHorn':
      // Authentic dual-diaphragm Indian car double-tap horn (warm F/A shell + outdoor city tail)
      scheduleHornPulse(ctx, dest, 404, 498, t, 0.125, 0.13, 1480, {
        detuneCents: 5,
        echoMix: 0.16,
      });
      scheduleHornPulse(ctx, dest, 404, 498, t + 0.17, 0.185, 0.125, 1420, {
        detuneCents: 5,
        echoMix: 0.2,
      });
      break;

    case 'busHorn':
      // Realistic deep city bus pneumatic twin-trumpet horn with air puff
      scheduleHornPulse(ctx, dest, 233, 294, t, 0.36, 0.155, 1080, {
        airAttack: true,
        detuneCents: 6,
        echoMix: 0.26,
      });
      break;

    case 'ambulanceSiren': {
      // Authentic Indian 108 / modern city ambulance Hi-Lo two-tone PA horn siren
      // Features mechanical relay glide inertia, horn speaker formant, slight brassy saturation,
      // subtle Doppler swell as unit passes, and outdoor urban facade reflections.
      const bus = createOutdoorHornBus(ctx, dest, {
        startTime: t,
        formantHz: 1180,
        formantQ: 1.9,
        lowpassHz: 2150,
        echoMix: 0.28,
        drive: 2.1,
      });

      const seq = [772, 578, 772, 578, 772]; // classic resonant perfect-fourth Hi-Lo
      const step = 0.42;
      const total = seq.length * step;
      const glide = 0.026; // natural driver inertia between notes

      const mainOsc = ctx.createOscillator();
      const detOsc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const detGain = ctx.createGain();
      const subGain = ctx.createGain();
      const masterEnv = ctx.createGain();

      mainOsc.type = 'sawtooth';
      detOsc.type = 'triangle';
      subOsc.type = 'sine';
      detOsc.detune.setValueAtTime(7, t); // natural outdoor acoustic thickening
      detGain.gain.setValueAtTime(0.45, t);
      subGain.gain.setValueAtTime(0.24, t);

      // Gentle Doppler pass-by pitch drift (~-2.5% over duration)
      const drift = (i: number) => 1 - (i / seq.length) * 0.022;
      mainOsc.frequency.setValueAtTime(seq[0] * drift(0), t);
      detOsc.frequency.setValueAtTime(seq[0] * drift(0), t);
      subOsc.frequency.setValueAtTime(seq[0] * 0.5 * drift(0), t);

      for (let i = 1; i < seq.length; i++) {
        const sw = t + i * step;
        const f = seq[i] * drift(i);
        mainOsc.frequency.setValueAtTime(seq[i - 1] * drift(i - 1), sw - glide);
        mainOsc.frequency.exponentialRampToValueAtTime(f, sw + glide);
        detOsc.frequency.setValueAtTime(seq[i - 1] * drift(i - 1), sw - glide);
        detOsc.frequency.exponentialRampToValueAtTime(f, sw + glide);
        subOsc.frequency.setValueAtTime(seq[i - 1] * 0.5 * drift(i - 1), sw - glide);
        subOsc.frequency.exponentialRampToValueAtTime(f * 0.5, sw + glide);
      }

      // Authentic distant-approach -> pass -> recede amplitude envelope
      masterEnv.gain.setValueAtTime(0.0001, t);
      masterEnv.gain.exponentialRampToValueAtTime(0.115, t + 0.12);
      masterEnv.gain.linearRampToValueAtTime(0.165, t + total * 0.42);
      masterEnv.gain.linearRampToValueAtTime(0.12, t + total * 0.78);
      masterEnv.gain.exponentialRampToValueAtTime(0.0001, t + total + 0.04);

      mainOsc.connect(masterEnv);
      detOsc.connect(detGain);
      detGain.connect(masterEnv);
      subOsc.connect(subGain);
      subGain.connect(masterEnv);
      masterEnv.connect(bus);

      mainOsc.start(t);
      detOsc.start(t);
      subOsc.start(t);
      mainOsc.stop(t + total + 0.06);
      detOsc.stop(t + total + 0.06);
      subOsc.stop(t + total + 0.06);
      break;
    }

    case 'policeSiren': {
      // Realistic modern city police SUV: urgent electronic Yelp sweep with PA horn grit,
      // crisp upper harmonic sheen, subtle Doppler swell, and urban street slapback echo.
      const bus = createOutdoorHornBus(ctx, dest, {
        startTime: t,
        formantHz: 1520,
        formantQ: 2.1,
        lowpassHz: 2650,
        echoMix: 0.25,
        drive: 2.4,
      });

      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const harmGain = ctx.createGain();
      const env = ctx.createGain();

      osc.type = 'sawtooth';
      harm.type = 'square';
      harmGain.gain.setValueAtTime(0.18, t);

      // Authentic alternating Yelp cadence (fast sharp rise, slightly curved fall)
      const cycles = 4;
      const cycleSec = 0.39;
      const total = cycles * cycleSec;

      osc.frequency.setValueAtTime(640, t);
      harm.frequency.setValueAtTime(1280, t);

      for (let i = 0; i < cycles; i++) {
        const cStart = t + i * cycleSec;
        const peakAt = cStart + cycleSec * 0.44;
        const endAt = cStart + cycleSec;
        const doppler = 1 - (i / cycles) * 0.03;
        osc.frequency.exponentialRampToValueAtTime(1380 * doppler, peakAt);
        osc.frequency.exponentialRampToValueAtTime(635 * doppler, endAt);
        harm.frequency.exponentialRampToValueAtTime(2070 * doppler, peakAt);
        harm.frequency.exponentialRampToValueAtTime(952 * doppler, endAt);
      }

      // Natural pass-by volume swell
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.105, t + 0.06);
      env.gain.linearRampToValueAtTime(0.155, t + total * 0.38);
      env.gain.linearRampToValueAtTime(0.11, t + total * 0.8);
      env.gain.exponentialRampToValueAtTime(0.0001, t + total + 0.03);

      osc.connect(env);
      harm.connect(harmGain);
      harmGain.connect(env);
      env.connect(bus);

      osc.start(t);
      harm.start(t);
      osc.stop(t + total + 0.06);
      harm.stop(t + total + 0.06);
      break;
    }

    case 'fireSiren': {
      // Heavy Fire Engine: twin-trumpet pneumatic air-horn blast with air transient
      // followed by an unmistakable mechanical Q-siren deep spool-up & wind-down wail!
      scheduleHornPulse(ctx, dest, 192, 242, t, 0.25, 0.165, 960, {
        airAttack: true,
        detuneCents: 7,
        echoMix: 0.3,
      });
      scheduleHornPulse(ctx, dest, 192, 242, t + 0.31, 0.34, 0.175, 990, {
        airAttack: true,
        detuneCents: 7,
        echoMix: 0.32,
      });

      const bus = createOutdoorHornBus(ctx, dest, {
        startTime: t + 0.56,
        formantHz: 860,
        formantQ: 1.7,
        lowpassHz: 1850,
        echoMix: 0.32,
        drive: 2.5,
      });

      const wailStart = t + 0.58;
      const wailDur = 1.92;
      const osc = ctx.createOscillator();
      const fifth = ctx.createOscillator();
      const fifthGain = ctx.createGain();
      const body = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      const env = ctx.createGain();

      // Mechanical Q-siren rotor sound: fundamental + strong octave/sub + tiny harmonic roar
      osc.type = 'sawtooth';
      fifth.type = 'triangle';
      body.type = 'sine';
      fifthGain.gain.setValueAtTime(0.22, wailStart);
      bodyGain.gain.setValueAtTime(0.46, wailStart);

      osc.frequency.setValueAtTime(310, wailStart);
      osc.frequency.exponentialRampToValueAtTime(815, wailStart + 0.86); // heavy motor spool-up
      osc.frequency.exponentialRampToValueAtTime(785, wailStart + 1.02); // crest
      osc.frequency.exponentialRampToValueAtTime(335, wailStart + wailDur); // long coast-down

      fifth.frequency.setValueAtTime(465, wailStart);
      fifth.frequency.exponentialRampToValueAtTime(1222, wailStart + 0.86);
      fifth.frequency.exponentialRampToValueAtTime(1177, wailStart + 1.02);
      fifth.frequency.exponentialRampToValueAtTime(502, wailStart + wailDur);

      body.frequency.setValueAtTime(155, wailStart);
      body.frequency.exponentialRampToValueAtTime(407, wailStart + 0.86);
      body.frequency.exponentialRampToValueAtTime(392, wailStart + 1.02);
      body.frequency.exponentialRampToValueAtTime(167, wailStart + wailDur);

      env.gain.setValueAtTime(0.0001, wailStart);
      env.gain.linearRampToValueAtTime(0.16, wailStart + 0.16);
      env.gain.setValueAtTime(0.155, wailStart + 0.98);
      env.gain.exponentialRampToValueAtTime(0.0001, wailStart + wailDur);

      osc.connect(env);
      fifth.connect(fifthGain);
      fifthGain.connect(env);
      body.connect(bodyGain);
      bodyGain.connect(env);
      env.connect(bus);

      osc.start(wailStart);
      fifth.start(wailStart);
      body.start(wailStart);
      osc.stop(wailStart + wailDur + 0.04);
      fifth.stop(wailStart + wailDur + 0.04);
      body.stop(wailStart + wailDur + 0.04);
      break;
    }

    case 'sirenChirp': {
      scheduleSound(ctx, dest, 'ambulanceSiren', t);
      break;
    }

    case 'autoHorn': {
      // Classic Indian three-wheeler auto-rickshaw high-pitched double-beep horn
      scheduleHornPulse(ctx, dest, 540, 678, t, 0.13, 0.16, 2600, {
        detuneCents: 11,
        echoMix: 0.14,
      });
      scheduleHornPulse(ctx, dest, 548, 686, t + 0.19, 0.15, 0.18, 2700, {
        detuneCents: 9,
        echoMix: 0.16,
      });
      break;
    }

    case 'signalChime': {
      // Clean minimalist smart-city signal phase change chime (G5 -> C6)
      createToneEnvelope(ctx, dest, {
        type: 'sine',
        startFreq: 783.99,
        startTime: t,
        duration: 0.18,
        gain: 0.08,
        attack: 0.008,
      });
      createToneEnvelope(ctx, dest, {
        type: 'triangle',
        startFreq: 1046.5,
        startTime: t + 0.065,
        duration: 0.24,
        gain: 0.055,
        attack: 0.01,
        filterFreq: 2800,
      });
      break;
    }

    case 'emergencyDispatch': {
      // Authoritative yet calm three-note control-room dispatch chime (E5 -> B5 -> E6)
      [659.25, 987.77, 1318.51].forEach((freq, idx) => {
        const start = t + idx * 0.085;
        createToneEnvelope(ctx, dest, {
          type: idx === 2 ? 'sine' : 'triangle',
          startFreq: freq,
          startTime: start,
          duration: idx === 2 ? 0.42 : 0.24,
          gain: idx === 2 ? 0.11 : 0.085,
          attack: 0.008,
          filterFreq: 3400,
        });
      });
      break;
    }

    case 'laneBlockAlert': {
      // Soft double advisory tone for lane closure / diversion
      createToneEnvelope(ctx, dest, {
        type: 'triangle',
        startFreq: 523.25,
        endFreq: 493.88,
        startTime: t,
        duration: 0.15,
        gain: 0.09,
        attack: 0.008,
        filterFreq: 1900,
      });
      createToneEnvelope(ctx, dest, {
        type: 'triangle',
        startFreq: 440.0,
        endFreq: 415.3,
        startTime: t + 0.17,
        duration: 0.2,
        gain: 0.095,
        attack: 0.008,
        filterFreq: 1750,
      });
      break;
    }
  }
}

const SOUND_DURATION_SEC: Record<SoundEffectId, number> = {
  click: 0.11,
  nav: 0.24,
  aiProcess: 0.6,
  success: 0.42,
  error: 0.36,
  toggleOn: 0.1,
  toggleOff: 0.1,
  card: 0.12,
  modalOpen: 0.24,
  modalClose: 0.22,
  submit: 0.3,
  select: 0.09,
  sliderTick: 0.05,
  pedWalk: 0.28,
  carHorn: 0.6,
  autoHorn: 0.42,
  busHorn: 0.64,
  ambulanceSiren: 2.38,
  policeSiren: 1.84,
  fireSiren: 2.78,
  sirenChirp: 2.38,
  signalChime: 0.36,
  emergencyDispatch: 0.64,
  laneBlockAlert: 0.44,
};

const ALL_SOUND_IDS: SoundEffectId[] = Object.keys(SOUND_DURATION_SEC) as SoundEffectId[];

interface AmbientNodes {
  noiseSrc: AudioBufferSourceNode;
  noiseFilter: BiquadFilterNode;
  noiseGain: GainNode;
  engineOsc: OscillatorNode;
  engineFilter: BiquadFilterNode;
  engineGain: GainNode;
  busGain: GainNode;
}

export type SirenLoopCategory = 'ambulance' | 'police' | 'fire';

interface SirenLoopVoice {
  category: SirenLoopCategory;
  busGain: GainNode;
  timerId: number;
  stopNodes: () => void;
  active: boolean;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private buffers = new Map<SoundEffectId, AudioBuffer>();
  private lastPlayedAt = new Map<SoundEffectId, number>();
  private activeById = new Map<SoundEffectId, AudioBufferSourceNode>();
  private activeVoices = new Set<AudioBufferSourceNode>();
  private ambient: AmbientNodes | null = null;
  private ambientTargetActive = false;
  private sirenDesired: Record<SirenLoopCategory, boolean> = {
    ambulance: false,
    police: false,
    fire: false,
  };
  private sirenSimRunning = false;
  private sirenLoops = new Map<SirenLoopCategory, SirenLoopVoice>();
  private preloadPromise: Promise<void> | null = null;
  private enabled = true;
  private volume = 0.85;
  private sirensEnabled = true;
  private unlocked = false;

  public setEnabled(next: boolean) {
    this.enabled = next;
    if (!next) {
      this.stopAll();
      this.updateAmbientGain(0, 0, false);
      this.stopAllEmergencySirens();
    } else if (this.unlocked) {
      this.refreshEmergencySirenLoops();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(next: number) {
    const clamped = Number.isFinite(next) ? Math.max(0, Math.min(1.5, next)) : 1.0;
    this.volume = clamped;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        BASE_MASTER_VOLUME * clamped,
        this.ctx.currentTime,
        0.03,
      );
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setSirensEnabled(next: boolean) {
    this.sirensEnabled = next;
    if (!next) {
      this.stopAllEmergencySirens();
      this.updateAmbientGain(0, 0, false);
    } else if (this.enabled && this.unlocked) {
      this.refreshEmergencySirenLoops();
    }
  }

  public isSirensEnabled(): boolean {
    return this.sirensEnabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const w = window as AudioWindow;
    const Ctx = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctx) return null;
    try {
      const ctx = new Ctx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-9, ctx.currentTime);
      compressor.knee.setValueAtTime(10, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);

      const master = ctx.createGain();
      master.gain.setValueAtTime(BASE_MASTER_VOLUME * this.volume, ctx.currentTime);
      master.connect(compressor);

      // Subtle procedural outdoor reverb send for spatial richness on horns/sirens/chimes
      const reverbSend = ctx.createGain();
      reverbSend.gain.setValueAtTime(0.2, ctx.currentTime);
      try {
        const convolver = ctx.createConvolver();
        convolver.buffer = createUrbanImpulseBuffer(ctx, 0.54);
        const wetFilter = ctx.createBiquadFilter();
        wetFilter.type = 'lowpass';
        wetFilter.frequency.setValueAtTime(2400, ctx.currentTime);
        reverbSend.connect(convolver);
        convolver.connect(wetFilter);
        wetFilter.connect(master);
      } catch {
        // Fallback silently if ConvolverNode is unavailable
      }

      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.reverbSend = reverbSend;
      return ctx;
    } catch {
      return null;
    }
  }

  public unlock() {
    if (typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Autoplay restriction still active; ignore silently.
      });
    }
    this.unlocked = true;
    void this.preload();
    if (this.ambientTargetActive && !this.ambient && this.enabled) {
      this.ensureAmbient();
    }
    if (this.enabled) {
      this.refreshEmergencySirenLoops();
    }
  }

  public preload(): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise;
    if (typeof window === 'undefined') return Promise.resolve();

    const w = window as AudioWindow;
    const OfflineCtx = w.OfflineAudioContext ?? w.webkitOfflineAudioContext;
    if (!OfflineCtx) return Promise.resolve();

    const sampleRate = 44100;
    this.preloadPromise = Promise.all(
      ALL_SOUND_IDS.map(async (id) => {
        try {
          const length = Math.ceil(sampleRate * SOUND_DURATION_SEC[id]);
          const offline = new OfflineCtx(1, length, sampleRate);
          scheduleSound(offline, offline.destination, id, 0.003);
          const rendered = await offline.startRendering();
          this.buffers.set(id, rendered);
        } catch {
          // Graceful fallback to live oscillator scheduling.
        }
      }),
    ).then(() => undefined);

    return this.preloadPromise;
  }

  private ensureAmbient(): AmbientNodes | null {
    if (this.ambient) return this.ambient;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;
    if (ctx.state === 'suspended' && !this.unlocked) return null;

    try {
      // Soft brown-noise road tire hush (looping 3s buffer)
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 2.8;
      }

      const busGain = ctx.createGain();
      busGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      busGain.connect(this.masterGain);

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buf;
      noiseSrc.loop = true;

      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(260, ctx.currentTime);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(busGain);
      noiseSrc.start();

      // Whisper-quiet warm distant engine hum (triangle avoids harsh sawtooth buzz)
      const engineOsc = ctx.createOscillator();
      engineOsc.type = 'triangle';
      engineOsc.frequency.setValueAtTime(54, ctx.currentTime);

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.setValueAtTime(96, ctx.currentTime);

      const engineGain = ctx.createGain();
      engineGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(busGain);
      engineOsc.start();

      this.ambient = {
        noiseSrc,
        noiseFilter,
        noiseGain,
        engineOsc,
        engineFilter,
        engineGain,
        busGain,
      };
      return this.ambient;
    } catch {
      return null;
    }
  }

  private updateAmbientGain(activeVehicles: number, avgSpeedMps: number, running: boolean) {
    if (!this.ambient || !this.ctx) return;
    const now = this.ctx.currentTime;
    const shouldSound =
      this.enabled && this.sirensEnabled && this.ambientTargetActive && running && activeVehicles > 0;
    const densityFactor = Math.min(1, activeVehicles / 32);
    const speedFactor = Math.min(1, Math.max(0.15, avgSpeedMps / 11));

    if (!shouldSound) {
      this.ambient.busGain.gain.setTargetAtTime(0.0001, now, 0.25);
      return;
    }

    this.ambient.busGain.gain.setTargetAtTime(0.58, now, 0.38);
    this.ambient.noiseGain.gain.setTargetAtTime(0.062 * densityFactor, now, 0.45);
    this.ambient.noiseFilter.frequency.setTargetAtTime(210 + 140 * speedFactor, now, 0.5);
    this.ambient.engineGain.gain.setTargetAtTime(0.03 * densityFactor * speedFactor, now, 0.45);
    this.ambient.engineOsc.frequency.setTargetAtTime(48 + 20 * speedFactor, now, 0.5);
  }

  /** Called only while the 3D Traffic Simulation view is mounted. */
  public updateTrafficAmbience(activeVehicles: number, avgSpeedMps: number, running: boolean) {
    this.ambientTargetActive = true;
    if (!this.enabled || !this.unlocked) {
      this.updateAmbientGain(0, 0, false);
      return;
    }
    this.ensureAmbient();
    this.updateAmbientGain(activeVehicles, avgSpeedMps, running);
  }

  /** Smoothly fades out & releases continuous traffic ambience when leaving 3D view. */
  public stopTrafficAmbience() {
    this.ambientTargetActive = false;
    if (!this.ambient || !this.ctx) return;
    const nodes = this.ambient;
    this.ambient = null;
    try {
      const now = this.ctx.currentTime;
      nodes.busGain.gain.setTargetAtTime(0.0001, now, 0.08);
      window.setTimeout(() => {
        try {
          nodes.noiseSrc.stop();
          nodes.engineOsc.stop();
          nodes.noiseSrc.disconnect();
          nodes.engineOsc.disconnect();
          nodes.noiseFilter.disconnect();
          nodes.engineFilter.disconnect();
          nodes.noiseGain.disconnect();
          nodes.engineGain.disconnect();
          nodes.busGain.disconnect();
        } catch {
          // already disposed
        }
      }, 320);
    } catch {
      // ignore teardown errors
    }
  }

  /**
   * Synchronizes continuous looping sirens with the live road state.
   * Each active emergency vehicle category plays its realistic siren nonstop
   * until that vehicle vanishes from the road, pauses, or sound is muted.
   */
  public syncEmergencySirens(
    desired: { ambulance: boolean; police: boolean; fire: boolean },
    running: boolean,
  ) {
    this.sirenDesired.ambulance = desired.ambulance;
    this.sirenDesired.police = desired.police;
    this.sirenDesired.fire = desired.fire;
    this.sirenSimRunning = running;
    this.refreshEmergencySirenLoops();
  }

  public stopAllEmergencySirens() {
    for (const cat of Array.from(this.sirenLoops.keys())) {
      this.stopSirenLoop(cat);
    }
  }

  private refreshEmergencySirenLoops() {
    const categories: SirenLoopCategory[] = ['ambulance', 'police', 'fire'];
    for (const cat of categories) {
      const want =
        this.enabled &&
        this.sirensEnabled &&
        this.unlocked &&
        this.sirenSimRunning &&
        this.sirenDesired[cat];
      if (want) {
        if (!this.sirenLoops.has(cat)) {
          this.startSirenLoop(cat);
        }
      } else if (this.sirenLoops.has(cat)) {
        this.stopSirenLoop(cat);
      }
    }
  }

  private startSirenLoop(category: SirenLoopCategory) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const busGain = ctx.createGain();
    busGain.gain.setValueAtTime(0.0001, now);
    busGain.connect(this.masterGain);

    // Smooth fade-in so sirens never click when an emergency unit enters the road
    busGain.gain.setTargetAtTime(0.85, now, 0.14);

    if (category === 'ambulance') {
      // Seamless continuous Hi-Lo two-tone Indian 108 ambulance PA horn
      const hornBus = createOutdoorHornBus(ctx, busGain, {
        startTime: now,
        formantHz: 1180,
        formantQ: 1.9,
        lowpassHz: 2150,
        echoMix: 0.28,
        drive: 2.1,
      });

      const mainOsc = ctx.createOscillator();
      const detOsc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const detGain = ctx.createGain();
      const subGain = ctx.createGain();
      const outGain = ctx.createGain();

      mainOsc.type = 'sawtooth';
      detOsc.type = 'triangle';
      subOsc.type = 'sine';
      detOsc.detune.setValueAtTime(7, now);
      detGain.gain.setValueAtTime(0.45, now);
      subGain.gain.setValueAtTime(0.24, now);
      outGain.gain.setValueAtTime(0.135, now);

      mainOsc.frequency.setValueAtTime(772, now);
      detOsc.frequency.setValueAtTime(772, now);
      subOsc.frequency.setValueAtTime(386, now);

      mainOsc.connect(outGain);
      detOsc.connect(detGain);
      detGain.connect(outGain);
      subOsc.connect(subGain);
      subGain.connect(outGain);
      outGain.connect(hornBus);

      mainOsc.start(now);
      detOsc.start(now);
      subOsc.start(now);

      let isHigh = true;
      const voice: SirenLoopVoice = {
        category,
        busGain,
        timerId: 0,
        active: true,
        stopNodes: () => {
          try {
            mainOsc.stop();
            detOsc.stop();
            subOsc.stop();
            mainOsc.disconnect();
            detOsc.disconnect();
            subOsc.disconnect();
            detGain.disconnect();
            subGain.disconnect();
            outGain.disconnect();
            busGain.disconnect();
          } catch {
            // already stopped
          }
        },
      };

      const stepMs = 430;
      const glide = 0.028;
      const flipTone = () => {
        if (!voice.active || !this.ctx) return;
        isHigh = !isHigh;
        const target = isHigh ? 772 : 578;
        const t = this.ctx.currentTime;
        mainOsc.frequency.cancelScheduledValues(t);
        detOsc.frequency.cancelScheduledValues(t);
        subOsc.frequency.cancelScheduledValues(t);
        mainOsc.frequency.setValueAtTime(mainOsc.frequency.value, t);
        detOsc.frequency.setValueAtTime(detOsc.frequency.value, t);
        subOsc.frequency.setValueAtTime(subOsc.frequency.value, t);
        mainOsc.frequency.exponentialRampToValueAtTime(target, t + glide);
        detOsc.frequency.exponentialRampToValueAtTime(target, t + glide);
        subOsc.frequency.exponentialRampToValueAtTime(target * 0.5, t + glide);
        voice.timerId = window.setTimeout(flipTone, stepMs);
      };
      voice.timerId = window.setTimeout(flipTone, stepMs);
      this.sirenLoops.set(category, voice);
      return;
    }

    if (category === 'police') {
      // Seamless continuous rapid Yelp patrol sweep driven smoothly by an LFO
      const hornBus = createOutdoorHornBus(ctx, busGain, {
        startTime: now,
        formantHz: 1520,
        formantQ: 2.1,
        lowpassHz: 2650,
        echoMix: 0.25,
        drive: 2.4,
      });

      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const harmGain = ctx.createGain();
      const outGain = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      const harmLfoDepth = ctx.createGain();

      osc.type = 'sawtooth';
      harm.type = 'square';
      osc.frequency.setValueAtTime(985, now);
      harm.frequency.setValueAtTime(1480, now);
      harmGain.gain.setValueAtTime(0.16, now);
      outGain.gain.setValueAtTime(0.125, now);

      lfo.type = 'triangle';
      lfo.frequency.setValueAtTime(2.55, now); // rapid crisp yelp cycles
      lfoDepth.gain.setValueAtTime(355, now); // 630Hz <-> 1340Hz
      harmLfoDepth.gain.setValueAtTime(530, now);

      lfo.connect(lfoDepth);
      lfoDepth.connect(osc.frequency);
      lfo.connect(harmLfoDepth);
      harmLfoDepth.connect(harm.frequency);

      osc.connect(outGain);
      harm.connect(harmGain);
      harmGain.connect(outGain);
      outGain.connect(hornBus);

      osc.start(now);
      harm.start(now);
      lfo.start(now);

      const voice: SirenLoopVoice = {
        category,
        busGain,
        timerId: 0,
        active: true,
        stopNodes: () => {
          try {
            osc.stop();
            harm.stop();
            lfo.stop();
            osc.disconnect();
            harm.disconnect();
            lfo.disconnect();
            lfoDepth.disconnect();
            harmLfoDepth.disconnect();
            harmGain.disconnect();
            outGain.disconnect();
            busGain.disconnect();
          } catch {
            // already stopped
          }
        },
      };
      this.sirenLoops.set(category, voice);
      return;
    }

    // Fire Engine: continuous mechanical Q-siren wail + periodic twin-trumpet air-horn blasts
    const hornBus = createOutdoorHornBus(ctx, busGain, {
      startTime: now,
      formantHz: 860,
      formantQ: 1.7,
      lowpassHz: 1850,
      echoMix: 0.3,
      drive: 2.5,
    });

    const osc = ctx.createOscillator();
    const fifth = ctx.createOscillator();
    const body = ctx.createOscillator();
    const fifthGain = ctx.createGain();
    const bodyGain = ctx.createGain();
    const outGain = ctx.createGain();

    osc.type = 'sawtooth';
    fifth.type = 'triangle';
    body.type = 'sine';
    fifthGain.gain.setValueAtTime(0.22, now);
    bodyGain.gain.setValueAtTime(0.46, now);
    outGain.gain.setValueAtTime(0.14, now);

    osc.frequency.setValueAtTime(320, now);
    fifth.frequency.setValueAtTime(480, now);
    body.frequency.setValueAtTime(160, now);

    osc.connect(outGain);
    fifth.connect(fifthGain);
    fifthGain.connect(outGain);
    body.connect(bodyGain);
    bodyGain.connect(outGain);
    outGain.connect(hornBus);

    osc.start(now);
    fifth.start(now);
    body.start(now);

    const voice: SirenLoopVoice = {
      category,
      busGain,
      timerId: 0,
      active: true,
      stopNodes: () => {
        try {
          osc.stop();
          fifth.stop();
          body.stop();
          osc.disconnect();
          fifth.disconnect();
          body.disconnect();
          fifthGain.disconnect();
          bodyGain.disconnect();
          outGain.disconnect();
          busGain.disconnect();
        } catch {
          // already stopped
        }
      },
    };

    const scheduleFireCycle = () => {
      if (!voice.active || !this.ctx) return;
      const t = this.ctx.currentTime;
      // Twin-trumpet pneumatic air-horn blast at start of each cycle
      scheduleHornPulse(this.ctx, busGain, 192, 242, t, 0.24, 0.145, 960, {
        airAttack: true,
        detuneCents: 7,
        echoMix: 0.26,
      });
      scheduleHornPulse(this.ctx, busGain, 192, 242, t + 0.3, 0.3, 0.15, 980, {
        airAttack: true,
        detuneCents: 7,
        echoMix: 0.28,
      });

      // Heavy mechanical Q-siren spool-up & wind-down wail
      const wailStart = t + 0.1;
      osc.frequency.cancelScheduledValues(wailStart);
      fifth.frequency.cancelScheduledValues(wailStart);
      body.frequency.cancelScheduledValues(wailStart);

      osc.frequency.setValueAtTime(325, wailStart);
      osc.frequency.exponentialRampToValueAtTime(815, wailStart + 1.05);
      osc.frequency.exponentialRampToValueAtTime(330, wailStart + 2.45);

      fifth.frequency.setValueAtTime(487, wailStart);
      fifth.frequency.exponentialRampToValueAtTime(1222, wailStart + 1.05);
      fifth.frequency.exponentialRampToValueAtTime(495, wailStart + 2.45);

      body.frequency.setValueAtTime(162, wailStart);
      body.frequency.exponentialRampToValueAtTime(407, wailStart + 1.05);
      body.frequency.exponentialRampToValueAtTime(165, wailStart + 2.45);

      voice.timerId = window.setTimeout(scheduleFireCycle, 2750);
    };

    scheduleFireCycle();
    this.sirenLoops.set(category, voice);
  }

  private stopSirenLoop(category: SirenLoopCategory) {
    const voice = this.sirenLoops.get(category);
    if (!voice) return;
    this.sirenLoops.delete(category);
    voice.active = false;
    window.clearTimeout(voice.timerId);

    if (this.ctx) {
      try {
        const now = this.ctx.currentTime;
        voice.busGain.gain.cancelScheduledValues(now);
        voice.busGain.gain.setTargetAtTime(0.0001, now, 0.06);
      } catch {
        // ignore ramp error
      }
    }
    window.setTimeout(() => voice.stopNodes(), 320);
  }

  public stopAll() {
    for (const src of this.activeVoices) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeVoices.clear();
    this.activeById.clear();
  }

  public play(
    id: SoundEffectId,
    opts?: { force?: boolean; pan?: number; gainScale?: number },
  ) {
    if (!this.enabled || typeof window === 'undefined') return;
    if (
      !opts?.force &&
      !this.sirensEnabled &&
      (id === 'carHorn' ||
        id === 'autoHorn' ||
        id === 'busHorn' ||
        id === 'pedWalk' ||
        id === 'ambulanceSiren' ||
        id === 'policeSiren' ||
        id === 'fireSiren' ||
        id === 'sirenChirp' ||
        id === 'signalChime')
    ) {
      return;
    }

    const nowMs = performance.now();
    const prevMs = this.lastPlayedAt.get(id) ?? 0;
    if (!opts?.force && nowMs - prevMs < COOLDOWN_MS[id]) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    // Respect browser autoplay policies: do not try to force audio before a real gesture.
    if (ctx.state === 'suspended') {
      if (!this.unlocked) return;
      ctx.resume().catch(() => undefined);
    }

    this.lastPlayedAt.set(id, nowMs);

    // Replace same-channel voice so multiple cues never stack clumsily.
    const existing = this.activeById.get(id);
    if (existing) {
      try {
        existing.stop();
        existing.disconnect();
      } catch {
        // already stopped
      }
      this.activeById.delete(id);
      this.activeVoices.delete(existing);
    }

    if (this.activeVoices.size >= MAX_CONCURRENT_VOICES) {
      const oldest = this.activeVoices.values().next().value;
      if (oldest) {
        try {
          oldest.stop();
          oldest.disconnect();
        } catch {
          // already stopped
        }
        this.activeVoices.delete(oldest);
        for (const [k, v] of this.activeById.entries()) {
          if (v === oldest) {
            this.activeById.delete(k);
          }
        }
      }
    }

    const useReverb =
      id === 'carHorn' ||
      id === 'autoHorn' ||
      id === 'busHorn' ||
      id === 'ambulanceSiren' ||
      id === 'policeSiren' ||
      id === 'fireSiren' ||
      id === 'sirenChirp' ||
      id === 'signalChime' ||
      id === 'emergencyDispatch' ||
      id === 'nav' ||
      id === 'success';
    const gainScale =
      opts?.gainScale !== undefined && Number.isFinite(opts.gainScale)
        ? Math.max(0.1, Math.min(1.5, opts.gainScale))
        : 1.0;
    const panVal =
      opts?.pan !== undefined && Number.isFinite(opts.pan)
        ? Math.max(-0.85, Math.min(0.85, opts.pan))
        : 0;

    const buffer = this.buffers.get(id);
    if (buffer) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = buffer;

        const createdNodes: AudioNode[] = [];
        let tailNode: AudioNode = src;
        if (Math.abs(gainScale - 1.0) > 0.01) {
          const vg = ctx.createGain();
          vg.gain.setValueAtTime(gainScale, ctx.currentTime);
          tailNode.connect(vg);
          createdNodes.push(vg);
          tailNode = vg;
        }
        if (Math.abs(panVal) > 0.02 && typeof ctx.createStereoPanner === 'function') {
          const panner = ctx.createStereoPanner();
          panner.pan.setValueAtTime(panVal, ctx.currentTime);
          tailNode.connect(panner);
          createdNodes.push(panner);
          tailNode = panner;
        }
        tailNode.connect(this.masterGain);
        if (useReverb && this.reverbSend) {
          tailNode.connect(this.reverbSend);
        }

        this.activeVoices.add(src);
        this.activeById.set(id, src);
        src.onended = () => {
          this.activeVoices.delete(src);
          if (this.activeById.get(id) === src) {
            this.activeById.delete(id);
          }
          try {
            src.disconnect();
            for (const n of createdNodes) n.disconnect();
          } catch {
            // already disconnected
          }
        };
        src.start(ctx.currentTime);
        return;
      } catch {
        // fall through to live oscillator scheduling
      }
    }

    try {
      scheduleSound(ctx, this.masterGain, id, ctx.currentTime + 0.002);
    } catch {
      // Ignore audio errors cleanly so UI functionality is never affected.
    }
  }
}

export const soundEngine = new SoundEngine();
