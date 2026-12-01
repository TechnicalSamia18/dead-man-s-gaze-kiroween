/**
 * Pure blink reducer — zero DOM, MediaPipe, Three.js, or eventBus imports.
 * This is the single source of truth for blink state transitions and event emission.
 * The MediaPipe adapter drives this reducer each detection cycle.
 */

import type { BlinkEvent, DoubleBinkEvent, GameEvent, LongCloseEvent } from '../events';
import {
  BLINK_MAX_MS,
  BLINK_MIN_MS,
  DOUBLE_BLINK_WINDOW_MS,
  LONG_CLOSE_THRESHOLD_MS,
} from '../../config/constants';

// Default blendshape-score thresholds.
// Not in constants.ts (which has no blendshape-score entries).
// These are the single source of truth; calibration replaces them at runtime.
export const DEFAULT_CLOSE_THRESHOLD = 0.5;
export const DEFAULT_OPEN_THRESHOLD = 0.25;

type ClosurePhase =
  | { tag: 'OPEN' }
  | { tag: 'CLOSING'; startMs: number }
  | { tag: 'LONG_CLOSE_ACTIVE'; startMs: number } // LONG_CLOSE active:true already emitted
  | { tag: 'REOPENING' }; // reserved for future gaze-open debounce

export interface BlinkState {
  phase: ClosurePhase;
  closeThreshold: number;
  openThreshold: number;
  lastBlinkMs: number | null; // timestamp of most recent BLINK, for double-blink window
}

export function makeInitialState(closeThreshold?: number, openThreshold?: number): BlinkState {
  return {
    phase: { tag: 'OPEN' },
    closeThreshold: closeThreshold ?? DEFAULT_CLOSE_THRESHOLD,
    openThreshold: openThreshold ?? DEFAULT_OPEN_THRESHOLD,
    lastBlinkMs: null,
  };
}

export function blinkReducer(
  state: BlinkState,
  score: number,
  timestamp: number,
): { state: BlinkState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  let next: BlinkState = state;

  switch (state.phase.tag) {
    case 'OPEN': {
      if (score >= state.closeThreshold) {
        next = { ...state, phase: { tag: 'CLOSING', startMs: timestamp } };
      }
      break;
    }

    case 'CLOSING': {
      const elapsed = timestamp - state.phase.startMs;

      // Check long-close threshold first (takes priority over open-score check)
      if (elapsed >= LONG_CLOSE_THRESHOLD_MS) {
        const longCloseEvent: LongCloseEvent = {
          type: 'LONG_CLOSE',
          active: true,
          durationMs: LONG_CLOSE_THRESHOLD_MS,
        };
        events.push(longCloseEvent);
        next = { ...state, phase: { tag: 'LONG_CLOSE_ACTIVE', startMs: state.phase.startMs } };
        break;
      }

      // Closure ended (eye reopened)
      if (score < state.openThreshold) {
        if (elapsed < BLINK_MIN_MS) {
          // Too short — sensor noise, discard
          next = { ...state, phase: { tag: 'OPEN' } };
        } else if (elapsed < BLINK_MAX_MS) {
          // Valid blink
          const blinkEvent: BlinkEvent = {
            type: 'BLINK',
            durationMs: elapsed,
            timestamp,
          };
          events.push(blinkEvent);

          // Double-blink detection
          if (state.lastBlinkMs !== null && timestamp - state.lastBlinkMs <= DOUBLE_BLINK_WINDOW_MS) {
            const doubleBlinkEvent: DoubleBinkEvent = {
              type: 'DOUBLE_BLINK',
              timestamp,
            };
            events.push(doubleBlinkEvent);
          }

          next = { ...state, phase: { tag: 'OPEN' }, lastBlinkMs: timestamp };
        } else {
          // elapsed >= BLINK_MAX_MS without reaching LONG_CLOSE_ACTIVE — treat as noise
          next = { ...state, phase: { tag: 'OPEN' } };
        }
      }
      break;
    }

    case 'LONG_CLOSE_ACTIVE': {
      // Eye reopened after a long close
      if (score < state.openThreshold) {
        const elapsed = timestamp - state.phase.startMs;
        const longCloseEndEvent: LongCloseEvent = {
          type: 'LONG_CLOSE',
          active: false,
          durationMs: elapsed,
        };
        events.push(longCloseEndEvent);
        // Never push BLINK from this branch
        next = { ...state, phase: { tag: 'OPEN' } };
      }
      break;
    }

    case 'REOPENING': {
      // Reserved — no transitions defined yet
      break;
    }
  }

  return { state: next, events };
}
