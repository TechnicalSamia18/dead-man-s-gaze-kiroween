/**
 * Tests for src/input/vision/blinkReducer.ts
 * No DOM, MediaPipe, or Three.js imports — pure logic only.
 *
 * Validates: Requirements REQ-04, REQ-05, REQ-06, REQ-09, REQ-12
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  BLINK_MAX_MS,
  BLINK_MIN_MS,
  DOUBLE_BLINK_WINDOW_MS,
  LONG_CLOSE_THRESHOLD_MS,
} from '../src/config/constants';
import {
  DEFAULT_CLOSE_THRESHOLD,
  DEFAULT_OPEN_THRESHOLD,
  blinkReducer,
  makeInitialState,
} from '../src/input/vision/blinkReducer';
import type { BlinkState } from '../src/input/vision/blinkReducer';
import type { GameEvent, BlinkEvent, LongCloseEvent, DoubleBinkEvent } from '../src/input/events';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isBlinkEvent(e: GameEvent): e is BlinkEvent {
  return e.type === 'BLINK';
}

function isLongCloseEvent(e: GameEvent): e is LongCloseEvent {
  return e.type === 'LONG_CLOSE';
}

function isDoubleBlinkEvent(e: GameEvent): e is DoubleBinkEvent {
  return e.type === 'DOUBLE_BLINK';
}

/**
 * Run the reducer over a full sequence of (score, timestamp) frames.
 * Timestamps must be strictly increasing.
 */
function runSequence(
  frames: ReadonlyArray<{ score: number; timestamp: number }>,
  initial?: BlinkState,
): GameEvent[] {
  let state = initial ?? makeInitialState();
  const allEvents: GameEvent[] = [];
  for (const frame of frames) {
    const result = blinkReducer(state, frame.score, frame.timestamp);
    allEvents.push(...result.events);
    state = result.state;
  }
  return allEvents;
}

/**
 * Simulate a single closure: eye closes at startMs, stays closed for durationMs, then opens.
 */
function simulateClosure(
  initial: BlinkState,
  startMs: number,
  durationMs: number,
): { finalState: BlinkState; events: GameEvent[] } {
  const r1 = blinkReducer(initial, DEFAULT_CLOSE_THRESHOLD, startMs);
  const r2 = blinkReducer(r1.state, DEFAULT_OPEN_THRESHOLD - 0.01, startMs + durationMs);
  return { finalState: r2.state, events: [...r1.events, ...r2.events] };
}

/**
 * Simulate a closure that hits LONG_CLOSE_ACTIVE.
 * Three frames: close → at LONG_CLOSE_THRESHOLD_MS → open.
 */
function simulateLongClosure(
  initial: BlinkState,
  startMs: number,
  totalDurationMs: number,
): { finalState: BlinkState; events: GameEvent[] } {
  const r1 = blinkReducer(initial, DEFAULT_CLOSE_THRESHOLD, startMs);
  const r2 = blinkReducer(r1.state, DEFAULT_CLOSE_THRESHOLD, startMs + LONG_CLOSE_THRESHOLD_MS);
  const r3 = blinkReducer(r2.state, DEFAULT_OPEN_THRESHOLD - 0.01, startMs + totalDurationMs);
  return { finalState: r3.state, events: [...r1.events, ...r2.events, ...r3.events] };
}

// ─── Unit Tests ───────────────────────────────────────────────────────────────

describe('makeInitialState', () => {
  it('uses DEFAULT_CLOSE_THRESHOLD and DEFAULT_OPEN_THRESHOLD when called with no arguments', () => {
    const s = makeInitialState();
    expect(s.closeThreshold).toBe(DEFAULT_CLOSE_THRESHOLD);
    expect(s.openThreshold).toBe(DEFAULT_OPEN_THRESHOLD);
  });

  it('uses provided thresholds when called with arguments', () => {
    const s = makeInitialState(0.6, 0.3);
    expect(s.closeThreshold).toBe(0.6);
    expect(s.openThreshold).toBe(0.3);
  });

  it('starts in OPEN phase with no lastBlinkMs', () => {
    const s = makeInitialState();
    expect(s.phase.tag).toBe('OPEN');
    expect(s.lastBlinkMs).toBeNull();
  });
});

describe('blinkReducer — sub-minimum closure', () => {
  it('emits nothing for a closure of BLINK_MIN_MS - 1 ms', () => {
    const { events } = simulateClosure(makeInitialState(), 1000, BLINK_MIN_MS - 1);
    expect(events).toHaveLength(0);
  });
});

describe('blinkReducer — valid blinks', () => {
  it('emits one BLINK for a closure of exactly BLINK_MIN_MS ms', () => {
    const { events } = simulateClosure(makeInitialState(), 1000, BLINK_MIN_MS);
    expect(events).toHaveLength(1);
    const e = events[0];
    expect(e?.type).toBe('BLINK');
    if (e && isBlinkEvent(e)) {
      expect(e.durationMs).toBe(BLINK_MIN_MS);
    }
  });

  it('emits one BLINK for a closure of BLINK_MAX_MS - 1 ms', () => {
    const { events } = simulateClosure(makeInitialState(), 1000, BLINK_MAX_MS - 1);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('BLINK');
  });
});

describe('blinkReducer — long close', () => {
  it('emits LONG_CLOSE active:true then active:false with no BLINK for a long closure', () => {
    const { events } = simulateLongClosure(makeInitialState(), 1000, LONG_CLOSE_THRESHOLD_MS + 100);

    expect(events).toHaveLength(2);

    const e0 = events[0];
    const e1 = events[1];
    expect(e0?.type).toBe('LONG_CLOSE');
    expect(e1?.type).toBe('LONG_CLOSE');

    if (e0 && isLongCloseEvent(e0)) {
      expect(e0.active).toBe(true);
      expect(e0.durationMs).toBe(LONG_CLOSE_THRESHOLD_MS);
    }
    if (e1 && isLongCloseEvent(e1)) {
      expect(e1.active).toBe(false);
    }

    expect(events.some(isBlinkEvent)).toBe(false);
  });
});

describe('blinkReducer — double blink', () => {
  it('produces BLINK, BLINK, DOUBLE_BLINK for two blinks within DOUBLE_BLINK_WINDOW_MS', () => {
    const state0 = makeInitialState();

    // First blink at t=1000
    const r1close = blinkReducer(state0, DEFAULT_CLOSE_THRESHOLD, 1000);
    const r1open = blinkReducer(r1close.state, DEFAULT_OPEN_THRESHOLD - 0.01, 1000 + BLINK_MIN_MS);

    // Second blink starts 10ms after first ends, still within the double-blink window
    const secondStart = 1000 + BLINK_MIN_MS + 10;
    const r2close = blinkReducer(r1open.state, DEFAULT_CLOSE_THRESHOLD, secondStart);
    const r2open = blinkReducer(
      r2close.state,
      DEFAULT_OPEN_THRESHOLD - 0.01,
      secondStart + BLINK_MIN_MS,
    );

    const allEvents = [
      ...r1close.events,
      ...r1open.events,
      ...r2close.events,
      ...r2open.events,
    ];

    const types = allEvents.map((e) => e.type);
    expect(types).toEqual(['BLINK', 'BLINK', 'DOUBLE_BLINK']);
  });

  it('produces only two BLINKs (no DOUBLE_BLINK) when gap exceeds DOUBLE_BLINK_WINDOW_MS', () => {
    const state0 = makeInitialState();

    // First blink at t=1000
    const r1close = blinkReducer(state0, DEFAULT_CLOSE_THRESHOLD, 1000);
    const r1open = blinkReducer(r1close.state, DEFAULT_OPEN_THRESHOLD - 0.01, 1000 + BLINK_MIN_MS);

    // Second blink starts DOUBLE_BLINK_WINDOW_MS + 1 ms after the first blink timestamp
    const secondStart = 1000 + BLINK_MIN_MS + DOUBLE_BLINK_WINDOW_MS + 1;
    const r2close = blinkReducer(r1open.state, DEFAULT_CLOSE_THRESHOLD, secondStart);
    const r2open = blinkReducer(
      r2close.state,
      DEFAULT_OPEN_THRESHOLD - 0.01,
      secondStart + BLINK_MIN_MS,
    );

    const allEvents = [
      ...r1close.events,
      ...r1open.events,
      ...r2close.events,
      ...r2open.events,
    ];

    const types = allEvents.map((e) => e.type);
    expect(types).toEqual(['BLINK', 'BLINK']);
    expect(types).not.toContain('DOUBLE_BLINK');
  });
});

// ─── Property-Based Tests ─────────────────────────────────────────────────────

/**
 * Arbitrary for a score sequence with strictly increasing timestamps.
 * Scores are in [0,1]. Timestamps start at 1 and advance by 1–100 ms per step.
 */
const frameSequenceArb = fc
  .array(
    fc.record({
      score: fc.double({ min: 0, max: 1, noNaN: true }),
      dtMs: fc.integer({ min: 1, max: 100 }),
    }),
    { minLength: 1, maxLength: 200 },
  )
  .map((items) => {
    let t = 0;
    return items.map(({ score, dtMs }) => {
      t += dtMs;
      return { score, timestamp: t };
    });
  });

describe('Property: No BLINK without a preceding close', () => {
  /**
   * Validates: Requirements REQ-04
   *
   * For every BLINK event produced, there must have been at least one frame
   * where score >= closeThreshold before that event was emitted.
   */
  it('every BLINK is preceded by at least one frame with score >= closeThreshold', () => {
    fc.assert(
      fc.property(frameSequenceArb, (frames) => {
        const closeThreshold = DEFAULT_CLOSE_THRESHOLD;
        let state = makeInitialState();

        for (let i = 0; i < frames.length; i++) {
          const frame = frames[i];
          if (!frame) continue;
          const result = blinkReducer(state, frame.score, frame.timestamp);

          if (result.events.some(isBlinkEvent)) {
            const anyCloseFrame = frames.slice(0, i + 1).some((f) => f.score >= closeThreshold);
            if (!anyCloseFrame) return false;
          }

          state = result.state;
        }
        return true;
      }),
    );
  });
});

describe('Property: No events for sub-minimum closures', () => {
  /**
   * Validates: Requirements REQ-04
   *
   * A closure whose total duration is strictly less than BLINK_MIN_MS produces no events.
   */
  it('sub-minimum closures produce no emitted events', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: BLINK_MIN_MS - 1 }),
        fc.integer({ min: 1000, max: 100000 }),
        (durationMs, startMs) => {
          const events = runSequence([
            { score: DEFAULT_CLOSE_THRESHOLD, timestamp: startMs },
            { score: DEFAULT_OPEN_THRESHOLD - 0.01, timestamp: startMs + durationMs },
          ]);
          return events.length === 0;
        },
      ),
    );
  });
});

describe('Property: BLINK and LONG_CLOSE are mutually exclusive per closure', () => {
  /**
   * Validates: Requirements REQ-04, REQ-05
   *
   * No single closure should produce both a BLINK event and a LONG_CLOSE active:true.
   */
  it('no closure produces both a BLINK and a LONG_CLOSE event', () => {
    fc.assert(
      fc.property(frameSequenceArb, (frames) => {
        let state = makeInitialState();
        let closureEvents: GameEvent[] = [];
        let inClosure = false;

        for (const frame of frames) {
          const prevPhaseTag = state.phase.tag;
          const result = blinkReducer(state, frame.score, frame.timestamp);
          const nextPhaseTag = result.state.phase.tag;

          // Entering a closure
          if (!inClosure && (nextPhaseTag === 'CLOSING' || nextPhaseTag === 'LONG_CLOSE_ACTIVE')) {
            inClosure = true;
            closureEvents = [];
          }

          closureEvents.push(...result.events);

          // Closure ended: returning to OPEN from a non-OPEN phase
          if (inClosure && nextPhaseTag === 'OPEN' && prevPhaseTag !== 'OPEN') {
            const hasBlink = closureEvents.some(isBlinkEvent);
            const hasLongCloseActive = closureEvents
              .filter(isLongCloseEvent)
              .some((e) => e.active === true);

            if (hasBlink && hasLongCloseActive) return false;

            inClosure = false;
            closureEvents = [];
          }

          state = result.state;
        }

        return true;
      }),
    );
  });
});

describe('Property: LONG_CLOSE pairing', () => {
  /**
   * Validates: Requirements REQ-05
   *
   * LONG_CLOSE events must alternate active:true → active:false,
   * never two consecutive true values, and never false before first true.
   */
  it('LONG_CLOSE events are always properly paired in order', () => {
    fc.assert(
      fc.property(frameSequenceArb, (frames) => {
        const events = runSequence(frames);
        const longCloseEvents = events.filter(isLongCloseEvent);

        if (longCloseEvents.length === 0) return true;

        // Must start with active:true
        if (longCloseEvents[0]?.active !== true) return false;

        // Must alternate true (even) → false (odd)
        for (let i = 0; i < longCloseEvents.length; i++) {
          const expectedActive = i % 2 === 0;
          if (longCloseEvents[i]?.active !== expectedActive) return false;
        }

        return true;
      }),
    );
  });
});

describe('Property: DOUBLE_BLINK ordering and window', () => {
  /**
   * Validates: Requirements REQ-06
   *
   * Every DOUBLE_BLINK must be immediately preceded by a BLINK,
   * and there must be an earlier BLINK within DOUBLE_BLINK_WINDOW_MS.
   * Order is always: … BLINK BLINK DOUBLE_BLINK.
   */
  it('every DOUBLE_BLINK is immediately preceded by a BLINK and has an earlier BLINK in window', () => {
    fc.assert(
      fc.property(frameSequenceArb, (frames) => {
        const events = runSequence(frames);

        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          if (!ev || !isDoubleBlinkEvent(ev)) continue;

          // Must be immediately preceded by a BLINK
          if (i === 0) return false;
          const preceding = events[i - 1];
          if (!preceding || !isBlinkEvent(preceding)) return false;

          const triggeringBlink = preceding;

          // There must be an earlier BLINK within DOUBLE_BLINK_WINDOW_MS
          let foundEarlierBlink = false;
          for (let j = 0; j < i - 1; j++) {
            const candidate = events[j];
            if (candidate && isBlinkEvent(candidate)) {
              if (triggeringBlink.timestamp - candidate.timestamp <= DOUBLE_BLINK_WINDOW_MS) {
                foundEarlierBlink = true;
                break;
              }
            }
          }
          if (!foundEarlierBlink) return false;

          // DOUBLE_BLINK timestamp must equal the triggering BLINK timestamp
          if (ev.timestamp !== triggeringBlink.timestamp) return false;
        }

        return true;
      }),
    );
  });
});
