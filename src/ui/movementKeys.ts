/**
 * src/ui/movementKeys.ts
 * Walking the graveyard on the keyboard:
 *
 *   W / S   walk forward / back
 *   A / D   step sideways
 *   ← / →   turn left / right
 *   Shift   run (while walking forward, until your breath runs out)
 *
 * ↑ / ↓ do nothing. Movement is World-lane input, not one of the eight Senses
 * events: the game reads the current intent every frame (see main.ts → tickState).
 * Shift + 1–5 still shouts a spell (src/input/keyboardFallback.ts): that only
 * reads the digit keys, so running and shouting never clash.
 */

import type { MoveIntent } from '../game/player';

const held = new Set<string>();

const CODES = new Set([
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
]);

function onDown(e: KeyboardEvent): void {
  if (!CODES.has(e.code)) return;
  e.preventDefault(); // arrows must not scroll the page
  held.add(e.code);
}

function onUp(e: KeyboardEvent): void {
  held.delete(e.code);
}

/** Losing focus mid-step must not leave you walking forever. */
function onBlur(): void {
  held.clear();
}

/**
 * Forget every held key. Called when the game pauses: the guide and the
 * inventory swallow key-ups while open, so a key released there would stick.
 */
export function releaseMovementKeys(): void {
  held.clear();
}

export function initMovementKeys(): () => void {
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', onBlur);
    held.clear();
  };
}

export function readIntent(): MoveIntent {
  const axis = (pos: string, neg: string): number =>
    (held.has(pos) ? 1 : 0) - (held.has(neg) ? 1 : 0);
  return {
    forward: axis('KeyW', 'KeyS'),
    strafe: axis('KeyD', 'KeyA'),
    turn: axis('ArrowRight', 'ArrowLeft'),
    run: held.has('ShiftLeft') || held.has('ShiftRight'),
  };
}
