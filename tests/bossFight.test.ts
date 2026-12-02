/**
 * Tests for the altar trap and the giant stalker boss (src/game/bossFight.ts),
 * driven through the state machine.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import {
  enterBoss,
  bossInGaze,
  bossStage,
  TRAP_MS,
  BOSS_RISE_MS,
  BOSS_HOLD_MS,
  BOSS_START_DISTANCE,
  BOSS_CATCH_DISTANCE,
  BOSS_IGNITE_PUSH,
  BOSS_WARD_BREAK_DISTANCE,
  BOSS_BIND_MS,
  BOSS_BREAK_FREE_REMAINING,
} from '../src/game/bossFight';
import { initialState, applyEvent, tickState, NO_INTENT } from '../src/game/stateMachine';
import type { GameState } from '../src/game/stateMachine';
import {
  ALTAR,
  ALTAR_STAND,
  ALTAR_TRIGGER_RADIUS,
  GEMS_TO_OPEN_ALTAR,
  clearColliders,
} from '../src/game/world';
import type { CreatureKind } from '../src/game/world';
import { bearing } from '../src/game/player';
import { SPELL_COOLDOWN_MS } from '../src/config/constants';

/** Enough gemstones for the altar to let you in. */
const FIVE_GEMS: CreatureKind[] = Array.from({ length: GEMS_TO_OPEN_ALTAR }, () => 'CRAWLER');

let now = 5_000_000;
function advance(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}
beforeEach(() => {
  now = 5_000_000;
  vi.useFakeTimers();
  vi.setSystemTime(now);
  clearColliders();
});
afterEach(() => vi.useRealTimers());

const playing = (extra: Partial<GameState> = {}): GameState => ({
  ...initialState(),
  phase: 'PLAY',
  ...extra,
});

/** A boss fight just past the rise, the boss straight ahead. */
function fight(): GameState {
  const s = enterBoss(playing({ player: { ...ALTAR_STAND, heading: 0 } }), now);
  advance(BOSS_RISE_MS + 10);
  return s;
}
const lookAway = (s: GameState): GameState => ({
  ...s,
  player: { ...s.player, heading: s.bossAngle + Math.PI },
});

describe('the altar trap', () => {
  it('stepping near the altar, carrying the gemstones, takes your body', () => {
    const near = { x: ALTAR.x, z: ALTAR.z + ALTAR_TRIGGER_RADIUS - 1, heading: 0 };
    const s = tickState(playing({ player: near, gems: FIVE_GEMS }), 0.016, now);
    expect(s.phase).toBe('TRAPPED');
    expect(s.trappedAt).toBe(now);
  });

  it('your body walks itself to the stone — your keys do nothing — then it rises', () => {
    const start = { x: ALTAR.x + 6, z: ALTAR.z + 8, heading: 2 };
    let s = tickState(playing({ player: start, gems: FIVE_GEMS }), 0.016, now);
    expect(s.phase).toBe('TRAPPED');
    for (let t = 0; t < TRAP_MS; t += 100) {
      advance(100);
      s = tickState(s, 0.1, now, { forward: -1, strafe: 1, turn: 1 }); // trying to flee
    }
    advance(100);
    s = tickState(s, 0.1, now);
    expect(s.phase).toBe('BOSS');
    expect(s.player.x).toBeCloseTo(ALTAR_STAND.x);
    expect(s.player.z).toBeCloseTo(ALTAR_STAND.z);
  });
});

describe('the boss', () => {
  it('rises straight ahead of you, beyond the altar', () => {
    const s = enterBoss(playing(), now);
    expect(s.phase).toBe('BOSS');
    expect(s.bossDistance).toBe(BOSS_START_DISTANCE);
    expect(s.bossAngle).toBeCloseTo(bearing(ALTAR_STAND, ALTAR));
    expect(bossInGaze(s)).toBe(true);
  });

  it('blinks are forgiven while it rises', () => {
    const s = enterBoss(playing(), now);
    const b = applyEvent(s, { type: 'BLINK', durationMs: 150, timestamp: now + 100 });
    expect(b.bossDistance).toBe(BOSS_START_DISTANCE);
  });

  it('held in your gaze it cannot move, and dawn comes closer', () => {
    let s = fight();
    const d = s.bossDistance;
    s = tickState(s, 1, now);
    expect(s.bossDistance).toBe(d);
    expect(s.bossTimerRemaining).toBeCloseTo(BOSS_HOLD_MS - 1000);
  });

  it('look away and it circles toward your back and closes in', () => {
    let s = lookAway(fight());
    const a = s.bossAngle;
    s = tickState(s, 1, now);
    expect(s.bossDistance).toBeLessThan(BOSS_START_DISTANCE);
    expect(s.bossAngle).not.toBeCloseTo(a);
    expect(s.bossTimerRemaining).toBe(BOSS_HOLD_MS); // no progress while you look away
  });

  it('shutting your eyes counts as looking away', () => {
    let s = applyEvent(fight(), { type: 'LONG_CLOSE', active: true, durationMs: 2000 });
    s = tickState(s, 1, now);
    expect(s.bossDistance).toBeLessThan(BOSS_START_DISTANCE);
  });

  it('you must not blink: the first blink breaks your ward and it is suddenly on you', () => {
    const s = applyEvent(fight(), { type: 'BLINK', durationMs: 150, timestamp: now });
    expect(s.phase).toBe('BOSS');
    expect(s.bossBlinkCount).toBe(1);
    expect(s.bossDistance).toBeLessThanOrEqual(BOSS_WARD_BREAK_DISTANCE);
    expect(s.bossSurgeAt).toBe(now);
  });

  it('a second blink ends the night', () => {
    let s = applyEvent(fight(), { type: 'BLINK', durationMs: 150, timestamp: now });
    s = applyEvent(s, { type: 'BLINK', durationMs: 150, timestamp: now + 400 });
    expect(s.phase).toBe('DEFEAT');
    expect(s.defeatCause).toBe('BOSS');
    expect(s.bossDistance).toBe(BOSS_CATCH_DISTANCE);
  });

  it('if it reaches you while you look away, the night is over', () => {
    let s = lookAway(fight());
    for (let t = 0; t < 30_000 && s.phase === 'BOSS'; t += 100) {
      advance(100);
      s = { ...tickState(s, 0.1, now), ghouls: [] };
    }
    expect(s.phase).toBe('DEFEAT');
    expect(s.defeatCause).toBe('BOSS');
  });

  it('IGNITE stuns it and drives it back', () => {
    let s = applyEvent(fight(), { type: 'BLINK', durationMs: 150, timestamp: now });
    const d = s.bossDistance;
    s = applyEvent(s, { type: 'SPELL_SPOKEN', spell: 'ignite', confidence: 1, volume: 0.2 });
    expect(s.bossDistance).toBeCloseTo(d + BOSS_IGNITE_PUSH);
    expect(s.bossStunnedUntil).toBeGreaterThan(now);
  });

  it('a blink while IGNITE has it stunned is forgiven', () => {
    let s = applyEvent(fight(), {
      type: 'SPELL_SPOKEN',
      spell: 'ignite',
      confidence: 1,
      volume: 0.2,
    });
    s = applyEvent(s, { type: 'BLINK', durationMs: 150, timestamp: now + 100 });
    expect(s.bossBlinkCount).toBe(0);
  });

  it('it calls crawlers out of the ground at each third of the dawn meter', () => {
    let s = fight();
    for (let t = 0; t < BOSS_HOLD_MS * 0.7; t += 100) {
      advance(100);
      s = tickState(s, 0.1, now, NO_INTENT);
      s = { ...s, ghouls: [] }; // keep crawlers from interfering with the count
    }
    expect(s.bossSummons).toBe(2);
  });

  /** Hold its gaze until the dawn meter is full. */
  function holdUntilBound(): GameState {
    let s = fight();
    for (let t = 0; t <= BOSS_HOLD_MS + 200 && s.bossBoundAt === 0; t += 100) {
      advance(100);
      s = { ...tickState(s, 0.1, now), ghouls: [] };
    }
    return s;
  }
  const rest = (s: GameState): GameState =>
    applyEvent(s, { type: 'SPELL_SPOKEN', spell: 'rest', confidence: 1, volume: 0.2 });

  it('hold its gaze until the meter fills and dawn binds it — it is not over yet', () => {
    const s = holdUntilBound();
    expect(s.phase).toBe('BOSS');
    expect(bossStage(s, now)).toBe('BOUND');
  });

  it('bound by the dawn, the last word — REST — lays it to rest', () => {
    let s = holdUntilBound();
    advance(SPELL_COOLDOWN_MS + 10);
    s = rest(s);
    expect(s.phase).toBe('WIN');
    expect(s.endedAt).toBe(now);
  });

  it('REST before it is bound does not end it', () => {
    let s = fight();
    advance(1000);
    s = rest({ ...tickState(s, 1, now), ghouls: [] });
    expect(s.phase).toBe('BOSS');
  });

  it('too slow with the last word and it tears free; the meter falls back', () => {
    let s = holdUntilBound();
    advance(BOSS_BIND_MS + 100);
    s = { ...tickState(s, 0.1, now), ghouls: [] };
    expect(bossStage(s, now)).toBe('FIGHT');
    expect(s.bossTimerRemaining).toBeCloseTo(BOSS_HOLD_MS * BOSS_BREAK_FREE_REMAINING);
  });

  it('property: the boss is never closer than its catch distance', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('blink', 'away', 'look', 'wait'), { maxLength: 40 }),
        (moves) => {
          let s = fight();
          for (const m of moves) {
            if (s.phase !== 'BOSS') break;
            advance(250);
            if (m === 'blink')
              s = applyEvent(s, { type: 'BLINK', durationMs: 150, timestamp: now });
            if (m === 'away') s = lookAway(s);
            if (m === 'look') s = { ...s, player: { ...s.player, heading: s.bossAngle } };
            s = { ...tickState(s, 0.25, now), ghouls: [] };
            expect(s.bossDistance).toBeGreaterThanOrEqual(BOSS_CATCH_DISTANCE - 1e-9);
          }
        },
      ),
      { numRuns: 80 },
    );
  });
});
