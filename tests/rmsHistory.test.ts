/**
 * Tests for src/input/voice/rmsHistory.ts
 * Pure logic only: ring buffer of rms samples and peak over a time window.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { clearRmsHistory, createRmsHistory, peakRms, pushRms } from '../src/input/voice/rmsHistory';

describe('rmsHistory — unit cases', () => {
  it('returns 0 when empty', () => {
    expect(peakRms(createRmsHistory(8), 1000, 1500)).toBe(0);
  });

  it('finds the loud part of an utterance after the speaker has stopped', () => {
    // 10 Hz polling: speech at 0.4–0.5, then silence while Chrome finalises.
    const h = createRmsHistory(32);
    const samples = [0.02, 0.35, 0.48, 0.42, 0.3, 0.01, 0.0, 0.004];
    samples.forEach((rms, i) => pushRms(h, i * 100, rms));
    const now = (samples.length - 1) * 100;
    expect(peakRms(h, now, 1500)).toBeCloseTo(0.48);
  });

  it('ignores samples older than the window', () => {
    const h = createRmsHistory(32);
    pushRms(h, 0, 0.9); // loud, but 2 s ago
    pushRms(h, 1900, 0.2);
    pushRms(h, 2000, 0.1);
    expect(peakRms(h, 2000, 1500)).toBeCloseTo(0.2);
  });

  it('includes a sample exactly at the window edge', () => {
    const h = createRmsHistory(4);
    pushRms(h, 500, 0.7);
    expect(peakRms(h, 2000, 1500)).toBeCloseTo(0.7);
  });

  it('overwrites the oldest sample when full', () => {
    const h = createRmsHistory(3);
    pushRms(h, 0, 0.9);
    pushRms(h, 10, 0.1);
    pushRms(h, 20, 0.2);
    pushRms(h, 30, 0.3); // evicts the 0.9
    expect(h.size).toBe(3);
    expect(peakRms(h, 30, 1000)).toBeCloseTo(0.3);
  });

  it('sanitises NaN, Infinity and out-of-range values into [0, 1]', () => {
    const h = createRmsHistory(4);
    pushRms(h, 0, NaN);
    pushRms(h, 1, -0.5);
    expect(peakRms(h, 1, 100)).toBe(0);
    pushRms(h, 2, Infinity);
    expect(peakRms(h, 2, 100)).toBe(0);
    pushRms(h, 3, 1.7);
    expect(peakRms(h, 3, 100)).toBe(1);
  });

  it('is empty again after clearRmsHistory', () => {
    const h = createRmsHistory(4);
    pushRms(h, 0, 0.5);
    clearRmsHistory(h);
    expect(h.size).toBe(0);
    expect(peakRms(h, 0, 1000)).toBe(0);
  });
});

describe('rmsHistory — properties', () => {
  // Monotonic timestamps (non-decreasing steps) with arbitrary rms values,
  // including NaN, ±Infinity and values outside [0, 1].
  const sampleArb = fc.record({
    dt: fc.integer({ min: 0, max: 400 }),
    rms: fc.oneof(
      { arbitrary: fc.double({ min: 0, max: 1, noNaN: true }), weight: 3 },
      { arbitrary: fc.double({ noNaN: false }), weight: 1 },
    ),
  });

  it('peak is >= every sample still stored and in the window, equals their max, and is in [0, 1]', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 40 }),
        fc.array(sampleArb, { maxLength: 120 }),
        fc.integer({ min: 0, max: 5000 }),
        (capacity, samples, windowMs) => {
          const h = createRmsHistory(capacity);
          const model: { t: number; v: number }[] = [];
          let t = 0;
          for (const s of samples) {
            t += s.dt;
            pushRms(h, t, s.rms);
            model.push({ t, v: Number.isFinite(s.rms) ? Math.max(0, Math.min(1, s.rms)) : 0 });
          }
          const now = t;
          const peak = peakRms(h, now, windowMs);

          // Samples the ring buffer still holds: the last `capacity` pushes.
          const inWindow = model.slice(-capacity).filter((s) => s.t >= now - windowMs && s.t <= now);
          const expected = inWindow.reduce((m, s) => Math.max(m, s.v), 0);

          return (
            peak >= 0 &&
            peak <= 1 &&
            inWindow.every((s) => peak >= s.v) &&
            peak === expected
          );
        },
      ),
    );
  });
});
