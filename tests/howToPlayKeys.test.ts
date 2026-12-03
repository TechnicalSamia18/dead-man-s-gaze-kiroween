/**
 * Keyboard bindings, found by behaviour — how-to-play REQ-07.
 *
 * Drives the real keyboardFallback.ts and movementKeys.ts listeners on a stub
 * `window` with synthetic key events, and records what they do. Every key that
 * emits an event or moves the player must appear in the guide; a key added
 * later without a guide entry fails here.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { eventBus } from '../src/input/events';
import type { EventType, GameEvent } from '../src/input/events';
import { SPELLS } from '../src/config/spells';
import { LONG_CLOSE_THRESHOLD_MS } from '../src/config/constants';
import { GUIDE_KEYS, buildGuide } from '../src/ui/howToPlayContent';

const EVENT_TYPES: readonly EventType[] = [
  'BLINK',
  'DOUBLE_BLINK',
  'LONG_CLOSE',
  'HEAD_YAW',
  'SPELL_SPOKEN',
  'VOLUME',
  'CALIBRATION_DONE',
  'SENSOR_LOST',
];

const CANDIDATES: readonly string[] = [
  ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'ShiftLeft',
  'ShiftRight',
  'NumpadEnter',
];

type Win = EventTarget & Record<string, unknown>;
const realWindow = (globalThis as { window?: unknown }).window;
const stub: Win = new EventTarget() as Win;

let emitted: GameEvent[] = [];
const record = (e: GameEvent): void => {
  emitted.push(e);
};

// Imported after the stub exists: both modules touch `window` only inside functions.
let initKeyboardFallback: () => () => void;
let initMovementKeys: () => () => void;
let readIntent: () => { forward: number; strafe: number; turn: number; run?: boolean };
let cleanups: (() => void)[] = [];

function key(type: 'keydown' | 'keyup', code: string, shiftKey = false): void {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, {
    code: { value: code },
    key: { value: code },
    shiftKey: { value: shiftKey },
  });
  stub.dispatchEvent(event);
}

function intentIsIdle(): boolean {
  const i = readIntent();
  // Every field of the intent counts, so a new kind of movement (like running) is caught.
  return Object.values(i).every((v) => v === 0 || v === false || v === undefined);
}

/** Press and release `code`; true if it emitted anything or moved the player while held. */
function isBound(code: string, shiftKey = false): boolean {
  emitted = [];
  key('keydown', code, shiftKey);
  const moved = !intentIsIdle();
  vi.advanceTimersByTime(LONG_CLOSE_THRESHOLD_MS + 50); // a held C becomes Grave Sight
  key('keyup', code, shiftKey);
  return moved || emitted.length > 0;
}

beforeAll(async () => {
  (globalThis as { window?: unknown }).window = stub;
  ({ initKeyboardFallback } = await import('../src/input/keyboardFallback'));
  ({ initMovementKeys, readIntent } = await import('../src/ui/movementKeys'));
  for (const t of EVENT_TYPES) eventBus.on(t, record);
});

afterAll(() => {
  for (const t of EVENT_TYPES) eventBus.off(t, record);
  (globalThis as { window?: unknown }).window = realWindow;
});

beforeEach(() => {
  vi.useFakeTimers();
  cleanups = [initKeyboardFallback(), initMovementKeys()];
});

afterEach(() => {
  for (const c of cleanups) c();
  vi.useRealTimers();
});

const guideCodes = new Set(GUIDE_KEYS.map((k) => k.code));
const keysLabels = new Set(
  (buildGuide().find((s) => s.id === 'keys')?.lines ?? []).flatMap((l) => l.keys ?? []),
);

describe('keyboard bindings, by behaviour', () => {
  it('every key the game reacts to is in the guide', () => {
    const bound = CANDIDATES.filter((code) => isBound(code) || isBound(code, true));
    expect(bound.length).toBeGreaterThan(0);
    const missing = bound.filter((code) => !guideCodes.has(code));
    expect(missing).toEqual([]);
  });

  it('finds the bindings we expect (guards the harness itself)', () => {
    for (const code of ['Space', 'KeyC', 'Enter', 'KeyW', 'KeyS', 'ArrowLeft', 'KeyA', 'KeyD']) {
      expect(isBound(code)).toBe(true);
    }
  });

  it('↑ and ↓ do nothing', () => {
    for (const code of ['ArrowUp', 'ArrowDown']) expect(isBound(code)).toBe(false);
  });

  it('H, I and Escape are free for the guide and the gemstones', () => {
    for (const code of ['KeyH', 'KeyI', 'Escape']) {
      expect(isBound(code)).toBe(false);
      expect(isBound(code, true)).toBe(false);
    }
  });

  it("each spell's key casts that spell", () => {
    for (const spell of Object.values(SPELLS)) {
      emitted = [];
      key('keydown', `Digit${spell.key}`);
      key('keyup', `Digit${spell.key}`);
      const cast = emitted.find((e) => e.type === 'SPELL_SPOKEN');
      expect(cast?.type === 'SPELL_SPOKEN' ? cast.spell : null).toBe(spell.id);
    }
  });

  it('Shift alone runs and casts nothing (both Shift keys)', () => {
    for (const code of ['ShiftLeft', 'ShiftRight']) {
      emitted = [];
      key('keydown', code, true);
      expect(readIntent().run).toBe(true);
      key('keyup', code, false);
      expect(readIntent().run).toBe(false);
      expect(emitted.filter((e) => e.type === 'SPELL_SPOKEN' || e.type === 'VOLUME')).toEqual([]);
    }
  });

  it('Shift with a spell key shouts that spell', () => {
    for (const spell of Object.values(SPELLS)) {
      emitted = [];
      key('keydown', 'ShiftLeft', true);
      key('keydown', `Digit${spell.key}`, true);
      key('keyup', `Digit${spell.key}`, true);
      key('keyup', 'ShiftLeft', false);
      const cast = emitted.find((e) => e.type === 'SPELL_SPOKEN');
      expect(cast?.type === 'SPELL_SPOKEN' ? cast.spell : null).toBe(spell.id);
      expect(emitted.some((e) => e.type === 'VOLUME' && e.isShouting)).toBe(true);
    }
  });

  it('Shift with a spell key shouts', () => {
    const first = Object.values(SPELLS)[0];
    expect(first).toBeDefined();
    emitted = [];
    key('keydown', `Digit${first?.key ?? '1'}`, true);
    key('keyup', `Digit${first?.key ?? '1'}`, true);
    expect(emitted.some((e) => e.type === 'VOLUME' && e.isShouting)).toBe(true);
  });

  it('every guide key is shown in the Keys section', () => {
    for (const k of GUIDE_KEYS) expect(keysLabels.has(k.label)).toBe(true);
  });
});
