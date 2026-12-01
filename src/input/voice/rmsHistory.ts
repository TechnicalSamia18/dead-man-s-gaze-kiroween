/**
 * RMS history — src/input/voice/rmsHistory.ts
 *
 * Pure: a fixed-size ring buffer of (time, rms) samples and a peak query over a
 * recent time window. Chrome finalises a speech result after the speaker has
 * stopped, so the latest rms at that moment is silence; the peak over the last
 * ~1.5 s is the loudness of the utterance itself.
 *
 * No browser APIs and no allocation per sample (typed arrays sized once), so it
 * can be tested without a microphone.
 */

export interface RmsHistory {
  readonly capacity: number;
  readonly times: Float64Array;
  readonly values: Float64Array;
  /** Index the next sample is written to. */
  head: number;
  /** Number of valid samples (≤ capacity). */
  size: number;
}

/** Creates an empty history holding at most `capacity` samples (≥ 1). */
export function createRmsHistory(capacity: number): RmsHistory {
  const n = Math.max(1, Math.floor(capacity));
  return { capacity: n, times: new Float64Array(n), values: new Float64Array(n), head: 0, size: 0 };
}

/**
 * Records one sample, overwriting the oldest when full. rms is sanitised to
 * [0, 1] (NaN and ±Infinity count as 0, matching volumeClassifier).
 */
export function pushRms(history: RmsHistory, timeMs: number, rms: number): void {
  const value = Number.isFinite(rms) ? Math.max(0, Math.min(1, rms)) : 0;
  history.times[history.head] = timeMs;
  history.values[history.head] = value;
  history.head = (history.head + 1) % history.capacity;
  if (history.size < history.capacity) history.size += 1;
}

/** Empties the history (e.g. when the mic stops). */
export function clearRmsHistory(history: RmsHistory): void {
  history.head = 0;
  history.size = 0;
}

/**
 * Highest rms among stored samples with nowMs - windowMs <= time <= nowMs,
 * or 0 if there are none. Only the last `capacity` samples are kept, so a
 * window longer than capacity × sample interval is effectively truncated.
 */
export function peakRms(history: RmsHistory, nowMs: number, windowMs: number): number {
  const from = nowMs - windowMs;
  let peak = 0;
  for (let i = 0; i < history.size; i++) {
    const t = history.times[i]!;
    if (t >= from && t <= nowMs) {
      const v = history.values[i]!;
      if (v > peak) peak = v;
    }
  }
  return peak;
}
