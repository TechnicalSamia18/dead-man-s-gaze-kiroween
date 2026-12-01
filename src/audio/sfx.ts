/**
 * src/audio/sfx.ts
 * Synthesised one-shots for the opening: the gate's long rusted creak and the
 * iron slam behind you. Pure Web Audio — no files to download.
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

/**
 * A rusted iron gate swinging open.
 *
 * A real hinge creak is stick-slip friction: the hinge grabs, strains, then
 * slips — dozens to hundreds of times a second. Each slip is a tiny click that
 * rings the iron. The *rate* of clicks is what we hear as the creak's pitch, and
 * it wanders as the push speeds up, slows, catches and lurches.
 *
 * So: build that click train sample-by-sample (rate following a groaning
 * contour, with jitter and stalls), then ring it through resonators tuned
 * like iron bars and a heavy gate frame. A latch clank comes first.
 */
export function playGateCreak(durationS: number): void {
  if (_ctx === null || _master === null) return;
  scheduleCreak(_ctx, _master, _ctx.currentTime + 0.05, durationS);
}

/** Schedules the creak on any context — live, or offline for rendering to a file. */
export function scheduleCreak(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  durationS: number,
): void {
  playLatch(ctx, dest, t0);
  const start = t0 + 0.32; // the creak begins as the latch lets go
  const creakS = Math.max(1, durationS - 0.32);

  const src = ctx.createBufferSource();
  src.buffer = stickSlipBuffer(ctx, creakS);

  // Iron resonances — what the clicks "ring"
  const out = ctx.createGain();
  out.gain.value = 7.5;
  out.connect(dest);
  const bands: ReadonlyArray<readonly [number, number, number]> = [
    // frequency, Q, gain
    [190, 3, 0.9], // heavy frame / pillar thud
    [620, 9, 0.8], // main bar resonance — the "voice" of the creak
    [1250, 12, 0.55],
    [2480, 14, 0.3], // thin metallic edge
  ];
  for (const [f, q, g] of bands) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = g;
    src.connect(bp).connect(gain).connect(out);
  }
  // A touch of the raw grinding so it stays gritty, not musical
  const grit = ctx.createBiquadFilter();
  grit.type = 'highpass';
  grit.frequency.value = 1800;
  const gritGain = ctx.createGain();
  gritGain.gain.value = 0.12;
  src.connect(grit).connect(gritGain).connect(out);

  src.start(start);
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
 * The stick-slip click train. Click rate follows a slow groan that climbs as
 * the gate gets moving, catches twice, then sags as it swings wide; jitter
 * keeps it from sounding like a tone, and short stalls are the hinge sticking.
 */
function stickSlipBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, n, sr);
  const data = buf.getChannelData(0);

  // Click-rate contour (Hz) across the swing: [position 0–1, rate]
  const contour: ReadonlyArray<readonly [number, number]> = [
    [0, 22],
    [0.08, 38],
    [0.2, 95],
    [0.3, 140],
    [0.36, 70], // catches
    [0.44, 160],
    [0.56, 210],
    [0.63, 120], // catches again
    [0.72, 175],
    [0.85, 90],
    [1, 28],
  ];
  const rateAt = (p: number): number => {
    for (let i = 1; i < contour.length; i++) {
      const [p1, r1] = contour[i] ?? [1, 28];
      const [p0, r0] = contour[i - 1] ?? [0, 22];
      if (p <= p1) {
        const k = (p - p0) / (p1 - p0);
        return r0 + (r1 - r0) * (0.5 - Math.cos(k * Math.PI) / 2);
      }
    }
    return 28;
  };

  let phase = 0;
  let wobble = 0;
  let stallUntil = 0;
  let pulse = 0; // decaying excitation from the last slip
  for (let i = 0; i < n; i++) {
    const p = i / n;
    // Slow random wander on top of the contour
    wobble += (Math.random() - 0.5) * 0.002;
    wobble *= 0.9995;
    const rate = rateAt(p) * (1 + wobble * 6);

    // Occasionally the hinge sticks for a moment
    if (i > stallUntil && Math.random() < 0.6 / sr)
      stallUntil = i + sr * (0.03 + Math.random() * 0.07);
    const stuck = i < stallUntil;

    if (!stuck) phase += rate / sr;
    if (phase >= 1) {
      phase -= 1 + (Math.random() - 0.5) * 0.25; // irregular spacing between slips
      pulse = 0.6 + Math.random() * 0.4; // each slip a slightly different strength
    }

    // Each slip: a sharp click with a short noisy tail
    const sample = pulse * (Math.random() * 2 - 1) * 0.35 + pulse * 0.65;
    pulse *= 0.82;

    // Loudness: eases in, strains in the middle, trails off
    const env =
      Math.min(1, p / 0.06) * Math.min(1, (1 - p) / 0.15) * (0.75 + 0.25 * Math.sin(p * 9));
    data[i] = sample * env * 0.9;
  }
  return buf;
}

/** Heavy iron gate slamming: a noise thump plus clanging inharmonic partials. */
export function playGateSlam(): void {
  if (_ctx === null || _master === null) return;
  const ctx = _ctx;
  const master = _master;
  const t0 = ctx.currentTime + 0.02;

  // Thump — short burst of low-passed noise
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(ctx, 0.5);
  const thumpFilter = ctx.createBiquadFilter();
  thumpFilter.type = 'lowpass';
  thumpFilter.frequency.value = 420;
  const thump = ctx.createGain();
  thump.gain.setValueAtTime(1.1, t0);
  thump.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
  noise.connect(thumpFilter).connect(thump).connect(master);
  noise.start(t0);

  // Clang — metal bars ringing out, decaying over seconds
  const partials = [173, 412, 667, 1024, 1530, 2210];
  partials.forEach((f, i) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = f * (1 + (Math.random() - 0.5) * 0.01);
    const g = ctx.createGain();
    const peak = 0.22 / (i + 1);
    const decay = 2.6 - i * 0.3;
    g.gain.setValueAtTime(peak, t0);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + decay);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + decay + 0.1);
  });
}

// ── Helpers ────────────────────────────────────────────────────────────────

function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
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
