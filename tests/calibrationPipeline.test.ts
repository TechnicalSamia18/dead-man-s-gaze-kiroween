/**
 * Integration test for the calibration pipeline in src/input/calibration/calibration.ts.
 *
 * Unlike calibration.test.ts (which tests the pure computeThresholds), this drives
 * the real routine: startCalibration() with fake timers, frame-by-frame samples
 * through onCalibrationSample() exactly as visionAdapter feeds them, and the real
 * CALIBRATION_DONE on eventBus. No camera, MediaPipe runtime or DOM.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventBus } from '../src/input/events';
import type { CalibrationDoneEvent } from '../src/input/events';
import {
  getCalibrationPhase,
  getLastCalibrationResult,
  onCalibrationSample,
  setCalibrationThresholdHandler,
  startCalibration,
} from '../src/input/calibration/calibration';

const FRAME_MS = 33; // ~30 Hz, the vision adapter's detection rate
const OPEN_LEVEL = 0.05;
const BLINK_PEAK = 0.7;
/** Blink centres (ms after start), all inside BLINK_NOW (2–5 s). */
const BLINK_CENTRES_MS = [2600, 3400, 4200];
const BLINK_HALF_WIDTH_MS = 120;

/** Realistic eyeBlink score: open level, with triangular blinks peaking at BLINK_PEAK. */
function scoreAt(t: number): number {
  for (const centre of BLINK_CENTRES_MS) {
    const d = Math.abs(t - centre);
    if (d < BLINK_HALF_WIDTH_MS) {
      return OPEN_LEVEL + (BLINK_PEAK - OPEN_LEVEL) * (1 - d / BLINK_HALF_WIDTH_MS);
    }
  }
  return OPEN_LEVEL;
}

/** Runs a whole calibration, feeding one sample per frame like the vision loop. */
async function runCalibration(sample: (t: number) => number): Promise<CalibrationDoneEvent[]> {
  const done: CalibrationDoneEvent[] = [];
  const listener = (e: CalibrationDoneEvent): void => {
    done.push(e);
  };
  eventBus.on<CalibrationDoneEvent>('CALIBRATION_DONE', listener);

  const finished = startCalibration();
  for (let t = 0; t <= 5500; t += FRAME_MS) {
    onCalibrationSample(sample(t));
    vi.advanceTimersByTime(FRAME_MS);
  }
  await finished;

  eventBus.off<CalibrationDoneEvent>('CALIBRATION_DONE', listener);
  return done;
}

describe('calibration pipeline (startCalibration → onCalibrationSample → CALIBRATION_DONE)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    setCalibrationThresholdHandler(null);
  });

  it('does not fall back to defaults for open ~0.05 and three blinks peaking ~0.7', async () => {
    const handler = vi.fn();
    setCalibrationThresholdHandler(handler);
    const done = await runCalibration(scoreAt);

    expect(getCalibrationPhase()).toBe('DONE');
    expect(done).toHaveLength(1);

    const result = getLastCalibrationResult();
    expect(result).not.toBeNull();
    expect(result!.fallback).toBeNull();
    expect(result!.usedDefaults).toBe(false);
    expect(result!.closurePeakCount).toBe(3);
    expect(result!.openSampleCount).toBeGreaterThanOrEqual(10);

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

  it('still falls back, and says why, when the player never blinks', async () => {
    const done = await runCalibration(() => OPEN_LEVEL);

    expect(done).toHaveLength(1);
    expect(done[0]!.blinkThreshold).toBe(0.5);
    const result = getLastCalibrationResult();
    expect(result!.usedDefaults).toBe(true);
    expect(result!.fallback).toBe('too-few-closure-peaks');
    expect(result!.closurePeakCount).toBe(0);
  });
});
