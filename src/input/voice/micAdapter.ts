/**
 * Mic Adapter — src/input/voice/micAdapter.ts
 *
 * Owns the getUserMedia audio stream and a Web Audio AnalyserNode. Polls the
 * time-domain data at most 10 times per second, classifies it with the pure
 * volume classifier and emits VOLUME. Loudness is computed entirely in the
 * browser; no audio leaves the device from this module.
 */

import { eventBus } from '../events';
import { classifyVolume } from './volumeClassifier';
import { clearRmsHistory, createRmsHistory, peakRms, pushRms } from './rmsHistory';
import type { MicState } from './voiceStartPlan';

const POLL_INTERVAL_MS = 100; // ≤ 10 Hz
const FFT_SIZE = 2048;
/** Recent rms samples kept for getPeakRms(): 32 × 100 ms ≈ 3.2 s of history. */
const RMS_HISTORY_CAPACITY = 32;
/** How long to wait for AudioContext.resume() before reporting its state. */
const RESUME_TIMEOUT_MS = 1000;

let stream: MediaStream | null = null;
let audioContext: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let intervalId: ReturnType<typeof setInterval> | null = null;
let latestRms = 0;
/** Allocated once; each poll overwrites a slot (no allocation per sample). */
const rmsHistory = createRmsHistory(RMS_HISTORY_CAPACITY);
let state: MicState = 'idle';

/** Current lifecycle state; voiceController uses it to recover after a failure. */
export function getMicState(): MicState {
  return state;
}

/** Requests the microphone and starts emitting VOLUME events. Never throws. */
export async function startMic(): Promise<void> {
  state = 'starting';
  // Create and resume the AudioContext before the first await, while we are
  // still inside the caller's user gesture. Created after getUserMedia (which
  // may wait on a permission prompt), Chrome can leave it 'suspended', and an
  // AnalyserNode on a suspended context reads all zeros (rms exactly 0).
  const ctx = new AudioContext();
  audioContext = ctx;
  const resumed = ctx.resume();

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } catch (err) {
    eventBus.emit({
      type: 'SENSOR_LOST',
      sensor: 'mic',
      reason: err instanceof Error ? err.message : String(err),
    });
    void ctx.close();
    audioContext = null;
    state = 'failed';
    return;
  }

  await settleResume(ctx, resumed);

  const node = ctx.createAnalyser();
  node.fftSize = FFT_SIZE;
  ctx.createMediaStreamSource(stream).connect(node);
  analyser = node;

  const buffer = new Float32Array(node.fftSize);
  intervalId = setInterval(() => {
    node.getFloatTimeDomainData(buffer);
    const { rms, isShouting } = classifyVolume(buffer);
    latestRms = rms;
    pushRms(rmsHistory, performance.now(), rms);
    eventBus.emit({ type: 'VOLUME', rms, isShouting });
  }, POLL_INTERVAL_MS);
  state = ctx.state === 'running' ? 'running' : 'suspended';
  // Keep state in sync if the browser suspends or resumes the context later.
  ctx.onstatechange = () => {
    if (audioContext !== ctx || (state !== 'running' && state !== 'suspended')) return;
    state = ctx.state === 'running' ? 'running' : 'suspended';
  };
}

/**
 * Waits for a resume() (bounded, since it can stay pending forever without a
 * user gesture) and emits SENSOR_LOST if the context still isn't running.
 */
async function settleResume(ctx: AudioContext, resumed: Promise<void>): Promise<void> {
  await Promise.race([
    resumed.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
  ]);
  if (ctx.state !== 'running') {
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'mic', reason: `AudioContext ${ctx.state}` });
  }
}

/**
 * Resumes a mic whose AudioContext exists but is suspended (polling is still
 * running but reads zeros). Call from a user gesture: resume() is invoked
 * before any await. Emits SENSOR_LOST with the state if it still isn't running.
 */
export async function resumeMic(): Promise<void> {
  const ctx = audioContext;
  if (ctx === null || state !== 'suspended') return;
  await settleResume(ctx, ctx.resume());
  if (audioContext === ctx && state === 'suspended' && ctx.state === 'running') {
    state = 'running';
  }
}

/** Stops polling and fully releases the microphone. */
export function stopMic(): void {
  if (intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
  }
  analyser?.disconnect();
  analyser = null;
  void audioContext?.close();
  audioContext = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  state = 'idle';
  clearRmsHistory(rmsHistory);
  latestRms = 0;
}

/**
 * Highest normalised rms in [0, 1] over the last `windowMs` (0 if no samples).
 * Used for SPELL_SPOKEN.volume: Chrome finalises a result after the speaker
 * stops, so the latest rms at that moment is silence, not the spoken spell.
 * At most ~3.2 s of history is kept.
 */
export function getPeakRms(windowMs: number): number {
  return peakRms(rmsHistory, performance.now(), windowMs);
}

/** Most recent normalised RMS in [0, 1]; 0 before the first sample. */
export function getLatestRms(): number {
  return latestRms;
}
