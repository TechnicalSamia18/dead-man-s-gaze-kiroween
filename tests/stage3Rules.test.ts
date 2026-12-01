/**
 * Tests for the Stage 3 game rules in src/game/stateMachine.ts and ghoulAI.ts:
 * voice-hunting Whisper-Hounds, SILENCE, wasted BEGONE, flank and Grave Sight
 * creep, edge-triggered shouting, spell fizzles, end states and restart.
 * Validates: FR-2.3, FR-2.5, FR-3.2, FR-3.3, FR-4.1/4.2, FR-5.3.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import {
  initialState,
  applyEvent,
  tickState,
  RESTART_DELAY_MS,
  SILENCE_DURATION_MS,
} from '../src/game/stateMachine';
import type { GameState } from '../src/game/stateMachine';
import type { GhoulArchetype, GhoulState } from '../src/game/ghoulAI';
import { GHOUL_PERIPHERAL_CREEP_SPEED } from '../src/game/ghoulAI';
import { enterBoss, BOSS_RISE_MS } from '../src/game/bossFight';
import type { GameEvent, SpellId } from '../src/input/events';
import {
  FEAR_SHOUT_SPIKE,
  FEAR_MIN,
  FEAR_MAX,
  GHOUL_LONG_CLOSE_CREEP_SPEED,
  SPELL_COOLDOWN_MS,
} from '../src/config/constants';

let now = 2_000_000;
function advance(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}

beforeEach(() => {
  now = 2_000_000;
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => vi.useRealTimers());

function ghoul(
  id: string,
  archetype: GhoulArchetype,
  distance: number,
  angle = 0,
  extra: Partial<GhoulState> = {},
): GhoulState {
  return {
    id,
    archetype,
    distance,
    angleFromPlayer: angle,
    isSignalBearer: false,
    stunnedUntil: 0,
    silenced: false,
    silencedUntil: 0,
    ...extra,
  };
}

function playing(ghouls: GhoulState[], extra: Partial<GameState> = {}): GameState {
  return { ...initialState(), phase: 'PLAY', ghouls, ...extra };
}

function cast(s: GameState, spell: SpellId, shout = false): GameState {
  return applyEvent(s, { type: 'SPELL_SPOKEN', spell, confidence: 1, volume: shout ? 0.9 : 0.3 });
}

const dist = (s: GameState, id: string): number | undefined =>
  s.ghouls.find((g) => g.id === id)?.distance;

// ── Whisper-Hounds hunt by sound ───────────────────────────────────────────

describe('Whisper-Hounds react to spoken spells', () => {
  it('a whispered spell draws a hound a little; stones stay put', () => {
    const s = cast(
      playing([ghoul('h', 'WHISPER_HOUND', 15), ghoul('w', 'WEEPING_STONE', 15)]),
      'reveal',
    );
    expect(dist(s, 'h')).toBeCloseTo(14.2);
    expect(dist(s, 'w')).toBe(15);
  });

  it('a shouted spell draws it a lot', () => {
    const s = cast(playing([ghoul('h', 'WHISPER_HOUND', 15)]), 'reveal', true);
    expect(dist(s, 'h')).toBeCloseTo(12);
  });

  it('SILENCE suppresses hounds for 8 s, then they hear again', () => {
    let s = cast(playing([ghoul('h', 'WHISPER_HOUND', 15)]), 'silence');
    expect(dist(s, 'h')).toBe(15); // silence itself doesn't draw them
    advance(SPELL_COOLDOWN_MS + 10);
    s = cast(s, 'reveal');
    expect(dist(s, 'h')).toBe(15); // still silenced
    advance(SILENCE_DURATION_MS);
    s = tickState(s, 0.016, now); // silence expires
    advance(SPELL_COOLDOWN_MS + 10);
    s = cast(s, 'reveal');
    expect(dist(s, 'h')).toBeCloseTo(14.2);
  });
});

// ── Shouting into the mic ──────────────────────────────────────────────────

describe('VOLUME is edge-triggered', () => {
  const shout: GameEvent = { type: 'VOLUME', rms: 0.8, isShouting: true };
  const quiet: GameEvent = { type: 'VOLUME', rms: 0.1, isShouting: false };

  it('a held shout (10 Hz mic) spikes fear and lunges hounds once', () => {
    let s = playing([ghoul('h', 'WHISPER_HOUND', 15)]);
    for (let i = 0; i < 10; i++) s = applyEvent(s, shout);
    expect(s.fearLevel).toBe(FEAR_SHOUT_SPIKE);
    expect(dist(s, 'h')).toBeCloseTo(12);
  });

  it('a second, separate shout counts again', () => {
    let s = playing([]);
    s = applyEvent(applyEvent(applyEvent(s, shout), quiet), shout);
    expect(s.fearLevel).toBe(FEAR_SHOUT_SPIKE * 2);
  });
});

// ── BEGONE, IGNITE, REST and fizzles ───────────────────────────────────────

describe('spells', () => {
  it('BEGONE banishes the nearest figure in your gaze', () => {
    const s = cast(
      playing([ghoul('near', 'WEEPING_STONE', 6), ghoul('far', 'WEEPING_STONE', 12)]),
      'begone',
    );
    expect(s.ghouls.map((g) => g.id)).toEqual(['far']);
    expect(s.activeSpell).toBe('begone');
  });

  it('BEGONE on a nearer decoy is wasted — the true ghoul remains', () => {
    const s = cast(
      playing([ghoul('decoy', 'HOLLOW_DECOY', 5), ghoul('true', 'WEEPING_STONE', 8)]),
      'begone',
    );
    expect(s.ghouls.map((g) => g.id)).toEqual(['true']);
  });

  it('BEGONE with nothing in your gaze fizzles: NO_TARGET', () => {
    const s = cast(playing([ghoul('flank', 'WEEPING_STONE', 8, 1.1)]), 'begone');
    expect(s.spellFizzle).toBe('NO_TARGET');
    expect(s.spellFizzleAt).toBe(now);
    expect(s.ghouls).toHaveLength(1);
  });

  it('IGNITE without fuel fizzles: NO_FUEL — nothing stunned, fuel unchanged', () => {
    const s = cast(playing([ghoul('w', 'WEEPING_STONE', 8)], { lanternFuel: 10 }), 'ignite');
    expect(s.spellFizzle).toBe('NO_FUEL');
    expect(s.lanternFuel).toBe(10);
    expect(s.ghouls[0]?.stunnedUntil).toBe(0);
  });

  it('REST with no stunned sigil-bearer fizzles: NO_TARGET', () => {
    const s = cast(playing([ghoul('w', 'WEEPING_STONE', 8, 0, { isSignalBearer: true })]), 'rest');
    expect(s.spellFizzle).toBe('NO_TARGET');
    expect(s.wardsSealed).toBe(0);
  });

  it('IGNITE then REST seals a ward', () => {
    let s = cast(playing([ghoul('w', 'WEEPING_STONE', 8, 0, { isSignalBearer: true })]), 'ignite');
    advance(SPELL_COOLDOWN_MS + 10);
    s = cast(s, 'rest');
    expect(s.wardsSealed).toBe(1);
    expect(s.spellFizzle).toBeNull();
  });

  it('casting during the cooldown fizzles: COOLDOWN, and does not extend it', () => {
    let s = cast(playing([]), 'reveal');
    const until = s.spellCooldownUntil;
    advance(200);
    s = cast(s, 'silence');
    expect(s.spellFizzle).toBe('COOLDOWN');
    expect(s.spellCooldownUntil).toBe(until);
    expect(s.activeSpell).toBe('reveal');
  });
});

// ── Creep ──────────────────────────────────────────────────────────────────

describe('creep', () => {
  const field = (): GameState =>
    playing([
      ghoul('gazed', 'WEEPING_STONE', 15, 0),
      ghoul('flank', 'WEEPING_STONE', 15, 1.1),
      ghoul('decoyFlank', 'HOLLOW_DECOY', 15, -1.1),
      ghoul('hound', 'WHISPER_HOUND', 15, 0),
    ]);

  it('eyes open: what you look at is frozen; flanks creep slowly; hounds wait', () => {
    const s = tickState(field(), 1, now);
    expect(dist(s, 'gazed')).toBe(15);
    expect(dist(s, 'flank')).toBeCloseTo(15 - GHOUL_PERIPHERAL_CREEP_SPEED);
    expect(dist(s, 'decoyFlank')).toBeCloseTo(15 - GHOUL_PERIPHERAL_CREEP_SPEED);
    expect(dist(s, 'hound')).toBe(15);
  });

  it('eyes shut (Grave Sight): everything creeps at the long-close rate', () => {
    const blind = applyEvent(field(), { type: 'LONG_CLOSE', active: true, durationMs: 2000 });
    const s = tickState(blind, 1, now);
    for (const id of ['gazed', 'flank', 'decoyFlank', 'hound']) {
      expect(dist(s, id)).toBeCloseTo(15 - GHOUL_LONG_CLOSE_CREEP_SPEED);
    }
  });

  it('stunned ghouls never creep', () => {
    const s = tickState(
      playing([ghoul('f', 'WEEPING_STONE', 15, 1.1, { stunnedUntil: now + 3000 })]),
      1,
      now,
    );
    expect(dist(s, 'f')).toBe(15);
  });

  it('a ghoul that creeps into the lantern circle ends the run: REACHED', () => {
    const s = tickState(playing([ghoul('f', 'WEEPING_STONE', 2.05, 1.1)]), 1, now);
    expect(s.phase).toBe('DEFEAT');
    expect(s.defeatCause).toBe('REACHED');
    expect(s.endedAt).toBe(now);
  });

  it('fear does not decay while you are blind in Grave Sight', () => {
    const blind = applyEvent(playing([], { fearLevel: 50 }), {
      type: 'LONG_CLOSE',
      active: true,
      durationMs: 2000,
    });
    expect(tickState(blind, 1, now).fearLevel).toBe(50);
    expect(tickState(playing([], { fearLevel: 50 }), 1, now).fearLevel).toBeLessThan(50);
  });
});

// ── Boss integration ───────────────────────────────────────────────────────

describe('boss through the state machine', () => {
  const stare = (): GameState => {
    const s = enterBoss(playing([], { wardsSealed: 5 }), now);
    advance(BOSS_RISE_MS + 10);
    return s;
  };

  it('a LONG_CLOSE during the stare counts as a blink', () => {
    const s = applyEvent(stare(), { type: 'LONG_CLOSE', active: true, durationMs: 2000 });
    expect(s.bossBlinkCount).toBe(1);
  });

  it('spells do nothing during the boss', () => {
    const before = stare();
    expect(cast(before, 'begone')).toBe(before);
  });
});

// ── The end, and back again ────────────────────────────────────────────────

describe('end states and restart', () => {
  const defeated = (): GameState => ({
    ...playing([]),
    phase: 'DEFEAT',
    isAlive: false,
    endedAt: now,
    defeatCause: 'REACHED',
  });

  it('restart needs the delay to pass', () => {
    const d = defeated();
    expect(
      applyEvent(d, { type: 'DOUBLE_BLINK', timestamp: now + RESTART_DELAY_MS - 1 }).phase,
    ).toBe('DEFEAT');
    const r = applyEvent(d, { type: 'DOUBLE_BLINK', timestamp: now + RESTART_DELAY_MS });
    expect(r.phase).toBe('PLAY');
    expect(r.isAlive).toBe(true);
    expect(r.wardsSealed).toBe(0);
    expect(r.endedAt).toBe(0);
    expect(r.defeatCause).toBeNull();
    expect(r.ghouls.length).toBeGreaterThan(0);
  });

  it('works from WIN too', () => {
    const w: GameState = { ...playing([]), phase: 'WIN', endedAt: now };
    expect(applyEvent(w, { type: 'DOUBLE_BLINK', timestamp: now + RESTART_DELAY_MS }).phase).toBe(
      'PLAY',
    );
  });

  it('after the end, nothing but a double-blink changes anything', () => {
    const events = fc.oneof(
      fc.record({
        type: fc.constant('BLINK' as const),
        durationMs: fc.integer({ min: 60, max: 2000 }),
        timestamp: fc.integer(),
      }),
      fc.record({
        type: fc.constant('LONG_CLOSE' as const),
        active: fc.boolean(),
        durationMs: fc.nat(),
      }),
      fc.record({
        type: fc.constant('HEAD_YAW' as const),
        angleRad: fc.double({ min: -2, max: 2, noNaN: true }),
      }),
      fc.record({
        type: fc.constant('VOLUME' as const),
        rms: fc.double({ min: 0, max: 1, noNaN: true }),
        isShouting: fc.boolean(),
      }),
      fc.record({
        type: fc.constant('SPELL_SPOKEN' as const),
        spell: fc.constantFrom<SpellId>('begone', 'ignite', 'silence', 'reveal', 'rest'),
        confidence: fc.constant(1),
        volume: fc.double({ min: 0, max: 1, noNaN: true }),
      }),
    );
    fc.assert(
      fc.property(fc.array(events, { maxLength: 30 }), (evs) => {
        const d = defeated();
        expect(evs.reduce<GameState>((s, e) => applyEvent(s, e), d)).toBe(d);
      }),
    );
  });
});

// ── Invariant: fear stays bounded under anything ───────────────────────────

describe('fear stays in [0, 100] whatever the player does', () => {
  it('holds for random event streams with ticks between them', () => {
    const step = fc.oneof(
      fc.constant<GameEvent>({ type: 'VOLUME', rms: 0.9, isShouting: true }),
      fc.constant<GameEvent>({ type: 'VOLUME', rms: 0.1, isShouting: false }),
      fc.constant<GameEvent>({ type: 'BLINK', durationMs: 150, timestamp: 0 }),
      fc.constant<GameEvent>({ type: 'LONG_CLOSE', active: true, durationMs: 2000 }),
      fc.constant<GameEvent>({ type: 'LONG_CLOSE', active: false, durationMs: 2500 }),
      fc
        .constantFrom<SpellId>('begone', 'ignite', 'silence', 'reveal', 'rest')
        .map<GameEvent>((spell) => ({
          type: 'SPELL_SPOKEN',
          spell,
          confidence: 1,
          volume: 0.9,
        })),
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 80 }), (steps) => {
        let s = playing([ghoul('far', 'WEEPING_STONE', 1e6, 0)]);
        for (const e of steps) {
          advance(400);
          s = applyEvent(s, e.type === 'BLINK' ? { ...e, timestamp: now } : e);
          s = tickState(s, 0.4, now);
          expect(s.fearLevel).toBeGreaterThanOrEqual(FEAR_MIN);
          expect(s.fearLevel).toBeLessThanOrEqual(FEAR_MAX);
        }
      }),
    );
  });
});
