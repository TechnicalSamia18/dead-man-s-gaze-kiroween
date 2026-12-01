/**
 * Tests for src/input/calibration/calibration.ts
 * No DOM, MediaPipe, Three.js, or eventBus — only the pure computeThresholds export.
 *
 * Validates: threshold maths, fallback behaviour, and fast-check invariants.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { DEFAULT_CLOSE_THRESHOLD, DEFAULT_OPEN_THRESHOLD } from '../src/input/vision/blinkReducer';
import { computeThresholds, getCalibrationPhase } from '../src/input/calibration/calibration';

// ─── Unit tests ───────────────────────────────────────────────────────────────

describe('computeThresholds — normal data', () => {
  // Build a stable set of samples: 20 open readings at 0.1, 5 closure peaks at 0.9
  const openScores = Array<number>(20).fill(0.1);
  const closedPeaks = Array<number>(5).fill(0.9);

  it('does not use defaults', () => {
    expect(computeThresholds(openScores, closedPeaks).usedDefaults).toBe(false);
  });

  it('blinkThreshold is midpoint of open and closed means', () => {
    // openMean = 0.1, closedMean = 0.9 → midpoint = 0.5
    expect(computeThresholds(openScores, closedPeaks).blinkThreshold).toBeCloseTo(0.5);
  });

  it('noiseFloor equals open mean', () => {
    expect(computeThresholds(openScores, closedPeaks).noiseFloor).toBeCloseTo(0.1);
  });

  it('openThreshold is 40% of the way from noiseFloor to blinkThreshold', () => {
    // noiseFloor=0.1, blinkThreshold=0.5 → 0.1 + (0.5-0.1)*0.4 = 0.26
    expect(computeThresholds(openScores, closedPeaks).openThreshold).toBeCloseTo(0.26);
  });

  it('openThreshold is strictly less than blinkThreshold', () => {
    const r = computeThresholds(openScores, closedPeaks);
    expect(r.openThreshold).toBeLessThan(r.blinkThreshold);
  });
});

describe('computeThresholds — fallback on too few readings', () => {
  it('falls back when open scores are fewer than 10', () => {
    const r = computeThresholds(Array<number>(9).fill(0.1), Array<number>(5).fill(0.9));
    expect(r.usedDefaults).toBe(true);
    expect(r.blinkThreshold).toBe(DEFAULT_CLOSE_THRESHOLD);
    expect(r.noiseFloor).toBe(DEFAULT_OPEN_THRESHOLD);
    expect(r.openThreshold).toBe(DEFAULT_OPEN_THRESHOLD);
  });

  it('falls back when closure peaks are fewer than 2', () => {
    const r = computeThresholds(Array<number>(20).fill(0.1), Array<number>(1).fill(0.9));
    expect(r.usedDefaults).toBe(true);
    expect(r.blinkThreshold).toBe(DEFAULT_CLOSE_THRESHOLD);
  });

  it('does not fall back with exactly 2 closure peaks (one of the 3 asked-for blinks missed)', () => {
    const r = computeThresholds(Array<number>(20).fill(0.1), Array<number>(2).fill(0.9));
    expect(r.usedDefaults).toBe(false);
    expect(r.fallback).toBeNull();
  });

  it('falls back on completely empty arrays', () => {
    const r = computeThresholds([], []);
    expect(r.usedDefaults).toBe(true);
  });

  it('falls back when closedMean - openMean < 0.15 (insufficient separation)', () => {
    // Both means ≈ 0.5 — separation ≈ 0.05, below MIN_CALIBRATION_SEPARATION
    const opens = Array<number>(10).fill(0.48);
    const peaks = Array<number>(3).fill(0.53);
    const r = computeThresholds(opens, peaks);
    expect(r.usedDefaults).toBe(true);
    expect(r.blinkThreshold).toBe(DEFAULT_CLOSE_THRESHOLD);
  });

  it('does not fall back when closedMean - openMean >= 0.15', () => {
    const opens = Array<number>(10).fill(0.2);
    const peaks = Array<number>(3).fill(0.4); // separation = 0.2 >= 0.15
    const r = computeThresholds(opens, peaks);
    expect(r.usedDefaults).toBe(false);
  });
});

// ─── Property-based tests ─────────────────────────────────────────────────────

// Full [0, 1] range for both inputs — separation guard inside computeThresholds
// ensures the formula never collapses regardless of what fast-check generates.
// Properties hold unconditionally: no usedDefaults guard needed.
const openArr = fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 10 });
const peakArr = fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 2 });

describe('computeThresholds — fast-check properties (full [0,1] range)', () => {
  it('openThreshold < blinkThreshold for any inputs (unconditional)', () => {
    fc.assert(
      fc.property(openArr, peakArr, (opens, peaks) => {
        const r = computeThresholds(opens, peaks);
        return r.openThreshold < r.blinkThreshold;
      }),
    );
  });

  it('both thresholds stay within [0, 1] for any inputs (unconditional)', () => {
    fc.assert(
      fc.property(openArr, peakArr, (opens, peaks) => {
        const r = computeThresholds(opens, peaks);
        return (
          r.blinkThreshold >= 0 &&
          r.blinkThreshold <= 1 &&
          r.openThreshold >= 0 &&
          r.openThreshold <= 1
        );
      }),
    );
  });

  it('blinkThreshold lies between open mean and closed mean when not using defaults', () => {
    fc.assert(
      fc.property(openArr, peakArr, (opens, peaks) => {
        const r = computeThresholds(opens, peaks);
        if (r.usedDefaults) return true; // separation guard fired — defaults are always valid
        const openMean = opens.reduce((a, b) => a + b, 0) / opens.length;
        const closedMean = peaks.reduce((a, b) => a + b, 0) / peaks.length;
        const lo = Math.min(openMean, closedMean);
        const hi = Math.max(openMean, closedMean);
        return r.blinkThreshold >= lo && r.blinkThreshold <= hi;
      }),
    );
  });
});

describe('getCalibrationPhase — initial state', () => {
  it("returns 'IDLE' before calibration has ever run, not 'DONE'", () => {
    expect(getCalibrationPhase()).toBe('IDLE');
  });
});
