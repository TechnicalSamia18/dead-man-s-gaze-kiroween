/**
 * Tests for src/input/voice/volumeClassifier.ts
 * No DOM, MediaPipe, Three.js, or browser APIs — pure logic only.
 *
 * Covers unit cases (2.1) and property-based tests (2.2, 2.3).
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { classifyVolume } from '../src/input/voice/volumeClassifier';
import { SHOUT_RMS_THRESHOLD } from '../src/config/constants';

// ── 2.1 Unit tests ─────────────────────────────────────────────────────────────

describe('classifyVolume — unit cases', () => {
  it('returns { rms: 0, isShouting: false } for an empty array', () => {
    expect(classifyVolume(new Float32Array(0))).toEqual({ rms: 0, isShouting: false });
  });

  it('returns { rms: 0, isShouting: false } for all-zero samples', () => {
    expect(classifyVolume(new Float32Array(1024))).toEqual({ rms: 0, isShouting: false });
  });

  it('returns rms ≈ 0.5 for samples all at 0.5, with isShouting from the threshold', () => {
    const result = classifyVolume(new Float32Array(512).fill(0.5));
    expect(result.rms).toBeCloseTo(0.5, 6);
    expect(result.isShouting).toBe(result.rms >= SHOUT_RMS_THRESHOLD);
  });

  it('clamps rms to 1.0 when samples are above the normal range', () => {
    const result = classifyVolume(new Float32Array(256).fill(2.0));
    expect(result.rms).toBe(1);
    expect(result.isShouting).toBe(true);
  });

  it('computes the expected RMS for mixed positive and negative samples', () => {
    // squares: 0.09, 0.16, 0.01, 0.04 → mean 0.075 → rms = sqrt(0.075)
    const samples = new Float32Array([0.3, -0.4, 0.1, -0.2]);
    const expected = Math.sqrt(
      (samples[0]! ** 2 + samples[1]! ** 2 + samples[2]! ** 2 + samples[3]! ** 2) / 4,
    );
    expect(classifyVolume(samples).rms).toBeCloseTo(expected, 10);
    expect(classifyVolume(samples).rms).toBeCloseTo(Math.sqrt(0.075), 6);
  });

  it('sets isShouting to true for a single sample at exactly SHOUT_RMS_THRESHOLD', () => {
    // Use the float32-stored value so rms equals the threshold as stored.
    const samples = new Float32Array([SHOUT_RMS_THRESHOLD]);
    const stored = samples[0]!;
    const result = classifyVolume(samples);
    expect(result.rms).toBe(stored);
    expect(result.isShouting).toBe(stored >= SHOUT_RMS_THRESHOLD);
    // A float32 rounding of 0.6 is 0.60000002384..., so it is >= the threshold.
    expect(result.isShouting).toBe(true);
  });

  it('sets isShouting to false for a single sample just below the threshold', () => {
    const result = classifyVolume(new Float32Array([SHOUT_RMS_THRESHOLD - 0.001]));
    expect(result.isShouting).toBe(false);
  });
});

describe('classifyVolume — NaN and Infinity samples', () => {
  const inRange = (rms: number): boolean => rms >= 0 && rms <= 1;

  it('treats a single NaN sample as 0', () => {
    expect(classifyVolume(new Float32Array([NaN]))).toEqual({ rms: 0, isShouting: false });
  });

  it('returns rms in [0, 1] for [Infinity]', () => {
    expect(inRange(classifyVolume(new Float32Array([Infinity])).rms)).toBe(true);
  });

  it('returns rms in [0, 1] for [-Infinity]', () => {
    expect(inRange(classifyVolume(new Float32Array([-Infinity])).rms)).toBe(true);
  });

  it('returns rms in [0, 1] for a mix like [0.5, NaN, Infinity]', () => {
    const { rms } = classifyVolume(new Float32Array([0.5, NaN, Infinity]));
    expect(Number.isFinite(rms)).toBe(true);
    expect(inRange(rms)).toBe(true);
  });
});

// ── 2.2 Property 4: isShouting is the exact threshold comparison ──────────────

describe('Property 4: isShouting is the exact threshold comparison', () => {
  it('isShouting === (rms >= SHOUT_RMS_THRESHOLD) for any constant buffer in [0, 1]', () => {
    fc.assert(
      fc.property(
        fc.float({ min: 0, max: 1, noNaN: true }),
        fc.integer({ min: 1, max: 2048 }),
        (v, n) => {
          const result = classifyVolume(new Float32Array(n).fill(v));
          return result.isShouting === result.rms >= SHOUT_RMS_THRESHOLD;
        },
      ),
    );
  });
});

// ── 2.3 Property 5: RMS is always in [0, 1] ───────────────────────────────────

// fc.float() alone almost never produces NaN in short arrays, so with the default
// 100 runs this property passed even against code with no NaN handling. Weighting
// special values equally with ordinary floats puts at least one in most arrays.
const sampleValue = fc.oneof(
  { arbitrary: fc.float({ noNaN: false }), weight: 1 },
  { arbitrary: fc.constantFrom(NaN, Infinity, -Infinity), weight: 1 },
);

describe('Property 5: RMS is always in [0, 1]', () => {
  it('returns 0 <= rms <= 1 for any samples, including NaN, Infinity and empty arrays', () => {
    fc.assert(
      fc.property(fc.array(sampleValue, { maxLength: 2048 }), (values) => {
        const { rms } = classifyVolume(Float32Array.from(values));
        return rms >= 0 && rms <= 1;
      }),
    );
  });
});
