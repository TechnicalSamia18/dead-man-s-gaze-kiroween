/**
 * src/game/player.ts
 * The night-watch archivist on foot — pure movement and collision, no DOM.
 *
 * Heading 0 faces north (−Z); positive heading turns right (clockwise from above),
 * matching the angle convention used everywhere: direction = (sin h, −cos h).
 * The webcam's HEAD_YAW is a glance on top of the heading, not a turn.
 */

import { isWalkable, collidersNear } from './world';
import type { Point } from './world';

export interface Player {
  readonly x: number;
  readonly z: number;
  /** Body facing, radians, unbounded. */
  readonly heading: number;
}

/** What the keys are asking for this frame, each in −1…1. */
export interface MoveIntent {
  readonly forward: number;
  readonly strafe: number; // +1 = step right
  readonly turn: number; // +1 = turn right
  /** Mouse look this frame, in radians (+ = right). Applied as is, not scaled by time. */
  readonly look?: number;
  /** Shift held: run, if there is breath left. */
  readonly run?: boolean;
}

export const WALK_SPEED = 2.4; // m/s — a cautious, frightened pace
export const BACKSTEP_FACTOR = 0.6; // stepping backwards is slower
export const STRAFE_FACTOR = 0.75;
export const TURN_SPEED = 1.9; // rad/s
export const PLAYER_RADIUS = 0.35;

// ── Running ────────────────────────────────────────────────────────────────
export const RUN_FACTOR = 1.75; // ≈ 4.2 m/s — faster than a crawler, for a while
export const STAMINA_MAX = 100;
export const STAMINA_DRAIN_PER_S = 22; // ≈ 4.5 s of running from full
export const STAMINA_REGEN_PER_S = 14;
/** Run yourself to empty and you cannot run again until breath returns to this. */
export const STAMINA_RECOVER_AT = 35;
/** While running, your footfalls carry to the hounds this often. */
export const RUN_NOISE_MS = 1200;

/** Running only means something going forward, with breath to spare. */
export function isRunning(intent: MoveIntent, stamina: number, exhausted: boolean): boolean {
  return intent.run === true && intent.forward > 0 && stamina > 0 && !exhausted;
}

/** Breath after one frame: drains while running, comes back while not. */
export function updateStamina(
  stamina: number,
  exhausted: boolean,
  running: boolean,
  dt: number,
): { stamina: number; exhausted: boolean } {
  if (running) {
    const next = Math.max(0, stamina - STAMINA_DRAIN_PER_S * dt);
    return { stamina: next, exhausted: next <= 0 };
  }
  const next = Math.min(STAMINA_MAX, stamina + STAMINA_REGEN_PER_S * dt);
  return { stamina: next, exhausted: exhausted && next < STAMINA_RECOVER_AT };
}

export interface MoveOptions {
  /** Multiplies walking speed (running). */
  readonly speedFactor?: number;
  /** Extra walls on top of the map (the altar's seal). */
  readonly blocked?: (p: Point) => boolean;
}

export const START: Player = { x: 0, z: 0, heading: 0 };

/** Where the player is looking: body heading plus the head's glance. */
export function gazeHeading(player: Player, headYaw: number): number {
  return player.heading + headYaw;
}

/** Signed smallest difference between two angles, in −π…π. */
export function angleDelta(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Compass bearing from one point to another, in the heading convention. */
export function bearing(from: Point, to: Point): number {
  return Math.atan2(to.x - from.x, -(to.z - from.z));
}

/** Advance the player by one frame of input. Slides along walls instead of sticking. */
export function movePlayer(
  player: Player,
  intent: MoveIntent,
  dt: number,
  options: MoveOptions = {},
): Player {
  // Keys turn at a steady rate; the mouse turns by exactly how far it moved.
  const look = Number.isFinite(intent.look) ? (intent.look ?? 0) : 0;
  const heading = player.heading + clamp1(intent.turn) * TURN_SPEED * dt + look;

  const fwd = clamp1(intent.forward);
  const side = clamp1(intent.strafe);
  const speed = WALK_SPEED * (options.speedFactor ?? 1) * dt;
  const f = fwd * (fwd < 0 ? BACKSTEP_FACTOR : 1) * speed;
  const s = side * STRAFE_FACTOR * speed;
  const dx = Math.sin(heading) * f + Math.cos(heading) * s;
  const dz = -Math.cos(heading) * f + Math.sin(heading) * s;

  if (dx === 0 && dz === 0) return heading === player.heading ? player : { ...player, heading };

  // Try the full step, then each axis alone (sliding along an obstacle).
  for (const [mx, mz] of [
    [dx, dz],
    [dx, 0],
    [0, dz],
  ] as const) {
    const next = resolve({ x: player.x + mx, z: player.z + mz }, options.blocked);
    if (next !== null) return { x: next.x, z: next.z, heading };
  }
  return { ...player, heading };
}

/** Push a candidate position out of solid props; null if it leaves the walkable ground. */
function resolve(p: Point, blocked?: (p: Point) => boolean): Point | null {
  let x = p.x;
  let z = p.z;
  for (const c of collidersNear(p)) {
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz);
    const min = c.r + PLAYER_RADIUS;
    if (d < min) {
      if (d < 1e-6) return null;
      x = c.x + (dx / d) * min;
      z = c.z + (dz / d) * min;
    }
  }
  const out = { x, z };
  if (!isWalkable(out)) return null;
  return blocked !== undefined && blocked(out) ? null : out;
}

function clamp1(v: number): number {
  return Math.max(-1, Math.min(1, v));
}
