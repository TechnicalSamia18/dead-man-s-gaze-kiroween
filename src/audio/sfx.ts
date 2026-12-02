/**
 * src/audio/sfx.ts
 * Synthesised one-shots: the iron gate groaning open and slamming behind you,
 * the boss, the endings, the gemstones, the Mourner's wail and the howl.
 * Pure Web Audio — no files to download.
 *
 * Browsers keep audio locked until a click or key press, so call unlockAudio()
 * from that gesture before playing anything. Every function is safe to call
 * when audio is unavailable; it simply does nothing.
 *
 * NOTE for the audio engine (Person A): this owns its own AudioContext only
 * until the engine exists — switch it to the engine's context then.
 */

let _ctx: AudioContext | null = null;
let _master: GainNode | null = null;

export function unlockAudio(): void {
  try {
    if (_ctx === null) {
      _ctx = new AudioContext();
      _master = _ctx.createGain();
      _master.gain.value = 0.8;
      _master.connect(_ctx.destination);
    }
    if (_ctx.state === 'suspended') void _ctx.resume();
  } catch {
    _ctx = null; // no audio on this device — stay silent
  }
}

// ── The cold, open graveyard: one shared reverb per context ────────────────

const _reverbs = new WeakMap<BaseAudioContext, Map<AudioNode, AudioNode>>();

/**
 * A long, dark reverb into `dest`: everything sent to it rings out across the
 * graveyard. Built once per context and destination (an impulse of decaying,
 * darkening noise — no file needed).
 */
function reverb(ctx: BaseAudioContext, dest: AudioNode): AudioNode {
  let byDest = _reverbs.get(ctx);
  if (byDest === undefined) {
    byDest = new Map();
    _reverbs.set(ctx, byDest);
  }
  const existing = byDest.get(dest);
  if (existing !== undefined) return existing;

  const seconds = 3.2;
  const n = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n;
      // Darker as it decays: a one-pole low-pass whose cutoff falls with time
      const k = 0.55 - p * 0.45;
      lp += k * (Math.random() * 2 - 1 - lp);
      data[i] = lp * (1 - p) ** 2.6;
    }
  }
  const conv = ctx.createConvolver();
  conv.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  conv.connect(wet).connect(dest);
  byDest.set(dest, conv);
  return conv;
}

/** Send `node` both dry to `dest` and into the graveyard's reverb. */
function withSpace(ctx: BaseAudioContext, node: AudioNode, dest: AudioNode, wet = 1): void {
  node.connect(dest);
  const send = ctx.createGain();
  send.gain.value = wet;
  node.connect(send).connect(reverb(ctx, dest));
}

// ── The gate ───────────────────────────────────────────────────────────────

/**
 * A heavy, rusted iron gate swinging open on its own.
 *
 *  - The hinge: rusted iron grinding on iron *squeals* — a reedy, tonal shriek
 *    whose pitch wanders and suddenly jumps (the hinge slipping to another
 *    mode), chattering as it sticks and slips.
 *  - The bars: every slip rings the gate's iron, a cluster of inharmonic,
 *    metallic resonances.
 *  - The frame: a low groan of the whole gate's weight moving.
 *  - The stop: an iron clank as it swings wide and hits its stop.
 *  Everything rings out in a long, cold reverb.
 */
export function playGateCreak(durationS: number): void {
  if (_ctx === null || _master === null) return;
  scheduleCreak(_ctx, _master, _ctx.currentTime + 0.05, durationS);
}

/** Schedules the gate opening on any context — live, or offline for rendering to a file. */
export function scheduleCreak(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  durationS: number,
): void {
  const out = ctx.createGain();
  out.gain.value = 0.9;
  withSpace(ctx, out, dest, 0.8);

  playLatch(ctx, out, t0);
  const start = t0 + 0.35; // the hinge begins to give as the latch lets go
  const swingS = Math.max(1.2, durationS - 0.35);

  // The hinge squeal, rung through the iron bars
  const squeal = ctx.createBufferSource();
  squeal.buffer = hingeSquealBuffer(ctx, swingS);
  const dry = ctx.createGain();
  dry.gain.value = 0.32;
  squeal.connect(dry).connect(out);
  const bars: ReadonlyArray<readonly [number, number, number]> = [
    // frequency, Q, gain — inharmonic, like struck iron bars
    [587, 22, 0.55],
    [1393, 28, 0.45],
    [2311, 30, 0.32],
    [3461, 34, 0.22],
    [4870, 38, 0.12],
  ];
  for (const [f, q, g] of bars) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = g * 2.2;
    squeal.connect(bp).connect(gain).connect(out);
  }
  squeal.start(start);

  scheduleGroan(ctx, out, start, swingS);
  // It swings wide and hits its stop
  scheduleClank(ctx, out, start + swingS - 0.12, 0.55);
}

/** The latch lifting: a short double clank of iron on iron. */
function playLatch(ctx: BaseAudioContext, dest: AudioNode, t0: number): void {
  for (const [dt, level] of [
    [0, 0.16],
    [0.11, 0.1],
  ] as const) {
    for (const [f, decay] of [
      [1180, 0.18],
      [2650, 0.1],
      [3900, 0.06],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.value = f * (1 + (Math.random() - 0.5) * 0.02);
      const g = ctx.createGain();
      g.gain.setValueAtTime(level, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + dt + decay);
      osc.connect(g).connect(dest);
      osc.start(t0 + dt);
      osc.stop(t0 + dt + decay + 0.05);
    }
  }
}

/**
 * The squeal, sample by sample. Pitch follows a contour with sudden jumps;
 * a stick-slip chatter grabs at the amplitude; the hinge stalls now and then.
 * The tone is a few harmonics plus a little rasp, so it reads as metal, not a flute.
 */
function hingeSquealBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, n, sr);
  const data = buf.getChannelData(0);

  // [position 0–1, pitch Hz]; a big step between neighbours is a mode jump.
  const contour: ReadonlyArray<readonly [number, number]> = [
    [0, 240],
    [0.1, 330],
    [0.18, 520], // it starts to shriek
    [0.27, 470],
    [0.3, 760], // jumps up
    [0.42, 690],
    [0.47, 410], // catches, drops
    [0.58, 560],
    [0.63, 980], // the worst of it
    [0.74, 900],
    [0.8, 620],
    [0.9, 380],
    [1, 260],
  ];
  const pitchAt = (p: number): number => {
    for (let i = 1; i < contour.length; i++) {
      const [p1, f1] = contour[i] ?? [1, 260];
      const [p0, f0] = contour[i - 1] ?? [0, 240];
      if (p <= p1) {
        const k = (p - p0) / (p1 - p0);
        // Jumps (> 40 % change) snap over in the last 8 % of the segment
        const jump = Math.abs(f1 - f0) / f0 > 0.4;
        const e = jump ? Math.min(1, Math.max(0, (k - 0.92) / 0.08)) : 0.5 - Math.cos(k * Math.PI) / 2;
        return f0 + (f1 - f0) * e;
      }
    }
    return 260;
  };

  let phase = 0;
  let chatter = 0;
  let wander = 0;
  let stallUntil = 0;
  let rasp = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    wander += (Math.random() - 0.5) * 0.0015;
    wander *= 0.9993;
    const f = pitchAt(p) * (1 + wander * 4 + Math.sin(i / sr * 2 * Math.PI * 5.5) * 0.008);

    if (i > stallUntil && Math.random() < 0.9 / sr) stallUntil = i + sr * (0.04 + Math.random() * 0.09);
    const stalled = i < stallUntil;

    phase += f / sr;
    if (phase > 1) phase -= 1;
    const w = phase * 2 * Math.PI;
    // A reedy, metallic tone: odd harmonics stronger, a slightly detuned upper partial
    const tone =
      Math.sin(w) +
      0.55 * Math.sin(3 * w + 0.4) +
      0.3 * Math.sin(2 * w) +
      0.22 * Math.sin(5.03 * w) +
      0.12 * Math.sin(7 * w + 1.1);

    // Stick-slip chatter: the hinge grabbing and letting go ~20–40 times a second
    chatter += (22 + p * 16 + Math.random() * 6) / sr;
    if (chatter > 1) chatter -= 1;
    const grab = 0.45 + 0.55 * Math.abs(Math.sin(chatter * Math.PI)) ** 0.7;

    rasp = rasp * 0.6 + (Math.random() * 2 - 1) * 0.4;
    const env =
      Math.min(1, p / 0.05) * Math.min(1, (1 - p) / 0.12) * (0.7 + 0.3 * Math.sin(p * 11 + 0.5));
    data[i] = (stalled ? 0.12 : 1) * env * grab * (tone * 0.32 + rasp * 0.12);
  }
  return buf;
}

/** The whole weight of the gate moving: a low iron groan. */
function scheduleGroan(ctx: BaseAudioContext, dest: AudioNode, t0: number, seconds: number): void {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.16, t0 + seconds * 0.25);
  g.gain.linearRampToValueAtTime(0.1, t0 + seconds * 0.7);
  g.gain.linearRampToValueAtTime(0, t0 + seconds);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 180;
  lp.Q.value = 4;
  lp.connect(g).connect(dest);
  for (const [f, detune] of [
    [47, 0],
    [70.5, 12],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, t0);
    osc.frequency.linearRampToValueAtTime(f * 0.9, t0 + seconds);
    osc.detune.value = detune;
    osc.connect(lp);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.1);
  }
}

/** Iron hitting iron: inharmonic partials that ring for seconds. */
function scheduleClank(ctx: BaseAudioContext, dest: AudioNode, t0: number, level: number): void {
  const thud = ctx.createBufferSource();
  thud.buffer = noiseBuffer(ctx, 0.3);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 520;
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(level * 0.9, t0);
  tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
  thud.connect(lp).connect(tg).connect(dest);
  thud.start(t0);

  const partials = [173, 412, 667, 1024, 1530, 2210, 3187];
  partials.forEach((f, i) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = f * (1 + (Math.random() - 0.5) * 0.012);
    const g = ctx.createGain();
    const decay = 3 - i * 0.32;
    g.gain.setValueAtTime((level * 0.2) / (i + 1) ** 0.8, t0);
    g.gain.exponentialRampToValueAtTime(0.0004, t0 + decay);
    osc.connect(g).connect(dest);
    osc.start(t0);
    osc.stop(t0 + decay + 0.1);
  });
}

/** The heavy iron gate slamming shut behind you, ringing out over the graves. */
export function playGateSlam(): void {
  if (_ctx === null || _master === null) return;
  const out = _ctx.createGain();
  out.gain.value = 1;
  withSpace(_ctx, out, _master, 1);
  scheduleClank(_ctx, out, _ctx.currentTime + 0.02, 1.25);
}

// ── Helpers ────────────────────────────────────────────────────────────────

function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

// ── Boss & ending cues ─────────────────────────────────────────────────────

/** The Warden climbing out of the earth: a sub-bass rumble that swells. */
export function playWardenRise(durationS: number): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.02;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(0.7, t0 + durationS * 0.85);
  out.gain.linearRampToValueAtTime(0, t0 + durationS + 0.6);
  out.connect(_master);

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(ctx, durationS + 0.8);
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(90, t0);
  low.frequency.linearRampToValueAtTime(240, t0 + durationS);
  noise.connect(low).connect(out);
  noise.start(t0);

  for (const f of [36, 54.5]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, t0);
    osc.frequency.linearRampToValueAtTime(f * 1.06, t0 + durationS); // dread rising
    const g = ctx.createGain();
    g.gain.value = 0.12;
    osc.connect(g).connect(low);
    osc.start(t0);
    osc.stop(t0 + durationS + 0.8);
  }
}

/** He is suddenly at arm's length: a dissonant screech over a hit. */
export function playWardenSurge(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.01;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.9, t0);
  out.gain.exponentialRampToValueAtTime(0.001, t0 + 1.6);
  out.connect(_master);
  for (const f of [1490, 1580, 2210]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, t0);
    osc.frequency.exponentialRampToValueAtTime(f * 0.7, t0 + 1.4);
    const g = ctx.createGain();
    g.gain.value = 0.08;
    osc.connect(g).connect(out);
    osc.start(t0);
    osc.stop(t0 + 1.6);
  }
  const hit = ctx.createBufferSource();
  hit.buffer = noiseBuffer(ctx, 0.3);
  const hp = ctx.createBiquadFilter();
  hp.type = 'lowpass';
  hp.frequency.value = 300;
  hit.connect(hp).connect(out);
  hit.start(t0);
}

/** Dawn: a slow, open chord swelling out of the silence. */
export function playDawn(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.05;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(0.35, t0 + 3);
  out.gain.linearRampToValueAtTime(0, t0 + 9);
  out.connect(_master);
  for (const f of [220, 277.2, 329.6, 440, 554.4]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = 0.12;
    osc.connect(g).connect(out);
    osc.start(t0);
    osc.stop(t0 + 9.2);
  }
}

/** The lantern goes out: a falling, hollow tone into nothing. */
export function playDefeat(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.02;
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.6, t0);
  out.gain.exponentialRampToValueAtTime(0.001, t0 + 4);
  out.connect(_master);
  for (const f of [146.8, 155.6]) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t0);
    osc.frequency.exponentialRampToValueAtTime(f * 0.5, t0 + 3.8);
    osc.connect(out);
    osc.start(t0);
    osc.stop(t0 + 4.1);
  }
}

/** A spell that does nothing: a dull, muffled knock. */
export function playFizzle(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.01;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, 0.2);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 260;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.5, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
  src.connect(lp).connect(g).connect(_master);
  src.start(t0);
}

// ── Gemstones and the altar's seal ─────────────────────────────────────────

/** Taking a gemstone: a cold glass bell, ringing out in the dark. */
export function playGemChime(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.01;
  const out = ctx.createGain();
  out.gain.value = 0.5;
  withSpace(ctx, out, _master, 1.2);
  for (const [f, level, decay] of [
    [1046.5, 0.16, 2.4],
    [1568, 0.1, 1.8],
    [2637, 0.06, 1.2],
    [3951, 0.035, 0.8],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t0);
    g.gain.exponentialRampToValueAtTime(0.0004, t0 + decay);
    osc.connect(g).connect(out);
    osc.start(t0);
    osc.stop(t0 + decay + 0.05);
  }
}

/** The altar's seal breaking: a deep toll, and the red light draining away. */
export function playSealBreak(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.02;
  const out = ctx.createGain();
  out.gain.value = 0.8;
  withSpace(ctx, out, _master, 1);
  // The toll
  for (const [f, level] of [
    [55, 0.35],
    [82.4, 0.18],
    [131, 0.08],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t0);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + 4.5);
    osc.connect(g).connect(out);
    osc.start(t0);
    osc.stop(t0 + 4.6);
  }
  // The light draining: a shimmer falling away
  const shimmer = ctx.createBufferSource();
  shimmer.buffer = noiseBuffer(ctx, 2.6);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 6;
  bp.frequency.setValueAtTime(5200, t0);
  bp.frequency.exponentialRampToValueAtTime(380, t0 + 2.5);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.0001, t0);
  sg.gain.linearRampToValueAtTime(0.22, t0 + 0.3);
  sg.gain.exponentialRampToValueAtTime(0.0005, t0 + 2.6);
  shimmer.connect(bp).connect(sg).connect(out);
  shimmer.start(t0);
}

// ── The Mourner and the Howler ─────────────────────────────────────────────

/**
 * Something sung through a throat: a sawtooth with vibrato shaped by vowel-like
 * resonances, gliding along `pitch` ([time s, Hz]).
 */
function scheduleVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  pitch: ReadonlyArray<readonly [number, number]>,
  formants: ReadonlyArray<readonly [number, number]>,
  level: number,
  vibratoHz: number,
): void {
  const end = pitch[pitch.length - 1]?.[0] ?? 1;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const first = pitch[0];
  if (first !== undefined) osc.frequency.setValueAtTime(first[1], t0);
  for (const [t, f] of pitch.slice(1)) osc.frequency.exponentialRampToValueAtTime(f, t0 + t);
  const vib = ctx.createOscillator();
  vib.frequency.value = vibratoHz;
  const vibDepth = ctx.createGain();
  vibDepth.gain.value = 14;
  vib.connect(vibDepth).connect(osc.frequency);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(level, t0 + Math.min(0.25, end * 0.2));
  env.gain.setValueAtTime(level, t0 + end * 0.65);
  env.gain.exponentialRampToValueAtTime(0.0005, t0 + end);
  env.connect(dest);
  for (const [f, q] of formants) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = q;
    osc.connect(bp).connect(env);
  }
  osc.start(t0);
  vib.start(t0);
  osc.stop(t0 + end + 0.05);
  vib.stop(t0 + end + 0.05);
}

/** The Mourner lets her wail go: a long, falling, keening scream. */
export function playWail(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const out = ctx.createGain();
  out.gain.value = 0.5;
  withSpace(ctx, out, _master, 1.4);
  scheduleVoice(
    ctx,
    out,
    ctx.currentTime + 0.02,
    [
      [0, 620],
      [0.35, 880],
      [1.2, 700],
      [1.8, 430],
    ],
    [
      [850, 9],
      [1250, 10],
      [2900, 14],
    ],
    0.5,
    6.5,
  );
}

/** Her wail reaching you: a rush of air and a hollow blow. */
export function playWailHit(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.01;
  const rush = ctx.createBufferSource();
  rush.buffer = noiseBuffer(ctx, 0.6);
  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.Q.value = 1.2;
  hp.frequency.setValueAtTime(3000, t0);
  hp.frequency.exponentialRampToValueAtTime(260, t0 + 0.55);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.7, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
  rush.connect(hp).connect(g);
  withSpace(ctx, g, _master, 0.7);
  rush.start(t0);
}

/** The Howler's howl: rising and falling, long enough for everything to hear. */
export function playHowl(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const out = ctx.createGain();
  out.gain.value = 0.55;
  withSpace(ctx, out, _master, 1.5);
  scheduleVoice(
    ctx,
    out,
    ctx.currentTime + 0.02,
    [
      [0, 190],
      [0.5, 330],
      [1.6, 360],
      [2.4, 210],
    ],
    [
      [520, 6],
      [880, 7],
      [2400, 10],
    ],
    0.6,
    5,
  );
}

/**
 * Something is suddenly there, behind you: a heavy footfall in the dirt and a
 * breath of cold air rushing past.
 */
export function playAmbush(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const t0 = ctx.currentTime + 0.01;
  const out = ctx.createGain();
  out.gain.value = 0.7;
  withSpace(ctx, out, _master, 0.9);

  // The footfall
  const step = ctx.createBufferSource();
  step.buffer = noiseBuffer(ctx, 0.35);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 140;
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(1.2, t0);
  sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
  step.connect(lp).connect(sg).connect(out);
  step.start(t0);

  // The rush of air
  const air = ctx.createBufferSource();
  air.buffer = noiseBuffer(ctx, 1.1);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 2;
  bp.frequency.setValueAtTime(700, t0);
  bp.frequency.exponentialRampToValueAtTime(2600, t0 + 0.6);
  const ag = ctx.createGain();
  ag.gain.setValueAtTime(0.0001, t0);
  ag.gain.linearRampToValueAtTime(0.22, t0 + 0.25);
  ag.gain.exponentialRampToValueAtTime(0.0005, t0 + 1.1);
  air.connect(bp).connect(ag).connect(out);
  air.start(t0);
}
