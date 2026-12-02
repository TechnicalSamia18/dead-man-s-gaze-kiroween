/**
 * Tests for src/input/vision/headYaw.ts
 * Validates: Requirements 2 (Head Yaw module)
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { clamp, extractYaw, smoothYaw } from '../src/input/vision/headYaw';
import { HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD } from '../src/config/constants';

// SMOOTHING_ALPHA is not exported, but its value is defined as 0.25 in headYaw.ts
const SMOOTHING_ALPHA = 0.25;

describe('clamp', () => {
  it('clamps values below the minimum to HEAD_YAW_MIN_RAD', () => {
    expect(clamp(HEAD_YAW_MIN_RAD - 1)).toBe(HEAD_YAW_MIN_RAD);
  });

  it('clamps values above the maximum to HEAD_YAW_MAX_RAD', () => {
    expect(clamp(HEAD_YAW_MAX_RAD + 1)).toBe(HEAD_YAW_MAX_RAD);
  });

  it('leaves values inside the range unchanged (zero)', () => {
    expect(clamp(0)).toBe(0);
  });
});

describe('smoothYaw', () => {
  it('applies exponential low-pass filter: smoothYaw(0, 1) = SMOOTHING_ALPHA', () => {
    const result = smoothYaw(0, 1);
    const expected = SMOOTHING_ALPHA * 1 + (1 - SMOOTHING_ALPHA) * 0;
    expect(result).toBeCloseTo(expected, 10);
  });
});

describe('extractYaw', () => {
  it('extracts yaw as Math.atan2(m[8], m[10]) from a 4×4 matrix', () => {
    // Identity matrix: m[8]=0, m[10]=1 → atan2(0, 1) = 0
    const identity = new Float32Array(16);
    identity[0] = 1;
    identity[5] = 1;
    identity[10] = 1;
    identity[15] = 1;
    expect(extractYaw(identity)).toBeCloseTo(0, 10);
  });

  it('works with a plain number[] matrix', () => {
    // m[8]=0, m[10]=1 → atan2(0, 1) = 0
    const m = Array(16).fill(0) as number[];
    m[8] = 0;
    m[10] = 1;
    expect(extractYaw(m)).toBeCloseTo(0, 10);
  });

  it('extracts a non-zero yaw correctly (negated MediaPipe yaw)', () => {
    const m = Array(16).fill(0) as number[];
    // MediaPipe yaw atan2(1, 0) = π/2; the game convention is its negation.
    m[8] = 1;
    m[10] = 0;
    expect(extractYaw(m)).toBeCloseTo(-Math.PI / 2, 10);
  });

  it('matches the game convention: positive = head turned to the player\u2019s right', () => {
    // A face turned by angle a about Y has m[8] = sin(a), m[10] = cos(a) in
    // MediaPipe's matrix. With an unmirrored webcam, a > 0 is the player
    // turning to their own LEFT (confirmed live), so extractYaw must give < 0,
    // and turning right (a < 0) must give > 0, like a positive player heading.
    const facing = (a: number): number[] => {
      const m = Array(16).fill(0) as number[];
      m[8] = Math.sin(a);
      m[10] = Math.cos(a);
      return m;
    };
    expect(extractYaw(facing(0.4))).toBeCloseTo(-0.4, 10); // head turned left
    expect(extractYaw(facing(-0.4))).toBeCloseTo(0.4, 10); // head turned right
  });
});

// ── Property-based tests ──────────────────────────────────────────────────────

describe('clamp — property: output always within [HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD]', () => {
  /**
   * Validates: Requirements 2 — Clamp invariant
   * For any finite angle, clamp(angle) must lie within the valid head-yaw range.
   */
  it('clamp invariant holds for all finite doubles', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), (angle) => {
        const result = clamp(angle);
        return result >= HEAD_YAW_MIN_RAD && result <= HEAD_YAW_MAX_RAD;
      }),
    );
  });
});