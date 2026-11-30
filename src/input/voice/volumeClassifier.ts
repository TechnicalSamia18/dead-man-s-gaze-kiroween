/**
 * Volume Classifier — src/input/voice/volumeClassifier.ts
 *
 * Pure function: time-domain audio samples → normalised RMS + shout flag.
 * No browser APIs, DOM globals, Web Audio nodes or eventBus imports, so it can
 * be tested without a microphone.
 */

import { SHOUT_RMS_THRESHOLD } from '../../config/constants';

export interface VolumeResult {
  /** Root-mean-square amplitude, clamped to [0, 1]. */
  rms: number;
  /** True when rms >= SHOUT_RMS_THRESHOLD. */
  isShouting: boolean;
}

/**
 * Computes the RMS of `samples` and classifies shouting.
 * NaN / ±Infinity samples are treated as 0 so the result is always finite.
 */
export function classifyVolume(samples: Float32Array): VolumeResult {
  if (samples.length === 0) {
    return { rms: 0, isShouting: false };
  }

  let sumOfSquares = 0;
  for (const raw of samples) {
    const s = Number.isFinite(raw) ? raw : 0;
    sumOfSquares += s * s;
  }

  const rawRms = Math.sqrt(sumOfSquares / samples.length);
  const rms = Math.max(0, Math.min(1, rawRms));

  return { rms, isShouting: rms >= SHOUT_RMS_THRESHOLD };
}
