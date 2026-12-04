/**
 * Tests for the gemstones and the altar's seal, the five newer creatures
 * (Pocong, Shade, Mourner, Howler, Brute), running, and the danger level that
 * reddens the screen.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import {
  initialState,
  applyEvent,
  tickState,
  isAltarOpen,
  canPause,
  resumeAfterPause,
  RESTART_DELAY_MS,
  WIN_RESTART_DELAY_MS,
  WAIL_FEAR,
  WAIL_FUEL,
  HOWL_FEAR,
} from '../src/game/stateMachine';
import type { GameState } from '../src/game/stateMachine';
import {
  makeGhoul,
  tickGhouls,
  blinkGhouls,
  throwWails,
  moveWails,
  howl,
  distanceTo,
  POCONG_HOP,
  POCONG_HOP_MS,
  SHADE_SPEED,
  MOURNER_NEAR,
  MOURNER_THROW_MS,
  HOWLER_LUNGE,
  HOWL_RADIUS,
  BRUTE_SPEED,
  WAIL_SPEED,
} from '../src/game/ghoulAI';
import type { GhoulState, WorldView } from '../src/game/ghoulAI';
import {
  SPAWNS,
  RING_RADIUS,
  ALTAR,
  ALTAR_ARENA_RADIUS,
  ALTAR_SEAL_THICKNESS,
  GEMS_TO_OPEN_ALTAR,
  clearColliders,
} from '../src/game/world';
import type { CreatureKind } from '../src/game/world';
import { GEM_BEARERS, GEM_COLORS, dropsGem, makeGem } from '../src/game/gems';
import {
  WANDERERS,
  AMBUSH_EVERY_M,
  AMBUSH_MIN_GAP_MS,
  AMBUSH_MAX_ALIVE,
  AMBUSH_MIN_DISTANCE,
  AMBUSH_MAX_DISTANCE,
  WANDERER_LOSE_DISTANCE,
  maybeAmbush,
  loseWanderers,
  ambushAllowedAt,
} from '../src/game/ambush';
import { isWalkable, PATH } from '../src/game/world';
import { GAZE_CONE_HALF_ANGLE_RAD } from '../src/config/constants';
import { angleDelta } from '../src/game/player';
import {
  START,
  WALK_SPEED,
  RUN_FACTOR,
  STAMINA_MAX,
  STAMINA_RECOVER_AT,
  bearing,
  movePlayer,
} from '../src/game/player';
import type { Player } from '../src/game/player';
import { dangerLevel } from '../src/game/fearSystem';
import { SPELL_COOLDOWN_MS } from '../src/config/constants';
import type { SpellId } from '../src/input/events';

let now = 7_000_000;
function advance(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}
beforeEach(() => {
  now = 7_000_000;
  vi.useFakeTimers();
  vi.setSystemTime(now);
  clearColliders();
});
afterEach(() => vi.useRealTimers());

const at = (x: number, z: number, heading = 0): Player => ({ x, z, heading });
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
const playing = (ghouls: GhoulState[], extra: Partial<GameState> = {}): GameState => ({
  ...initialState(),
  phase: 'PLAY',
  ghouls,
  ...extra,
});
const cast = (s: GameState, spell: SpellId): GameState =>
  applyEvent(s, { type: 'SPELL_SPOKEN', spell, confidence: 1, volume: 0.2 });
const blink = (s: GameState): GameState =>
  applyEvent(s, { type: 'BLINK', durationMs: 150, timestamp: now });
const FORWARD = { forward: 1, strafe: 0, turn: 0 };
/** Stun with IGNITE, then REST. */
function putToRest(s0: GameState): GameState {
  let s = cast(s0, 'ignite');
  advance(SPELL_COOLDOWN_MS + 10);
  s = cast(s, 'rest');
  advance(SPELL_COOLDOWN_MS + 10);
  return s;
}

// ── Arrival ────────────────────────────────────────────────────────────────

describe('arriving at the graveyard', () => {
  it('nothing waits in the Old Rows, where you arrive', () => {
    for (const s of SPAWNS) {
      expect(Math.hypot(s.at.x - START.x, s.at.z - START.z)).toBeGreaterThan(RING_RADIUS + 5);
    }
  });

  it('every newer creature is placed once, somewhere specific', () => {
    for (const kind of ['POCONG', 'SHADE', 'MOURNER', 'HOWLER', 'BRUTE'] as CreatureKind[]) {
      expect(SPAWNS.filter((s) => s.kind === kind)).toHaveLength(1);
    }
  });
});

// ── Gemstones ──────────────────────────────────────────────────────────────

describe('gemstones', () => {
  it(`only the ${GEMS_TO_OPEN_ALTAR} guardians carry one, each its own colour`, () => {
    expect(GEM_BEARERS).toHaveLength(GEMS_TO_OPEN_ALTAR);
    expect(new Set(GEM_BEARERS).size).toBe(GEM_BEARERS.length);
    const colours = GEM_BEARERS.map((k) => GEM_COLORS[k]);
    expect(colours.every((c) => c !== undefined)).toBe(true);
    expect(new Set(colours).size).toBe(colours.length);
    for (const kind of WANDERERS) expect(dropsGem(kind)).toBe(false);
  });

  it('every guardian is placed in the graveyard, once', () => {
    for (const kind of GEM_BEARERS) expect(SPAWNS.filter((s) => s.kind === kind)).toHaveLength(1);
    expect(SPAWNS.every((s) => dropsGem(s.kind))).toBe(true);
  });

  it('a guardian laid to rest leaves its gemstone where it fell', () => {
    const g = awake(makeGhoul('HOWLER', { x: 0, z: -6 }));
    const s = putToRest(playing([g]));
    expect(s.ghouls).toHaveLength(0);
    expect(s.looseGems).toHaveLength(1);
    expect(s.looseGems[0]?.kind).toBe('HOWLER');
    expect(s.looseGems[0]?.z).toBeCloseTo(-6);
  });

  it('anything else laid to rest leaves nothing — and you notice', () => {
    const g = awake(makeGhoul('CRAWLER', { x: 0, z: -6 }));
    const s = putToRest(playing([g]));
    expect(s.ghouls).toHaveLength(0);
    expect(s.looseGems).toHaveLength(0);
    expect(s.restNoGemAt).toBeGreaterThan(0);
  });

  it('walk over a gemstone and it is yours', () => {
    const gem = makeGem('SHADE', { x: 0, z: -2 }, now);
    let s = playing([], { looseGems: [gem] });
    for (let i = 0; i < 20; i++) s = tickState(s, 0.1, now, FORWARD);
    expect(s.gems).toEqual(['SHADE']);
    expect(s.looseGems).toHaveLength(0);
    expect(s.gemPickedAt).toBe(now);
  });

  it(`with all ${GEMS_TO_OPEN_ALTAR} gemstones the altar opens`, () => {
    const loose = GEM_BEARERS.map((kind, i) => makeGem(kind, { x: 0, z: -0.5 - i * 0.2 }, now));
    let s = playing([], { looseGems: loose });
    expect(isAltarOpen(s)).toBe(false);
    s = tickState(s, 0.016, now);
    expect(s.gems).toHaveLength(GEMS_TO_OPEN_ALTAR);
    expect(isAltarOpen(s)).toBe(true);
    expect(s.altarOpenedAt).toBe(now);
  });
});

// ── The altar's seal ───────────────────────────────────────────────────────

describe("the altar's seal", () => {
  const outside = at(ALTAR.x, ALTAR.z + ALTAR_ARENA_RADIUS + 4, 0); // facing the altar (north)

  it('without the gemstones you cannot get in, and it does not take you', () => {
    let s = playing([], { player: outside });
    for (let i = 0; i < 100; i++) s = tickState(s, 0.1, now, FORWARD);
    expect(s.phase).toBe('PLAY');
    const d = Math.hypot(s.player.x - ALTAR.x, s.player.z - ALTAR.z);
    expect(d).toBeGreaterThanOrEqual(ALTAR_ARENA_RADIUS + ALTAR_SEAL_THICKNESS - 1e-6);
    expect(s.sealTouchedAt).toBe(now);
  });

  it('with them, you walk in and the altar takes you', () => {
    let s = playing([], { player: outside, gems: [...GEM_BEARERS] });
    for (let i = 0; i < 100 && s.phase === 'PLAY'; i++) s = tickState(s, 0.1, now, FORWARD);
    expect(s.phase).toBe('TRAPPED');
  });

  it('property: however you move, you never cross the seal without the gemstones', () => {
    const step = fc.record({
      forward: fc.integer({ min: -1, max: 1 }),
      strafe: fc.integer({ min: -1, max: 1 }),
      turn: fc.integer({ min: -1, max: 1 }),
      run: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 120 }), (steps) => {
        let s = playing([], { player: outside });
        for (const i of steps) {
          s = tickState(s, 0.2, now, i);
          const d = Math.hypot(s.player.x - ALTAR.x, s.player.z - ALTAR.z);
          expect(d).toBeGreaterThanOrEqual(ALTAR_ARENA_RADIUS + ALTAR_SEAL_THICKNESS - 1e-6);
        }
      }),
      { numRuns: 60 },
    );
  });
});

// ── The newer creatures ────────────────────────────────────────────────────

describe('Pocong', () => {
  it('hops on every blink', () => {
    const g = awake(makeGhoul('POCONG', { x: 0, z: -10 }));
    const after = blinkGhouls([g], view(START))[0];
    expect(after !== undefined && distanceTo(after, START)).toBeCloseTo(10 - POCONG_HOP);
  });

  it('hops while you look away — never while you watch it', () => {
    const g = { ...awake(makeGhoul('POCONG', { x: 0, z: -10 })), nextActAt: now };
    expect(tickGhouls([g], view(START), 0.1)[0]?.z).toBe(-10);
    const hopped = tickGhouls([g], view(at(0, 0, Math.PI)), 0.1)[0];
    expect(hopped?.z).toBeCloseTo(-10 + POCONG_HOP);
    expect(hopped?.nextActAt).toBe(now + POCONG_HOP_MS);
  });

  it('BEGONE cannot move it', () => {
    const g = awake(makeGhoul('POCONG', { x: 0, z: -6 }));
    const s = cast(playing([g]), 'begone');
    expect(s.spellFizzle).toBe('UNMOVED');
    expect(s.ghouls[0]?.z).toBe(-6);
  });
});

describe('Shade', () => {
  it('drifts toward you even while you look straight at it', () => {
    const g = awake(makeGhoul('SHADE', { x: 0, z: -10 }));
    expect(tickGhouls([g], view(START), 1)[0]?.z).toBeCloseTo(-10 + SHADE_SPEED);
  });

  it('once REVEAL shows it, your gaze holds it', () => {
    const g = awake(makeGhoul('SHADE', { x: 0, z: -10 }));
    expect(tickGhouls([g], view(START, { revealed: true }), 1)[0]?.z).toBe(-10);
  });

  it('you cannot aim a spell at it until it is revealed', () => {
    const g = awake(makeGhoul('SHADE', { x: 0, z: -6 }));
    expect(cast(playing([g]), 'begone').spellFizzle).toBe('NO_TARGET');
  });

  it('can be laid to rest: REVEAL, then IGNITE, then REST, each after the cooldown', () => {
    const g = awake(makeGhoul('SHADE', { x: 0, z: -6 }));
    let s = cast(playing([g]), 'reveal');
    advance(SPELL_COOLDOWN_MS + 10);
    s = putToRest(s);
    expect(s.ghouls).toHaveLength(0);
    expect(s.looseGems.map((gem) => gem.kind)).toEqual(['SHADE']);
  });
});

describe('Mourner', () => {
  it('backs away when you come for her', () => {
    const g = awake(makeGhoul('MOURNER', { x: 0, z: -(MOURNER_NEAR - 4) }));
    const after = tickGhouls([g], view(START), 1)[0];
    expect(after !== undefined && distanceTo(after, START)).toBeGreaterThan(MOURNER_NEAR - 4);
  });

  it('hurls her wail while you are not looking at her — not while you are', () => {
    const g = { ...awake(makeGhoul('MOURNER', { x: 0, z: -18 })), nextActAt: now };
    expect(throwWails([g], view(START)).wails).toHaveLength(0);
    const thrown = throwWails([g], view(at(0, 0, Math.PI)));
    expect(thrown.wails).toHaveLength(1);
    expect(thrown.ghouls[0]?.nextActAt).toBe(now + MOURNER_THROW_MS);
  });

  it('a wail flies at where you stood; step aside and it misses', () => {
    const g = { ...awake(makeGhoul('MOURNER', { x: 0, z: -18 })), nextActAt: now };
    const [w] = throwWails([g], view(at(0, 0, Math.PI))).wails;
    expect(w).toBeDefined();
    if (w === undefined) return;
    const flightS = 18 / WAIL_SPEED;
    expect(moveWails([w], START, flightS).hits).toBe(1);
    expect(moveWails([w], at(3, 0), flightS).hits).toBe(0);
  });

  it('a wail that reaches you floods you with fear and drains the lantern', () => {
    const wail = { id: 'w', x: 0, z: -0.5, dx: 0, dz: 1, travelled: 10, bornAt: now };
    const s = tickState(playing([], { wails: [wail] }), 0.05, now);
    expect(s.wails).toHaveLength(0);
    expect(s.wailHitAt).toBe(now);
    expect(s.fearLevel).toBeGreaterThanOrEqual(WAIL_FEAR - 1);
    expect(s.lanternFuel).toBeLessThanOrEqual(100 - WAIL_FUEL + 1);
  });

  it('SILENCE takes her voice', () => {
    const g = { ...awake(makeGhoul('MOURNER', { x: 0, z: -18 })), nextActAt: now };
    const s = cast(playing([g]), 'silence');
    const m = s.ghouls[0];
    expect(m).toBeDefined();
    if (m === undefined) return;
    expect(throwWails([m], view(at(0, 0, Math.PI))).wails).toHaveLength(0);
  });

  it('IGNITE burns away a wail close enough to reach you', () => {
    const wail = { id: 'w', x: 0, z: -6, dx: 0, dz: 1, travelled: 10, bornAt: now };
    expect(cast(playing([], { wails: [wail] }), 'ignite').wails).toHaveLength(0);
  });
});

describe('Howler', () => {
  it('lunges hard on every blink', () => {
    const g = awake(makeGhoul('HOWLER', { x: 0, z: -12 }));
    const after = blinkGhouls([g], view(START))[0];
    expect(after !== undefined && distanceTo(after, START)).toBeCloseTo(12 - HOWLER_LUNGE);
  });

  it('unwatched, it howls — and everything asleep near it wakes', () => {
    const h = { ...awake(makeGhoul('HOWLER', { x: 0, z: 12 })), nextActAt: now }; // behind you
    const nearSleeper = makeGhoul('WEEPING_STONE', { x: 0, z: 12 + HOWL_RADIUS - 2 });
    const farSleeper = makeGhoul('WEEPING_STONE', { x: 0, z: 12 + HOWL_RADIUS + 5 });
    const r = howl([h, nearSleeper, farSleeper], view(START));
    expect(r.howled).toBe(true);
    expect(r.ghouls[1]?.awake).toBe(true);
    expect(r.ghouls[2]?.awake).toBe(false);
  });

  it('watched, it stays silent', () => {
    const h = { ...awake(makeGhoul('HOWLER', { x: 0, z: -12 })), nextActAt: now };
    expect(howl([h], view(START)).howled).toBe(false);
  });

  it('you hear every howl: fear rises', () => {
    const h = { ...awake(makeGhoul('HOWLER', { x: 0, z: 25 })), nextActAt: now };
    const s = tickState(playing([h]), 0.016, now);
    expect(s.howlAt).toBe(now);
    expect(s.fearLevel).toBeGreaterThanOrEqual(HOWL_FEAR - 1);
  });
});

describe('Brute', () => {
  it('your gaze means nothing to it: it keeps walking', () => {
    const g = awake(makeGhoul('BRUTE', { x: 0, z: -12 }));
    expect(tickGhouls([g], view(START), 1)[0]?.z).toBeCloseTo(-12 + BRUTE_SPEED);
  });

  it('it takes two RESTs, and only the second leaves a gemstone', () => {
    const g = awake(makeGhoul('BRUTE', { x: 0, z: -8 }));
    let s = putToRest(playing([g]));
    expect(s.ghouls).toHaveLength(1);
    expect(s.ghouls[0]?.wounds).toBe(1);
    expect(s.looseGems).toHaveLength(0);
    s = putToRest({ ...s, ghouls: s.ghouls.map((b) => ({ ...b, x: 0, z: -8 })) });
    expect(s.ghouls).toHaveLength(0);
    expect(s.looseGems[0]?.kind).toBe('BRUTE');
  });
});

// ── The small ones, out of nowhere ─────────────────────────────────────────

describe('out of nowhere', () => {
  /** On the way north, past the chapel, facing up the path. */
  const onTheWay = at(-12, -62, 0);
  const due = { walked: AMBUSH_EVERY_M, lastAt: 0, lastKind: null };
  const fixed = (v: number) => (): number => v;

  it('never in the Old Rows, where you arrive, nor at the altar', () => {
    expect(ambushAllowedAt(START)).toBe(false);
    expect(ambushAllowedAt(ALTAR)).toBe(false);
    expect(maybeAmbush([], at(0, 0), 0, due, now, fixed(0.5)).spawned).toBeNull();
  });

  it('after a walk, one appears — awake, out of sight, on open ground', () => {
    const r = maybeAmbush([], onTheWay, 0, due, now, fixed(0.5));
    const g = r.spawned;
    expect(g).not.toBeNull();
    if (g === null) return;
    expect(WANDERERS).toContain(g.archetype);
    expect(g.awake).toBe(true);
    expect(g.wanderer).toBe(true);
    expect(isWalkable(g)).toBe(true);
    const d = distanceTo(g, onTheWay);
    expect(d).toBeGreaterThanOrEqual(AMBUSH_MIN_DISTANCE - 1e-6);
    expect(d).toBeLessThanOrEqual(AMBUSH_MAX_DISTANCE + 1e-6);
    expect(Math.abs(angleDelta(bearing(onTheWay, g), 0))).toBeGreaterThan(GAZE_CONE_HALF_ANGLE_RAD);
  });

  it('not before you have walked far enough, nor too soon after the last', () => {
    const short = { ...due, walked: AMBUSH_EVERY_M - 1 };
    expect(maybeAmbush([], onTheWay, 0, short, now, fixed(0.5)).spawned).toBeNull();
    const soon = { ...due, lastAt: now - AMBUSH_MIN_GAP_MS + 100 };
    expect(maybeAmbush([], onTheWay, 0, soon, now, fixed(0.5)).spawned).toBeNull();
  });

  it(`never more than ${AMBUSH_MAX_ALIVE} about at once`, () => {
    const crowd = Array.from({ length: AMBUSH_MAX_ALIVE }, (_, i) => ({
      ...awake(makeGhoul('CRAWLER', { x: -12 + i * 8, z: -40 }, true)),
    }));
    expect(maybeAmbush(crowd, onTheWay, 0, due, now, fixed(0.5)).spawned).toBeNull();
  });

  it('never the same kind twice in a row', () => {
    for (const last of WANDERERS) {
      for (const r of [0, 0.3, 0.6, 0.99]) {
        const g = maybeAmbush([], onTheWay, 0, { ...due, lastKind: last }, now, fixed(r)).spawned;
        expect(g?.archetype).not.toBe(last);
      }
    }
  });

  it('one you leave far behind loses you; guardians never leave', () => {
    const far = makeGhoul('CRAWLER', { x: 0, z: -(WANDERER_LOSE_DISTANCE + 5) }, true);
    const guardian = makeGhoul('BRUTE', { x: 0, z: -(WANDERER_LOSE_DISTANCE + 5) });
    const kept = loseWanderers([far, guardian], START);
    expect(kept.map((g) => g.id)).toEqual([guardian.id]);
  });

  it('walking the way north, they do appear — through the state machine', () => {
    let s = playing([], { player: at(PATH[1]?.x ?? 0, PATH[1]?.z ?? -42, Math.PI) });
    // Walk back and forth along the path for a while.
    for (let i = 0; i < 400 && s.lastAmbushAt === 0; i++) {
      advance(100);
      const turn = Math.floor(i / 60) % 2 === 0 ? 0 : 1;
      s = tickState(s, 0.1, now, { forward: 1, strafe: 0, turn }, fixed(0.4));
    }
    expect(s.lastAmbushAt).toBeGreaterThan(0);
    expect(s.ghouls.some((g) => g.wanderer)).toBe(true);
  });

  it('property: whatever the dice, one appears only on open ground and never in your gaze', () => {
    const spot = fc.constantFrom(...PATH.slice(1, -1));
    fc.assert(
      fc.property(
        spot,
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.array(fc.double({ min: 0, max: 0.999, noNaN: true }), { minLength: 1, maxLength: 20 }),
        (p, gaze, dice) => {
          let i = 0;
          const rand = (): number => dice[i++ % dice.length] ?? 0.5;
          const player = at(p.x, p.z, gaze);
          const g = maybeAmbush([], player, gaze, due, now, rand).spawned;
          if (g === null) return;
          expect(isWalkable(g)).toBe(true);
          expect(ambushAllowedAt(g)).toBe(true);
          expect(Math.abs(angleDelta(bearing(player, g), gaze))).toBeGreaterThan(
            GAZE_CONE_HALF_ANGLE_RAD,
          );
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ── Running ────────────────────────────────────────────────────────────────

describe('checkpoints', () => {
  const die = (s: GameState): GameState => ({ ...s, phase: 'DEFEAT', isAlive: false, endedAt: now });
  const respawn = (s: GameState): GameState => {
    advance(RESTART_DELAY_MS + 10);
    return applyEvent(s, { type: 'DOUBLE_BLINK', timestamp: now });
  };

  it('before any guardian falls, death sends you back to the start with nothing', () => {
    const s = respawn(die(playing([], { player: at(3, -60) })));
    expect(s.phase).toBe('PLAY');
    expect(s.player).toEqual(START);
    expect(s.gems).toEqual([]);
  });

  it('laying a guardian to rest saves your place; you rise there with your gems', () => {
    const spot = at(2, -100, 0.5);
    const mourner = awake(makeGhoul('MOURNER', { x: 2, z: -106 }));
    let s = putToRest(playing([mourner], { player: spot, gems: ['SHADE'] }));
    expect(s.checkpoint).toEqual(spot);
    expect(s.slain).toEqual(['MOURNER']);
    s = respawn(die({ ...s, player: at(10, -150) }));
    expect(s.phase).toBe('PLAY');
    expect(s.player).toEqual(spot);
    expect(s.gems).toEqual(['SHADE']);
    expect(s.looseGems.map((g) => g.kind)).toEqual(['MOURNER']); // still lying where it fell
    expect(s.fearLevel).toBe(0);
    expect(s.respawnedAt).toBe(now);
  });

  it('guardians you laid to rest stay dead; the others are back asleep', () => {
    const s = respawn(
      die(playing([], { checkpoint: at(0, -60), slain: ['SHADE', 'MOURNER'], gems: ['SHADE', 'MOURNER'] })),
    );
    const kinds = s.ghouls.map((g) => g.archetype);
    expect(kinds).not.toContain('SHADE');
    expect(kinds).not.toContain('MOURNER');
    expect(kinds).toEqual(expect.arrayContaining(['HOWLER', 'POCONG', 'BRUTE']));
    expect(s.ghouls.every((g) => !g.awake && !g.wanderer)).toBe(true);
  });

  it('after a win you start the night over', () => {
    const won: GameState = { ...playing([], { checkpoint: at(0, -190), gems: ['SHADE'] }), phase: 'WIN', endedAt: now };
    // The sunrise and the ending story play out first: no restart yet.
    expect(respawn(won).phase).toBe('WIN');
    advance(WIN_RESTART_DELAY_MS);
    const s = applyEvent(won, { type: 'DOUBLE_BLINK', timestamp: now });
    expect(s.player).toEqual(START);
    expect(s.gems).toEqual([]);
  });
});

describe('mouse look', () => {
  it('turns you by exactly the mouse movement, on top of the keys', () => {
    const p = movePlayer(at(0, 0, 0.2), { forward: 0, strafe: 0, turn: 0, look: 0.3 }, 0.016);
    expect(p.heading).toBeCloseTo(0.5);
  });

  it('works at the altar too, where your feet are held', () => {
    const s = tickState({ ...playing([]), phase: 'BOSS' }, 0.016, now, {
      forward: 1,
      strafe: 0,
      turn: 0,
      look: 0.4,
    });
    expect(s.player.heading).toBeCloseTo(0.4, 1);
  });
});

describe('pausing', () => {
  it('only while you walk the graveyard', () => {
    expect(canPause(playing([]))).toBe(true);
    expect(canPause({ ...playing([]), phase: 'BOSS' })).toBe(false);
    expect(canPause({ ...playing([]), phase: 'TITLE' })).toBe(false);
  });

  it('a pause pushes running timers on, and leaves unset ones at zero', () => {
    const g = { ...awake(makeGhoul('CRAWLER', { x: 0, z: -8 })), stunnedUntil: now + 1000 };
    const s = playing([g], { revealUntil: now + 500, spellCooldownUntil: 0, howlAt: now - 50 });
    const r = resumeAfterPause(s, 4000);
    expect(r.revealUntil).toBe(now + 4500);
    expect(r.ghouls[0]?.stunnedUntil).toBe(now + 5000);
    expect(r.spellCooldownUntil).toBe(0);
    expect(r.howlAt).toBe(now - 50); // a moment that happened is not replayed
  });
});

describe('running', () => {
  const RUN = { forward: 1, strafe: 0, turn: 0, run: true };

  it('Shift makes you run faster, and it costs breath', () => {
    const s = tickState(playing([]), 1, now, RUN);
    expect(s.running).toBe(true);
    expect(-s.player.z).toBeCloseTo(WALK_SPEED * RUN_FACTOR);
    expect(s.stamina).toBeLessThan(STAMINA_MAX);
  });

  it('run out of breath and you cannot run again until it comes back', () => {
    let s = playing([]);
    for (let i = 0; i < 100 && !s.exhausted; i++) s = tickState(s, 0.1, now, RUN);
    expect(s.exhausted).toBe(true);
    s = tickState(s, 0.1, now, RUN);
    expect(s.running).toBe(false);
    for (let i = 0; i < 100 && s.exhausted; i++) s = tickState(s, 0.1, now);
    expect(s.stamina).toBeGreaterThanOrEqual(STAMINA_RECOVER_AT);
    expect(tickState(s, 0.1, now, RUN).running).toBe(true);
  });

  it('the hounds hear you running', () => {
    const hound = awake(makeGhoul('WHISPER_HOUND', { x: 0, z: -20 }));
    let s = playing([hound], { player: at(0, 0, Math.PI) }); // running away, south
    s = tickState(s, 0.05, now, { forward: 1, strafe: 0, turn: 0, run: true });
    expect(s.ghouls[0]?.z).toBeGreaterThan(-20);
  });
});

// ── Danger at the edges of the screen ──────────────────────────────────────

describe('danger', () => {
  it('is nothing when nothing is near', () => {
    expect(dangerLevel(playing([]))).toBe(0);
  });

  it('rises as something that can kill you closes in', () => {
    const far = dangerLevel(playing([awake(makeGhoul('CRAWLER', { x: 0, z: -9 }))]));
    const near = dangerLevel(playing([awake(makeGhoul('CRAWLER', { x: 0, z: -2 }))]));
    expect(near).toBeGreaterThan(far);
    expect(near).toBeGreaterThan(0.7);
  });

  it('property: it always stays within [0, 1]', () => {
    const kind = fc.constantFrom<CreatureKind>(
      'WEEPING_STONE',
      'CRAWLER',
      'WHISPER_HOUND',
      'WAILING_GHOST',
      'HOLLOW_DECOY',
      'POCONG',
      'SHADE',
      'MOURNER',
      'HOWLER',
      'BRUTE',
    );
    const ghoul = fc.record({
      kind,
      x: fc.double({ min: -40, max: 40, noNaN: true }),
      z: fc.double({ min: -40, max: 40, noNaN: true }),
    });
    fc.assert(
      fc.property(
        fc.array(ghoul, { maxLength: 12 }),
        fc.double({ min: 0, max: 100, noNaN: true }),
        (gs, fear) => {
          const ghouls = gs.map((g) => awake(makeGhoul(g.kind, { x: g.x, z: g.z })));
          const d = dangerLevel(playing(ghouls, { fearLevel: fear }));
          expect(d).toBeGreaterThanOrEqual(0);
          expect(d).toBeLessThanOrEqual(1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('looks toward the boss as it comes for you at the altar', () => {
    const s = playing([], { phase: 'BOSS', bossDistance: 3, bossAngle: bearing(START, ALTAR) });
    expect(dangerLevel(s)).toBeGreaterThan(0.8);
  });
});
