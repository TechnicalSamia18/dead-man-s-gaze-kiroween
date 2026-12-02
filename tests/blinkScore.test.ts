/**
 * Tests for src/input/vision/blinkScore.ts
 * Pure logic shared by the main-thread detector and the vision worker.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { averageBlinkScore } from '../src/input/vision/blinkScore';

const cat = (categoryName: string, score: number) => ({ categoryName, score });

describe('averageBlinkScore', () => {
  it('averages eyeBlinkLeft and eyeBlinkRight', () => {
    expect(averageBlinkScore([cat('eyeBlinkLeft', 0.2), cat('eyeBlinkRight', 0.6)])).toBeCloseTo(0.4);
  });

  it('ignores other blendshapes', () => {
    expect(
      averageBlinkScore([cat('browDownLeft', 0.9), cat('eyeBlinkLeft', 0.1), cat('jawOpen', 0.8), cat('eyeBlinkRight', 0.3)]),
    ).toBeCloseTo(0.2);
  });

  it('uses the one eye present if only one is', () => {
    expect(averageBlinkScore([cat('eyeBlinkLeft', 0.7)])).toBeCloseTo(0.7);
    expect(averageBlinkScore([cat('eyeBlinkRight', 0.5)])).toBeCloseTo(0.5);
  });

  it('returns 0 when neither eye is present', () => {
    expect(averageBlinkScore([])).toBe(0);
    expect(averageBlinkScore([cat('jawOpen', 0.9)])).toBe(0);
  });

  it('always lies between the two eye scores', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (l, r) => {
        const s = averageBlinkScore([cat('eyeBlinkLeft', l), cat('eyeBlinkRight', r)]);
        return s >= Math.min(l, r) - 1e-12 && s <= Math.max(l, r) + 1e-12;
      }),
    );
  });
});
