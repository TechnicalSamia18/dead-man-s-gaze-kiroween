/**
 * src/game/bossFight.ts
 * The thing beneath the altar — a giant stalker. Pure functions over GameState.
 *
 *   TRAPPED  You reach the altar and your body is no longer yours: it walks you
 *            to the stone and turns you to face it. The clearing seals.
 *   RISING   It climbs out of the ground behind the altar. Blinks are forgiven.
 *   FIGHT    You cannot move, and you must not blink. While you hold it in your
 *            gaze it is frozen, and the dawn meter fills. Look away — or close
 *            your eyes — and it circles to your back and closes in. At a third
 *            and two-thirds of the meter it shrieks and calls crawlers out of
 *            the ground.
 *            Blink once and your ward breaks: it is suddenly on you. Blink
 *            again and it takes you.
 *   BOUND    The meter is full: dawn holds it. Speak the last word — REST — to
 *            lay it in the earth for good (WIN). Hesitate too long and it tears
 *            free, and the meter falls back.
 *            It reaches you: DEFEAT.
 */

import { ALTAR, ALTAR_STAND, ALTAR_ARENA_RADIUS } from './world';
import { angleDelta, bearing } from './player';
import type { Player } from './player';
import { makeGhoul } from './ghoulAI';
import { GAZE_CONE_HALF_ANGLE_RAD } from '../config/constants';
import type { GameState } from './stateMachine';

export const TRAP_MS = 6500; // the body walks itself to the altar
export const BOSS_RISE_MS = 4500; // it climbs out of the ground
export const BOSS_HOLD_MS = 12000; // total gaze needed to win
export const BOSS_START_DISTANCE = 11;
export const BOSS_CATCH_DISTANCE = 2.4;
export const BOSS_CLOSE_SPEED = 1.15; // m/s while unwatched
export const BOSS_CIRCLE_SPEED = 0.55; // rad/s around you, toward your back
export const BOSS_LUNGE = 2.4; // metres per blink
export const BOSS_IGNITE_PUSH = 4;
export const BOSS_BEGONE_PUSH = 2.5;
export const BOSS_STUN_MS = 3000;
/**
 * Meter fractions at which it shrieks and summons crawlers. None: the gate is
 * shut behind you and nothing else may reach you while you face it.
 */
export const SUMMON_AT: readonly number[] = [];
/** Blinks it forgives: the first breaks your ward; the next one is your last. */
export const BOSS_BLINKS_ALLOWED = 1;
/** When your ward breaks it is suddenly this close (or closer, if it already was). */
export const BOSS_WARD_BREAK_DISTANCE = 4.2;
/** Once bound at dawn, how long you have to speak REST before it tears free. */
export const BOSS_BIND_MS = 7000;
/** Torn free, the meter falls back to this much still needed. */
export const BOSS_BREAK_FREE_REMAINING = 0.35;

export type BossStage = 'RISING' | 'FIGHT' | 'BOUND';

export function bossStage(state: GameState, nowMs: number): BossStage {
  if (state.bossBoundAt > 0) return 'BOUND';
  return state.bossTimerStart !== null && nowMs >= state.bossTimerStart ? 'FIGHT' : 'RISING';
}

/** Where the boss stands, in world coordinates. */
export function bossPosition(state: GameState): { x: number; z: number } {
  return {
    x: state.player.x + Math.sin(state.bossAngle) * state.bossDistance,
    z: state.player.z - Math.cos(state.bossAngle) * state.bossDistance,
  };
}

/** Is the boss held in your gaze right now? */
export function bossInGaze(state: GameState): boolean {
  if (state.graveSightActive) return false;
  const gaze = state.player.heading + state.headYaw;
  return Math.abs(angleDelta(state.bossAngle, gaze)) <= GAZE_CONE_HALF_ANGLE_RAD;
}

/** You stepped into the clearing: your body is taken. */
export function enterTrap(state: GameState, timestamp: number): GameState {
  return {
    ...state,
    phase: 'TRAPPED',
    trappedAt: timestamp,
    graveSightActive: false,
    eyeState: 'OPEN',
    running: false,
    // Everything else in the graveyard falls still and silent.
    ghouls: [],
    wails: [],
  };
}

/** Per-frame while trapped: the body walks to the altar, then it rises. */
export function tickTrap(state: GameState, dt: number, nowMs: number): GameState {
  const t = Math.min(1, (nowMs - state.trappedAt) / TRAP_MS);
  const target = bearing(ALTAR_STAND, ALTAR);
  // Walk, unwillingly, to the stone — and turn to face it.
  const k = Math.min(1, dt * 1.1);
  const player: Player = {
    x: state.player.x + (ALTAR_STAND.x - state.player.x) * k,
    z: state.player.z + (ALTAR_STAND.z - state.player.z) * k,
    heading: state.player.heading + angleDelta(target, state.player.heading) * k,
  };
  const next = { ...state, player };
  return t >= 1 ? enterBoss(next, nowMs) : next;
}

/** It rises behind the altar, straight ahead of you. */
export function enterBoss(state: GameState, timestamp: number): GameState {
  return {
    ...state,
    phase: 'BOSS',
    player: { ...ALTAR_STAND, heading: bearing(ALTAR_STAND, ALTAR) },
    headYaw: 0,
    ghouls: [],
    bossTimerStart: timestamp + BOSS_RISE_MS,
    bossTimerRemaining: BOSS_HOLD_MS,
    bossBlinkCount: 0,
    bossSurgeAt: 0,
    bossAngle: bearing(ALTAR_STAND, ALTAR),
    bossDistance: BOSS_START_DISTANCE,
    bossStunnedUntil: 0,
    bossSummons: 0,
    bossBoundAt: 0,
  };
}

/**
 * A blink at the altar. You must not blink: the first one breaks your ward and
 * it is suddenly on you; the next one ends the night. Forgiven while it is still
 * rising, or while IGNITE has it stunned.
 */
export function bossBlink(state: GameState, timestamp: number): GameState {
  if (bossStage(state, timestamp) === 'RISING' || state.bossStunnedUntil > timestamp) return state;
  const blinks = state.bossBlinkCount + 1;
  if (blinks > BOSS_BLINKS_ALLOWED) {
    return withCatch({ ...state, bossBlinkCount: blinks, bossDistance: 0, bossSurgeAt: timestamp }, timestamp);
  }
  return {
    ...state,
    bossBlinkCount: blinks,
    bossDistance: Math.max(
      BOSS_CATCH_DISTANCE + 0.5,
      Math.min(state.bossDistance - BOSS_LUNGE, BOSS_WARD_BREAK_DISTANCE),
    ),
    bossSurgeAt: timestamp,
  };
}

/** The last word. Bound at dawn, REST lays it in the earth: the night is won. */
export function finishBoss(state: GameState, timestamp: number): GameState {
  if (bossStage(state, timestamp) !== 'BOUND') return state;
  return { ...state, phase: 'WIN', endedAt: timestamp };
}

/** Spells against it. IGNITE stuns and drives it back; BEGONE shoves it. */
export function repelBoss(state: GameState, metres: number, stunUntil: number): GameState {
  return {
    ...state,
    bossDistance: Math.min(ALTAR_ARENA_RADIUS + 2, state.bossDistance + metres),
    bossStunnedUntil: Math.max(state.bossStunnedUntil, stunUntil),
  };
}

/** Per-frame during the fight. */
export function tickBoss(state: GameState, dt: number, nowMs: number): GameState {
  const stage = bossStage(state, nowMs);
  if (stage === 'RISING') return state;
  if (stage === 'BOUND') {
    // Held by the dawn. Too slow with the last word and it tears itself free.
    if (nowMs - state.bossBoundAt < BOSS_BIND_MS) return state;
    return {
      ...state,
      bossBoundAt: 0,
      bossTimerRemaining: BOSS_HOLD_MS * BOSS_BREAK_FREE_REMAINING,
      bossSurgeAt: nowMs,
    };
  }
  let next = state;

  if (bossInGaze(state)) {
    // Held. The dawn meter fills.
    const remaining = Math.max(0, state.bossTimerRemaining - dt * 1000);
    next = { ...next, bossTimerRemaining: remaining };
    if (remaining <= 0) return { ...next, bossBoundAt: nowMs };
    next = maybeSummon(next, nowMs);
  } else if (state.bossStunnedUntil <= nowMs) {
    // Unwatched: it circles toward your back and closes in.
    const gaze = state.player.heading + state.headYaw;
    const away = angleDelta(state.bossAngle, gaze) >= 0 ? 1 : -1;
    next = {
      ...next,
      bossAngle: state.bossAngle + away * BOSS_CIRCLE_SPEED * dt,
      bossDistance: state.bossDistance - BOSS_CLOSE_SPEED * dt,
    };
  }
  return withCatch(next, nowMs);
}

/** At each third of the meter it shrieks and crawlers claw out of the ground. */
function maybeSummon(state: GameState, nowMs: number): GameState {
  const done = 1 - state.bossTimerRemaining / BOSS_HOLD_MS;
  const due = SUMMON_AT.filter((f) => done >= f).length;
  if (due <= state.bossSummons) return state;
  const gaze = state.player.heading + state.headYaw;
  // Behind you, left and right, at the edge of the clearing.
  const crawlers = [gaze + Math.PI * 0.75, gaze - Math.PI * 0.75].map((a) => ({
    ...makeGhoul('CRAWLER', {
      x: state.player.x + Math.sin(a) * (ALTAR_ARENA_RADIUS - 1),
      z: state.player.z - Math.cos(a) * (ALTAR_ARENA_RADIUS - 1),
    }),
    awake: true,
    startledAt: nowMs,
  }));
  return { ...state, bossSummons: due, bossSurgeAt: nowMs, ghouls: [...state.ghouls, ...crawlers] };
}

function withCatch(state: GameState, timestamp: number): GameState {
  if (state.bossDistance > BOSS_CATCH_DISTANCE) return state;
  return {
    ...state,
    bossDistance: BOSS_CATCH_DISTANCE,
    isAlive: false,
    phase: 'DEFEAT',
    defeatCause: 'BOSS',
    endedAt: timestamp,
  };
}
