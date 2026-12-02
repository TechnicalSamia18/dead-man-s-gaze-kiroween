/**
 * Detection rate vs. blink timing.
 *
 * The vision adapter samples the blink score at most every DETECTION_INTERVAL_MS.
 * This drives the real (pure) blink reducer with step-shaped blinks sampled at
 * that interval, at every phase offset, to pin down which blinks are guaranteed
 * to be detected. No camera or MediaPipe runtime is used.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { blinkReducer, makeInitialState } from '../src/input/vision/blinkReducer';
import { DETECTION_INTERVAL_MS } from '../src/input/vision/visionAdapter';
import { BLINK_MIN_MS } from '../src/config/constants';

const T = DETECTION_INTERVAL_MS;
const OPEN = 0.05;
const CLOSED = 0.9;
const START = 1000; // blink start (ms)

/** Samples taken during the closure [START, START + duration). */
function samplesInside(phase: number, duration: number): number {
  let n = 0;
  for (let t = phase; t < START + duration + T; t += T) {
    if (t >= START && t < START + duration) n++;
  }
  return n;
}

/** Runs the reducer over one step-shaped blink sampled every `interval` ms; returns BLINK count. */
function blinksDetected(phase: number, duration: number, interval: number = T): number {
  let state = makeInitialState();
  let blinks = 0;
  for (let t = phase; t < START + duration + 4 * interval; t += interval) {
    const score = t >= START && t < START + duration ? CLOSED : OPEN;
    const { state: next, events } = blinkReducer(state, score, t);
    state = next;
    blinks += events.filter((e) => e.type === 'BLINK').length;
  }
  return blinks;
}

describe(`detection every ${T} ms vs. blink timing`, () => {
  it('detection interval is 50 ms (20 detections per second)', () => {
    expect(T).toBe(50);
  });

  it('any closure of at least 2 × interval gets ≥ 2 samples and exactly one BLINK, at every phase', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: T - 1 }),
        fc.integer({ min: 2 * T, max: 400 }), // natural blinks are ~100–400 ms
        (phase, duration) => samplesInside(phase, duration) >= 2 && blinksDetected(phase, duration) === 1,
      ),
    );
  });

  it(`a closure of exactly BLINK_MIN_MS (${BLINK_MIN_MS} ms) is NOT guaranteed 2 samples at this rate`, () => {
    // Guaranteeing 2 samples needs interval ≤ BLINK_MIN_MS / 2 (30 ms). At 50 ms some
    // phases see only one sample, so such a short blink can be missed.
    const minSamples = Math.min(...Array.from({ length: T }, (_, phase) => samplesInside(phase, BLINK_MIN_MS)));
    expect(minSamples).toBe(1);
    const missedAtSomePhase = Array.from({ length: T }, (_, phase) => blinksDetected(phase, BLINK_MIN_MS)).some(
      (n) => n === 0,
    );
    expect(missedAtSomePhase).toBe(true);
  });
});

// The vision worker's detections arrive at its round-trip pace (~110–125 ms on the
// test laptop), independent of the render frame rate.
describe('worker-paced detection (~120 ms between samples)', () => {
  const W = 120;
  it('any closure at least as long as the sample spacing is detected exactly once', () => {
    // With spacing ≥ BLINK_MIN_MS, one closed sample is enough: the next (open)
    // sample comes ≥ BLINK_MIN_MS later, so the reducer counts a valid blink.
    expect(W).toBeGreaterThanOrEqual(BLINK_MIN_MS);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: W - 1 }), fc.integer({ min: W, max: 400 }), (phase, duration) =>
        blinksDetected(phase, duration, W) === 1,
      ),
    );
  });

  it('a 100 ms blink can be missed at this spacing (shorter than one interval)', () => {
    const missed = Array.from({ length: W }, (_, phase) => blinksDetected(phase, 100, W)).some((n) => n === 0);
    expect(missed).toBe(true);
  });
});
