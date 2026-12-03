/**
 * src/ui/movementKeys.ts
 * Walking the graveyard on the keyboard:
 *
 *   W / S   walk forward / back
 *   A / D   step sideways
 *   ← / →   turn left / right
 *   Mouse   turn (click the game to capture the mouse; Esc releases it)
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

// ── Mouse look ────────────────────────────────────────────────────────────
// Click the game to capture the mouse (pointer lock); moving it left/right
// turns you. Esc releases it (the browser's own rule).

/** Radians of turn per pixel of mouse movement. */
export const MOUSE_SENSITIVITY = 0.0025;
/** Mouse movement since the last frame, in pixels (+ = right). */
let mouseDx = 0;
/** May the mouse be captured right now? Set by main.ts (in play, not paused). */
let canLook: () => boolean = () => false;

function onMouseMove(e: MouseEvent): void {
  if (document.pointerLockElement === null) return;
  mouseDx += e.movementX;
}

function onClick(): void {
  if (!canLook() || document.pointerLockElement !== null) return;
  // Some browsers return a promise that rejects if the lock is refused.
  const r: unknown = document.body.requestPointerLock();
  if (r instanceof Promise) r.catch(() => undefined);
}

/** Let go of the mouse (pause screens, end of the night). */
export function releaseMouse(): void {
  mouseDx = 0;
  if (document.pointerLockElement !== null) document.exitPointerLock();
}

/**
 * Forget every held key. Called when the game pauses: the guide and the
 * inventory swallow key-ups while open, so a key released there would stick.
 */
export function releaseMovementKeys(): void {
  held.clear();
  releaseMouse();
}

export function initMovementKeys(lookAllowed: () => boolean = () => false): () => void {
  canLook = lookAllowed;
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('click', onClick);
  return () => {
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('click', onClick);
    held.clear();
    mouseDx = 0;
    canLook = () => false;
  };
}

export function readIntent(): MoveIntent {
  const axis = (pos: string, neg: string): number =>
    (held.has(pos) ? 1 : 0) - (held.has(neg) ? 1 : 0);
  // The mouse movement since last frame is used once, then cleared.
  const look = mouseDx * MOUSE_SENSITIVITY;
  mouseDx = 0;
  return {
    forward: axis('KeyW', 'KeyS'),
    strafe: axis('KeyD', 'KeyA'),
    turn: axis('ArrowRight', 'ArrowLeft'),
    look,
    run: held.has('ShiftLeft') || held.has('ShiftRight'),
  };
}
