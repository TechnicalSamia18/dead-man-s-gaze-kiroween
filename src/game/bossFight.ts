/**
 * src/game/bossFight.ts
 * The Warden of the Hollow — the staring contest. Pure functions over GameState:
 * no Three.js, no DOM, no clock reads (every timestamp is passed in).
 *
 *   RISING  The fifth ward is sealed. Every ghoul vanishes, the graveyard goes
 *           silent and the Warden rises. Blinks are forgiven while he rises.
 *   STARE   BOSS_STARE_DURATION_MS of unbroken gaze.
 *           First blink: the ward shield breaks and he surges to arm's length.
 *           Second blink: DEFEAT. Holding until the timer empties: WIN (dawn).
 *
 * Closing your eyes for long (LONG_CLOSE) during the stare counts as a blink.
 */

import { BOSS_STARE_DURATION_MS, BOSS_MAX_BLINKS } from '../config/constants';
import type { GameState } from './stateMachine';

/** How long the Warden takes to rise before the stare begins. */
export const BOSS_RISE_MS = 4000;

export type BossStage = 'RISING' | 'STARE';

/** Which part of the encounter we're in. Only meaningful while phase === 'BOSS'. */
export function bossStage(state: GameState, nowMs: number): BossStage {
  return state.bossTimerStart !== null && nowMs >= state.bossTimerStart ? 'STARE' : 'RISING';
}

/** The fifth ward is sealed: clear the graveyard and summon the Warden. */
export function enterBoss(state: GameState, timestamp: number): GameState {
  return {
    ...state,
    phase: 'BOSS',
    ghouls: [],
    graveSightActive: false,
    eyeState: 'OPEN',
    bossTimerStart: timestamp + BOSS_RISE_MS,
    bossTimerRemaining: BOSS_STARE_DURATION_MS,
    bossBlinkCount: 0,
    bossSurgeAt: 0,
  };
}

/** A blink (or long close) during the boss. Forgiven while he is still rising. */
export function bossBlink(state: GameState, timestamp: number): GameState {
  if (bossStage(state, timestamp) === 'RISING') return state;

  const blinks = state.bossBlinkCount + 1;
  if (blinks > BOSS_MAX_BLINKS) {
    return {
      ...state,
      bossBlinkCount: blinks,
      isAlive: false,
      phase: 'DEFEAT',
      defeatCause: 'WARDEN',
      endedAt: timestamp,
    };
  }
  // Shield breaks; he surges. The timer keeps running — no reset.
  return { ...state, bossBlinkCount: blinks, bossSurgeAt: timestamp };
}

/** Per-frame countdown. Dawn comes when the stare is held to zero. */
export function tickBoss(state: GameState, nowMs: number): GameState {
  if (state.bossTimerStart === null) return state;
  const elapsed = Math.max(0, nowMs - state.bossTimerStart);
  const remaining = Math.max(0, BOSS_STARE_DURATION_MS - elapsed);
  if (remaining <= 0) {
    return { ...state, bossTimerRemaining: 0, phase: 'WIN', endedAt: nowMs };
  }
  return { ...state, bossTimerRemaining: remaining };
}
