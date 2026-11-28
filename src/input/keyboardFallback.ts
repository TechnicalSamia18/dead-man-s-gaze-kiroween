/**
 * Keyboard Fallback — src/input/keyboardFallback.ts
 * Emits the exact same GameEvents as the webcam/mic sensors so the game is
 * 100% playable and testable without any hardware peripherals.
 *
 * Bindings:
 *   Space            → BLINK (simulated ~150ms)
 *   Hold C           → LONG_CLOSE (active while held)
 *   Enter            → DOUBLE_BLINK
 *   ArrowLeft / A    → HEAD_YAW (−65°)
 *   ArrowRight / D   → HEAD_YAW (+65°)
 *   1–5              → SPELL_SPOKEN
 *   Shift + 1–5      → SPELL_SPOKEN with isShouting=true (also emits VOLUME spike)
 */

import { eventBus } from './events';
import type { SpellId } from './events';
import { SPELLS } from '../config/spells';
import {
  HEAD_YAW_MIN_RAD,
  HEAD_YAW_MAX_RAD,
  SHOUT_RMS_THRESHOLD,
} from '../config/constants';

const SIMULATED_BLINK_MS = 150;
const YAW_STEP = 0.15; // radians per keydown

let currentYaw = 0;
let longCloseStart: number | null = null;
let longCloseActive = false;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function emitYaw(): void {
  eventBus.emit({ type: 'HEAD_YAW', angleRad: currentYaw });
}

function handleKeyDown(e: KeyboardEvent): void {
  // Prevent browser default for game keys
  const gameKeys = new Set(['Space', 'KeyC', 'Enter', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']);
  const spellKeys = new Set(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']);
  if (gameKeys.has(e.code) || spellKeys.has(e.code)) e.preventDefault();

  switch (e.code) {
    case 'Space': {
      const now = Date.now();
      eventBus.emit({ type: 'BLINK', durationMs: SIMULATED_BLINK_MS, timestamp: now });
      break;
    }

    case 'KeyC': {
      if (longCloseStart === null) {
        longCloseStart = Date.now();
        longCloseActive = false;
        // After threshold, emit LONG_CLOSE active
        setTimeout(() => {
          if (longCloseStart !== null) {
            longCloseActive = true;
            eventBus.emit({ type: 'LONG_CLOSE', active: true, durationMs: 2000 });
          }
        }, 2000);
      }
      break;
    }

    case 'Enter': {
      eventBus.emit({ type: 'DOUBLE_BLINK', timestamp: Date.now() });
      break;
    }

    case 'ArrowLeft':
    case 'KeyA': {
      currentYaw = clamp(currentYaw - YAW_STEP, HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD);
      emitYaw();
      break;
    }

    case 'ArrowRight':
    case 'KeyD': {
      currentYaw = clamp(currentYaw + YAW_STEP, HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD);
      emitYaw();
      break;
    }

    default: {
      if (spellKeys.has(e.code)) {
        const index = parseInt(e.code.replace('Digit', ''), 10) - 1;
        const spellId = Object.keys(SPELLS)[index] as SpellId | undefined;
        if (spellId === undefined) break;
        const isShouting = e.shiftKey;
        eventBus.emit({
          type: 'SPELL_SPOKEN',
          spell: spellId,
          confidence: 1.0,
          volume: isShouting ? SHOUT_RMS_THRESHOLD + 0.1 : 0.3,
        });
        if (isShouting) {
          eventBus.emit({ type: 'VOLUME', rms: SHOUT_RMS_THRESHOLD + 0.1, isShouting: true });
        }
      }
    }
  }
}

function handleKeyUp(e: KeyboardEvent): void {
  if (e.code === 'KeyC' && longCloseStart !== null) {
    const duration = Date.now() - longCloseStart;
    if (longCloseActive) {
      eventBus.emit({ type: 'LONG_CLOSE', active: false, durationMs: duration });
    }
    longCloseStart = null;
    longCloseActive = false;
  }
}

/** Call once to attach keyboard listeners. Returns a cleanup function. */
export function initKeyboardFallback(): () => void {
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
  };
}
