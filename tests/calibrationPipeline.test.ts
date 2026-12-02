/**
 * Integration test for the calibration pipeline in src/input/calibration/calibration.ts.
 *
 * Unlike calibration.test.ts (which tests the pure computeThresholds), this drives
 * the real routine: startCalibration() with fake timers, samples through
 * onCalibrationSample() exactly as visionAdapter feeds them, and the real
 * CALIBRATION_DONE on eventBus. No camera, MediaPipe runtime or DOM.
 *
 * Every case runs at two sample spacings: 50 ms (the main-thread detector's cap)
 * and 120 ms (the vision worker's measured pace, ~8 detections/s).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventBus } from '../src/input/events';
import type { CalibrationDoneEvent } from '../src/input/events';
import {
  PHASE_1_END_MS,
  PHASE_2_END_MS,
  getCalibrationPhase,
  getLastCalibrationResult,
  onCalibrationSample,
  setCalibrationThresholdHandler,
  startCalibration,
} from '../src/input/calibration/calibration';

const OPEN_LEVEL = 0.05;
const BLINK_PEAK = 0.7;
/** Blink centres: spread across BLINK_NOW (PHASE_1_END_MS … PHASE_2_END_MS). */
const BLINK_CENTRES_MS = [0.2, 0.5, 0.8].map((f) => PHASE_1_END_MS + f * (PHASE_2_END_MS - PHASE_1_END_MS));
/** A slow, deliberate blink: 40 ms closing, 180 ms closed, 40 ms opening. */
const RAMP_MS = 40;
const PLATEAU_MS = 180;

/**
 * Realistic eyeBlink score: a flat open level with trapezoid blinks, one per
 * entry in `peaks` (up to 3), centred at BLINK_CENTRES_MS.
 */
function signal(openLevel: number, peaks: number[]): (t: number) => number {
  return (t) => {
    for (let i = 0; i < peaks.length; i++) {
      const d = Math.abs(t - BLINK_CENTRES_MS[i]!);
      if (d <= PLATEAU_MS / 2) return peaks[i]!;
      if (d < PLATEAU_MS / 2 + RAMP_MS) {
        const f = 1 - (d - PLATEAU_MS / 2) / RAMP_MS;
        return openLevel + (peaks[i]! - openLevel) * f;
      }
    }
    return openLevel;
  };
}

/** Runs a whole calibration, feeding one sample every `spacingMs` like the detector. */
async function runCalibration(sample: (t: number) => number, spacingMs: number): Promise<CalibrationDoneEvent[]> {
  const done: CalibrationDoneEvent[] = [];
  const listener = (e: CalibrationDoneEvent): void => {
    done.push(e);
  };
  eventBus.on<CalibrationDoneEvent>('CALIBRATION_DONE', listener);

  const finished = startCalibration();
  for (let t = 0; t <= PHASE_2_END_MS + 500; t += spacingMs) {
    onCalibrationSample(sample(t));
    vi.advanceTimersByTime(spacingMs);
  }
  await finished;

  eventBus.off<CalibrationDoneEvent>('CALIBRATION_DONE', listener);
  return done;
}

describe.each([
  { label: 'main-thread pace (50 ms)', spacing: 50 },
  { label: 'worker pace (120 ms)', spacing: 120 },
])('calibration pipeline at $label', ({ spacing }) => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    setCalibrationThresholdHandler(null);
  });

  it('collects comfortably more than the 10-sample minimum during OPEN_EYES', async () => {
    await runCalibration(signal(OPEN_LEVEL, [BLINK_PEAK, BLINK_PEAK, BLINK_PEAK]), spacing);
    // 3 s of OPEN_EYES: ~25 samples at worker pace (2 s gave only ~13 live).
    expect(getLastCalibrationResult()!.openSampleCount).toBeGreaterThanOrEqual(20);
  });

  it('does not fall back to defaults for open ~0.05 and three blinks peaking ~0.7', async () => {
    const handler = vi.fn();
    setCalibrationThresholdHandler(handler);
    const done = await runCalibration(signal(OPEN_LEVEL, [BLINK_PEAK, BLINK_PEAK, BLINK_PEAK]), spacing);

    expect(getCalibrationPhase()).toBe('DONE');
    expect(done).toHaveLength(1);

    const result = getLastCalibrationResult();
    expect(result).not.toBeNull();
    expect(result!.fallback).toBeNull();
    expect(result!.usedDefaults).toBe(false);
    expect(result!.closurePeakCount).toBe(3);

    const { blinkThreshold, noiseFloor } = done[0]!;
    expect(noiseFloor).toBeCloseTo(OPEN_LEVEL, 2);
    expect(blinkThreshold).toBeGreaterThan(OPEN_LEVEL);
    expect(blinkThreshold).toBeLessThan(BLINK_PEAK);

    // The registered handler (visionAdapter.setThresholds in the app) gets the same values.
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(blinkThreshold, result!.openThreshold);
    expect(result!.openThreshold).toBeGreaterThan(noiseFloor);
    expect(result!.openThreshold).toBeLessThan(blinkThreshold);
  });

  // Live test 2026-12-01: a player whose blinks peaked ~0.51 got only 2 of 3 peaks
  // because BLINK_NOW counted closures above the default 0.5, and fell back to it.
  // Closures are now detected relative to the player's open baseline.
  it.each([
    { name: 'blinks peaking 0.45 / 0.50 / 0.55', peaks: [0.45, 0.5, 0.55] },
    { name: 'all three blinks peaking ~0.45 (never reach the default 0.5)', peaks: [0.45, 0.46, 0.44] },
    { name: 'blinks peaking ~0.51 (the live-test player)', peaks: [0.51, 0.51, 0.51] },
  ])('calibrates low-peaking blinks below 0.5 with open ~0.06: $name', async ({ peaks }) => {
    const open = 0.06;
    const done = await runCalibration(signal(open, peaks), spacing);

    const result = getLastCalibrationResult()!;
    expect(result.fallback).toBeNull();
    expect(result.closurePeakCount).toBe(3);
    // The 180 ms plateau is longer than either spacing, so each true peak is sampled.
    expect(result.closedMean).toBeCloseTo(peaks.reduce((a, b) => a + b, 0) / peaks.length, 6);

    const { blinkThreshold, noiseFloor } = done[0]!;
    expect(noiseFloor).toBeCloseTo(open, 2);
    expect(blinkThreshold).toBeGreaterThan(open);
    expect(blinkThreshold).toBeLessThan(0.5);
    expect(blinkThreshold).toBeLessThan(Math.min(...peaks));
  });

  it('calibrates when the player blinks only twice of the three asked for', async () => {
    const done = await runCalibration(signal(0.06, [0.5, 0.5]), spacing);
    const result = getLastCalibrationResult()!;
    expect(result.fallback).toBeNull();
    expect(result.closurePeakCount).toBe(2);
    expect(done[0]!.blinkThreshold).toBeLessThan(0.5);
  });

  it('falls back with too-few-closure-peaks when the player blinks only once', async () => {
    await runCalibration(signal(0.06, [0.5]), spacing);
    const result = getLastCalibrationResult()!;
    expect(result.fallback).toBe('too-few-closure-peaks');
    expect(result.closurePeakCount).toBe(1);
  });

  it('still falls back, and says why, when the player never blinks', async () => {
    const done = await runCalibration(() => OPEN_LEVEL, spacing);

    expect(done).toHaveLength(1);
    expect(done[0]!.blinkThreshold).toBe(0.5);
    const result = getLastCalibrationResult();
    expect(result!.usedDefaults).toBe(true);
    expect(result!.fallback).toBe('too-few-closure-peaks');
    expect(result!.closurePeakCount).toBe(0);
  });
});
