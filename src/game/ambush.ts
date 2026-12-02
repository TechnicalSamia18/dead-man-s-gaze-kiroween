/**
 * src/game/ambush.ts
 * The small ones that appear out of nowhere — pure functions, no Three.js.
 *
 * Only the five guardians are placed in the graveyard. Everything else —
 * Weeping Stones, crawlers, hounds, the girl, the phantoms — is waiting for you
 * on the way. Every so often, as you walk, one of them is suddenly *there*:
 * behind you or off to your side, where you were not looking, already awake.
 *
 *  - Never in the Old Rows, where you arrive, and never at the altar.
 *  - Only after you have walked a while, and not too often.
 *  - Never more than a couple at a time; one left far behind loses you.
 *  - Never the same kind twice in a row.
 */

import { GAZE_CONE_HALF_ANGLE_RAD } from '../config/constants';
import type { CreatureKind, Point } from './world';
import {
  isWalkable,
  RING_CENTER,
  RING_RADIUS,
  ALTAR,
  ALTAR_ARENA_RADIUS,
} from './world';
import { makeGhoul, distanceTo } from './ghoulAI';
import type { GhoulState } from './ghoulAI';
import { angleDelta, bearing } from './player';
import type { Player } from './player';

/** The kinds that wander: they appear on the way, and carry no gemstone. */
export const WANDERERS: readonly CreatureKind[] = [
  'WEEPING_STONE',
  'CRAWLER',
  'WHISPER_HOUND',
  'WAILING_GHOST',
  'HOLLOW_DECOY',
];

/** Walk this far (outside the Old Rows) between one appearing and the next. */
export const AMBUSH_EVERY_M = 26;
/** …and at least this long. */
export const AMBUSH_MIN_GAP_MS = 14000;
/** Never more of them about at once. */
export const AMBUSH_MAX_ALIVE = 2;
/** How far from you one appears. */
export const AMBUSH_MIN_DISTANCE = 13;
export const AMBUSH_MAX_DISTANCE = 18;
/** Leave one this far behind and it has lost you. */
export const WANDERER_LOSE_DISTANCE = 45;
/** Not until you are this far past the Old Rows' fence. */
export const AMBUSH_RING_MARGIN = 4;
/** Not this close to the altar's clearing. */
export const AMBUSH_ALTAR_MARGIN = 12;
/** Room between one that appears and anything already there. */
const AMBUSH_CLEARANCE = 5;
/** It appears at least this far outside your gaze. */
const AMBUSH_OUT_OF_SIGHT = GAZE_CONE_HALF_ANGLE_RAD + 0.25;

export interface AmbushClock {
  /** Metres walked outside the Old Rows since the last one appeared. */
  readonly walked: number;
  readonly lastAt: number;
  readonly lastKind: CreatureKind | null;
}

/** Is this a place where something may appear around you? */
export function ambushAllowedAt(p: Point): boolean {
  const fromRing = Math.hypot(p.x - RING_CENTER.x, p.z - RING_CENTER.z);
  const fromAltar = Math.hypot(p.x - ALTAR.x, p.z - ALTAR.z);
  return (
    fromRing > RING_RADIUS + AMBUSH_RING_MARGIN &&
    fromAltar > ALTAR_ARENA_RADIUS + AMBUSH_ALTAR_MARGIN
  );
}

/** Metres to count toward the next ambush for one step from `from` to `to`. */
export function walkedToward(from: Point, to: Point): number {
  return ambushAllowedAt(to) ? Math.hypot(to.x - from.x, to.z - from.z) : 0;
}

/** Wanderers you have left far behind are gone. */
export function loseWanderers(ghouls: readonly GhoulState[], player: Point): GhoulState[] {
  return ghouls.filter((g) => !g.wanderer || distanceTo(g, player) <= WANDERER_LOSE_DISTANCE);
}

/**
 * If it is time, something appears out of nowhere. Returns the ghouls (with
 * the new one added) and the one that appeared, or null if nothing did.
 * `rand` is injected (0 ≤ rand() < 1) so tests can pin it down.
 */
export function maybeAmbush(
  ghouls: readonly GhoulState[],
  player: Player,
  gaze: number,
  clock: AmbushClock,
  now: number,
  rand: () => number,
): { ghouls: GhoulState[]; spawned: GhoulState | null } {
  const none = { ghouls: [...ghouls], spawned: null };
  if (clock.walked < AMBUSH_EVERY_M || now - clock.lastAt < AMBUSH_MIN_GAP_MS) return none;
  if (!ambushAllowedAt(player)) return none;
  if (ghouls.filter((g) => g.wanderer).length >= AMBUSH_MAX_ALIVE) return none;

  const at = ambushSpot(ghouls, player, gaze, rand);
  if (at === null) return none;
  const kind = pickKind(clock.lastKind, rand);
  const spawned: GhoulState = {
    ...makeGhoul(kind, at, true),
    awake: true,
    startledAt: now,
    nextActAt: now,
  };
  return { ghouls: [...ghouls, spawned], spawned };
}

/** Somewhere behind you or off to your side, on open ground, clear of the others. */
function ambushSpot(
  ghouls: readonly GhoulState[],
  player: Player,
  gaze: number,
  rand: () => number,
): Point | null {
  const behind = gaze + Math.PI;
  const swing = (rand() - 0.5) * 0.6;
  for (const offset of [0, 0.7, -0.7, 1.3, -1.3, 1.9, -1.9]) {
    const a = behind + swing + offset;
    const d = AMBUSH_MIN_DISTANCE + rand() * (AMBUSH_MAX_DISTANCE - AMBUSH_MIN_DISTANCE);
    const p = { x: player.x + Math.sin(a) * d, z: player.z - Math.cos(a) * d };
    if (!isWalkable(p) || !ambushAllowedAt(p)) continue;
    if (Math.abs(angleDelta(bearing(player, p), gaze)) <= AMBUSH_OUT_OF_SIGHT) continue;
    if (ghouls.some((g) => distanceTo(g, p) < AMBUSH_CLEARANCE)) continue;
    return p;
  }
  return null;
}

/** Any wandering kind but the one that came last. */
function pickKind(last: CreatureKind | null, rand: () => number): CreatureKind {
  const choices = WANDERERS.filter((k) => k !== last);
  return choices[Math.min(choices.length - 1, Math.floor(rand() * choices.length))] ?? 'CRAWLER';
}
