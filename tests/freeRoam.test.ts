/**
 * Tests for the free-roam graveyard: walking and collision (player.ts, world.ts),
 * creature behaviour (ghoulAI.ts), spells and encounters (stateMachine.ts).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import {
  movePlayer,
  WALK_SPEED,
  BACKSTEP_FACTOR,
  TURN_SPEED,
  START,
  angleDelta,
  bearing,
} from '../src/game/player';
import type { Player } from '../src/game/player';
import {
  isWalkable,
  addCollider,
  clearColliders,
  PATH,
  RING_RADIUS,
  NORTH_GATE,
  zoneAt,
} from '../src/game/world';
import {
  makeGhoul,
  tickGhouls,
  blinkGhouls,
  voiceGhouls,
  distanceTo,
  WAKE_RADIUS,
  STONE_CREEP_SPEED,
  CRAWLER_SPEED,
  HOUND_WHISPER_STEP,
  HOUND_SHOUT_STEP,
  CATCH_RADIUS,
} from '../src/game/ghoulAI';
import type { GhoulState, WorldView } from '../src/game/ghoulAI';
import {
  initialState,
  applyEvent,
  tickState,
  RESTART_DELAY_MS,
  SILENCE_DURATION_MS,
  BEGONE_PUSH,
  GHOST_TOUCH_FEAR,
  DECOY_SHRIEK_FEAR,
} from '../src/game/stateMachine';
import type { GameState } from '../src/game/stateMachine';
import type { GameEvent, SpellId } from '../src/input/events';
import { FEAR_SHOUT_SPIKE, FEAR_MIN, FEAR_MAX, SPELL_COOLDOWN_MS } from '../src/config/constants';

let now = 3_000_000;
function advance(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}
beforeEach(() => {
  now = 3_000_000;
  vi.useFakeTimers();
  vi.setSystemTime(now);
  clearColliders();
});
afterEach(() => vi.useRealTimers());

const NORTH = 0;
const at = (x: number, z: number, heading = NORTH): Player => ({ x, z, heading });
const view = (player: Player, extra: Partial<WorldView> = {}): WorldView => ({
  player,
  gaze: player.heading,
  eyesClosed: false,
  fearLevel: 0,
  now,
  revealed: false,
  ...extra,
});
const awake = (g: GhoulState): GhoulState => ({ ...g, awake: true });
function playing(ghouls: GhoulState[], extra: Partial<GameState> = {}): GameState {
  return { ...initialState(), phase: 'PLAY', ghouls, ...extra };
}
const cast = (s: GameState, spell: SpellId, loud = false): GameState =>
  applyEvent(s, { type: 'SPELL_SPOKEN', spell, confidence: 1, volume: loud ? 0.9 : 0.2 });
const ghoulById = (s: GameState, id: string): GhoulState | undefined =>
  s.ghouls.find((g) => g.id === id);

// ── Walking ────────────────────────────────────────────────────────────────

describe('walking', () => {
  it('↑ walks you forward (north at heading 0) at walking speed', () => {
    const p = movePlayer(START, { forward: 1, strafe: 0, turn: 0 }, 1);
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(-WALK_SPEED);
  });

  it('↓ steps back, slower', () => {
    const p = movePlayer(START, { forward: -1, strafe: 0, turn: 0 }, 1);
    expect(p.z).toBeCloseTo(WALK_SPEED * BACKSTEP_FACTOR);
  });

  it('A / D turn you; walking then follows your new heading', () => {
    const turned = movePlayer(START, { forward: 0, strafe: 0, turn: 1 }, 0.5);
    expect(turned.heading).toBeCloseTo(TURN_SPEED * 0.5);
    const right = movePlayer(at(0, 0, Math.PI / 2), { forward: 1, strafe: 0, turn: 0 }, 1);
    expect(right.x).toBeCloseTo(WALK_SPEED); // facing east
    expect(right.z).toBeCloseTo(0);
  });

  it('the ring fence holds: you cannot walk out the back', () => {
    let p = at(0, 0, Math.PI); // facing south, toward the closed main gate
    for (let i = 0; i < 100; i++) p = movePlayer(p, { forward: 1, strafe: 0, turn: 0 }, 0.1);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(RING_RADIUS + 1e-6);
  });

  it('the way north is open, all the way to the altar', () => {
    for (const p of PATH) expect(isWalkable(p)).toBe(true);
    expect(isWalkable({ x: NORTH_GATE.x, z: NORTH_GATE.z - 3 })).toBe(true);
    expect(isWalkable({ x: 80, z: -100 })).toBe(false); // deep in the dead forest
  });

  it('solid things block you, and you slide along them', () => {
    addCollider(0, -3, 1);
    let p = START;
    for (let i = 0; i < 30; i++) p = movePlayer(p, { forward: 1, strafe: 0, turn: 0 }, 0.1);
    expect(Math.hypot(p.x - 0, p.z + 3)).toBeGreaterThanOrEqual(1);
  });

  it('property: no sequence of key presses ever leaves walkable ground', () => {
    const intent = fc.record({
      forward: fc.integer({ min: -1, max: 1 }),
      strafe: fc.integer({ min: -1, max: 1 }),
      turn: fc.integer({ min: -1, max: 1 }),
    });
    fc.assert(
      fc.property(fc.array(intent, { maxLength: 200 }), (steps) => {
        let p = START;
        for (const i of steps) {
          p = movePlayer(p, i, 0.2);
          expect(isWalkable(p)).toBe(true);
        }
      }),
      { numRuns: 60 },
    );
  });

  it('knows which part of the graveyard you are in', () => {
    expect(zoneAt({ x: 0, z: 0 })).toBe('RING');
    expect(zoneAt({ x: 0, z: -212 })).toBe('ALTAR');
  });
});

// ── Creatures ──────────────────────────────────────────────────────────────

describe('creatures sleep until you come near', () => {
  it('stays asleep beyond its wake radius, wakes inside it', () => {
    const g = makeGhoul('WEEPING_STONE', { x: 0, z: -(WAKE_RADIUS.WEEPING_STONE + 2) });
    expect(tickGhouls([g], view(START), 1)[0]?.awake).toBe(false);
    const near = makeGhoul('WEEPING_STONE', { x: 0, z: -(WAKE_RADIUS.WEEPING_STONE - 2) });
    expect(tickGhouls([near], view(START), 1)[0]?.awake).toBe(true);
  });
});

describe('Weeping Stone', () => {
  it('frozen while you look at it; creeps when you look away', () => {
    const g = awake(makeGhoul('WEEPING_STONE', { x: 0, z: -10 }));
    expect(tickGhouls([g], view(START), 1)[0]?.z).toBe(-10);
    const away = tickGhouls([g], view(at(0, 0, Math.PI)), 1)[0];
    expect(away?.z).toBeCloseTo(-10 + STONE_CREEP_SPEED);
  });

  it('every blink moves it — even the one you are staring at', () => {
    const g = awake(makeGhoul('WEEPING_STONE', { x: 0, z: -10 }));
    const after = blinkGhouls([g], view(START))[0];
    expect(after !== undefined && distanceTo(after, START)).toBeLessThan(10);
  });
});

describe('Crawler', () => {
  it('rushes you whenever it is not in your gaze', () => {
    const g = awake(makeGhoul('CRAWLER', { x: 0, z: 10 })); // behind you
    const t = tickGhouls([g], view(START), 1)[0];
    expect(t?.z).toBeCloseTo(10 - CRAWLER_SPEED);
  });

  it('freezes the moment you turn and look at it', () => {
    const g = awake(makeGhoul('CRAWLER', { x: 0, z: 10 }));
    expect(tickGhouls([g], view(at(0, 0, Math.PI)), 1)[0]?.z).toBe(10);
  });
});

describe('Whisper-Hound', () => {
  const hound = (): GhoulState => awake(makeGhoul('WHISPER_HOUND', { x: 0, z: -15 }));

  it('ignores your gaze and waits while you are calm and quiet', () => {
    expect(tickGhouls([hound()], view(at(0, 0, Math.PI)), 1)[0]?.z).toBe(-15);
  });

  it('prowls when you shut your eyes', () => {
    expect(tickGhouls([hound()], view(START, { eyesClosed: true }), 1)[0]?.z).toBeGreaterThan(-15);
  });

  it('a whisper draws it a little; a shout a lot', () => {
    expect(voiceGhouls([hound()], view(START), false)[0]?.z).toBeCloseTo(-15 + HOUND_WHISPER_STEP);
    expect(voiceGhouls([hound()], view(START), true)[0]?.z).toBeCloseTo(-15 + HOUND_SHOUT_STEP);
  });
});

describe('Wailing Ghost', () => {
  it('when you blink she reappears closer, in front of you', () => {
    const g = awake(makeGhoul('WAILING_GHOST', { x: 5, z: -10 }));
    const after = blinkGhouls([g], view(START))[0];
    expect(after).toBeDefined();
    if (after === undefined) return;
    expect(distanceTo(after, START)).toBeLessThan(distanceTo(g, START));
    expect(Math.abs(angleDelta(bearing(START, after), NORTH))).toBeLessThan(0.3);
    expect(after.startledAt).toBe(now);
  });

  it('her touch floods you with fear and she returns to her grave — she cannot kill', () => {
    const g = awake(makeGhoul('WAILING_GHOST', { x: 0, z: -1 }));
    const s = tickState(playing([g]), 0.016, now);
    expect(s.phase).toBe('PLAY');
    expect(s.fearLevel).toBeGreaterThanOrEqual(GHOST_TOUCH_FEAR - 1);
    expect(s.ghostTouchAt).toBe(now);
    expect(ghoulById(s, g.id)?.awake).toBe(false);
  });
});

describe('encounters', () => {
  it('a decoy that reaches you shrieks and dissolves — it cannot kill', () => {
    const g = awake(makeGhoul('HOLLOW_DECOY', { x: 0, z: -(CATCH_RADIUS - 0.1) }));
    const s = tickState(playing([g]), 0.016, now);
    expect(s.phase).toBe('PLAY');
    expect(s.ghouls).toHaveLength(0);
    expect(s.fearLevel).toBeGreaterThanOrEqual(DECOY_SHRIEK_FEAR - 1);
  });

  it('a killer that reaches you ends the night', () => {
    const g = awake(makeGhoul('CRAWLER', { x: 0, z: CATCH_RADIUS - 0.1 }));
    const s = tickState(playing([g]), 0.016, now);
    expect(s.phase).toBe('DEFEAT');
    expect(s.defeatCause).toBe('REACHED');
  });
});

// ── Spells ─────────────────────────────────────────────────────────────────

describe('spells', () => {
  it('BEGONE hurls back the nearest creature in your gaze', () => {
    const g = awake(makeGhoul('WEEPING_STONE', { x: 0, z: -5 }));
    const s = cast(playing([g]), 'begone');
    expect(ghoulById(s, g.id)?.z).toBeCloseTo(-5 - BEGONE_PUSH);
    expect(ghoulById(s, g.id)?.stunnedUntil).toBeGreaterThan(now);
  });

  it('BEGONE on a decoy dissolves it; on the ghost, sends her home', () => {
    const decoy = awake(makeGhoul('HOLLOW_DECOY', { x: 0, z: -5 }));
    expect(cast(playing([decoy]), 'begone').ghouls).toHaveLength(0);
    const ghost = awake(makeGhoul('WAILING_GHOST', { x: 0, z: -20 }));
    const near = { ...ghost, z: -4 };
    expect(ghoulById(cast(playing([near]), 'begone'), ghost.id)?.z).toBe(-20);
  });

  it('BEGONE with nothing in your gaze fizzles', () => {
    const s = cast(playing([awake(makeGhoul('WEEPING_STONE', { x: 0, z: 5 }))]), 'begone');
    expect(s.spellFizzle).toBe('NO_TARGET');
  });

  it('IGNITE stuns everything near; without fuel it only sputters', () => {
    const near = awake(makeGhoul('CRAWLER', { x: 0, z: 6 }));
    const far = awake(makeGhoul('CRAWLER', { x: 0, z: 40 }));
    const s = cast(playing([near, far]), 'ignite');
    expect(ghoulById(s, near.id)?.stunnedUntil).toBeGreaterThan(now);
    expect(ghoulById(s, far.id)?.stunnedUntil).toBe(0);
    expect(cast(playing([], { lanternFuel: 5 }), 'ignite').spellFizzle).toBe('NO_FUEL');
  });

  it('REST lays a stunned creature in your gaze to rest for good', () => {
    const g = awake(makeGhoul('WEEPING_STONE', { x: 0, z: -6 }));
    let s = cast(playing([g]), 'ignite');
    advance(SPELL_COOLDOWN_MS + 10);
    s = cast(s, 'rest');
    expect(s.ghouls).toHaveLength(0);
  });

  it('SILENCE stops hounds hearing you for a while', () => {
    const h = awake(makeGhoul('WHISPER_HOUND', { x: 0, z: -15 }));
    let s = cast(playing([h]), 'silence');
    advance(SPELL_COOLDOWN_MS + 10);
    s = cast(s, 'reveal');
    expect(ghoulById(s, h.id)?.z).toBe(-15);
    advance(SILENCE_DURATION_MS);
    s = cast(s, 'reveal');
    expect(ghoulById(s, h.id)?.z).toBeGreaterThan(-15);
  });

  it('casting during the cooldown fizzles and does not extend it', () => {
    let s = cast(playing([]), 'reveal');
    const until = s.spellCooldownUntil;
    advance(100);
    s = cast(s, 'silence');
    expect(s.spellFizzle).toBe('COOLDOWN');
    expect(s.spellCooldownUntil).toBe(until);
  });
});

describe('shouting into the mic', () => {
  it('a held shout (10 Hz VOLUME) counts once', () => {
    let s = playing([]);
    for (let i = 0; i < 10; i++) s = applyEvent(s, { type: 'VOLUME', rms: 0.8, isShouting: true });
    expect(s.fearLevel).toBe(FEAR_SHOUT_SPIKE);
  });
});

describe('end of the night', () => {
  it('a double-blink restarts at your post once the delay has passed', () => {
    const d: GameState = {
      ...playing([]),
      phase: 'DEFEAT',
      isAlive: false,
      endedAt: now,
      player: at(30, -80),
    };
    expect(applyEvent(d, { type: 'DOUBLE_BLINK', timestamp: now + 100 }).phase).toBe('DEFEAT');
    const r = applyEvent(d, { type: 'DOUBLE_BLINK', timestamp: now + RESTART_DELAY_MS });
    expect(r.phase).toBe('PLAY');
    expect(r.player).toEqual(START);
    expect(r.ghouls.length).toBeGreaterThan(0);
  });
});

describe('fear stays within [0, 100] whatever happens', () => {
  it('holds over random events, ticks and walking', () => {
    const step = fc.oneof(
      fc.constant<GameEvent>({ type: 'VOLUME', rms: 0.9, isShouting: true }),
      fc.constant<GameEvent>({ type: 'VOLUME', rms: 0.1, isShouting: false }),
      fc.constant<GameEvent>({ type: 'BLINK', durationMs: 150, timestamp: 0 }),
      fc.constant<GameEvent>({ type: 'LONG_CLOSE', active: true, durationMs: 2000 }),
      fc.constant<GameEvent>({ type: 'LONG_CLOSE', active: false, durationMs: 2500 }),
      fc
        .constantFrom<SpellId>('begone', 'ignite', 'silence', 'reveal', 'rest')
        .map<GameEvent>((spell) => ({ type: 'SPELL_SPOKEN', spell, confidence: 1, volume: 0.9 })),
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
        let s = playing([awake(makeGhoul('WAILING_GHOST', { x: 0, z: -3 }))]);
        for (const e of steps) {
          advance(400);
          s = applyEvent(s, e.type === 'BLINK' ? { ...e, timestamp: now } : e);
          s = tickState(s, 0.4, now, { forward: 1, strafe: 0, turn: 0.3 });
          expect(s.fearLevel).toBeGreaterThanOrEqual(FEAR_MIN);
          expect(s.fearLevel).toBeLessThanOrEqual(FEAR_MAX);
        }
      }),
      { numRuns: 60 },
    );
  });
});
