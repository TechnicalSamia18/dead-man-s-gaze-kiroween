/**
 * src/game/ghoulAI.ts
 * The things in the graveyard — pure functions over world positions. No Three.js.
 *
 * Every creature sleeps where it was buried until you come near. Then:
 *
 *  WEEPING_STONE  Each blink, a step toward you. Frozen while you look at it;
 *                 inches closer when you look away.
 *  HOLLOW_DECOY   Moves like a Weeping Stone but is only a phantom: when it
 *                 reaches you it shrieks and dissolves. It cannot kill.
 *  CRAWLER        Rushes you whenever it is NOT in your gaze. Turn around and it
 *                 is right there. Lunges when you blink.
 *  WHISPER_HOUND  Blind to your gaze, hunts by sound: whispered spells draw it,
 *                 shouts bring it running. Prowls when you're blind or terrified.
 *  WAILING_GHOST  When you blink she is suddenly closer — right in front of you,
 *                 screaming. Her touch cannot kill, but it floods you with fear.
 */

import {
  GHOUL_BLINK_STEP_BASE,
  GHOUL_BLINK_STEP_MAX,
  FEAR_WHISPER_HOUND_THRESHOLD,
  GAZE_CONE_HALF_ANGLE_RAD,
} from '../config/constants';
import type { CreatureKind, Point } from './world';
import { SPAWNS } from './world';
import { angleDelta, bearing } from './player';
import type { Player } from './player';

export type GhoulArchetype = CreatureKind;

export interface GhoulState {
  readonly id: string;
  readonly archetype: GhoulArchetype;
  readonly x: number;
  readonly z: number;
  /** Where it was buried — the ghost returns here after touching you. */
  readonly homeX: number;
  readonly homeZ: number;
  /** Asleep until the player comes within its wake radius. */
  readonly awake: boolean;
  readonly stunnedUntil: number;
  readonly silencedUntil: number;
  /** Last time it lunged, appeared or shrieked — renderer and audio react to it. */
  readonly startledAt: number;
  /** The ghost won't return to you before this. */
  readonly restUntil: number;
}

// ── Tuning ─────────────────────────────────────────────────────────────────

/** How close you must come before each kind wakes. */
export const WAKE_RADIUS: Record<GhoulArchetype, number> = {
  WEEPING_STONE: 16,
  HOLLOW_DECOY: 16,
  CRAWLER: 20,
  WHISPER_HOUND: 24,
  WAILING_GHOST: 14,
};
/** Within this distance a killer has you. */
export const CATCH_RADIUS = 1.3;
/** The gaze only holds what is near enough to see through the fog. */
export const GAZE_RANGE = 30;

export const STONE_CREEP_SPEED = 0.35; // m/s, out of your gaze
export const STONE_BLIND_SPEED = 0.7; // m/s, while your eyes are shut
export const CRAWLER_SPEED = 2.6; // m/s — faster than you walk
export const CRAWLER_LUNGE = 3;
export const HOUND_PROWL_SPEED = 0.9;
export const HOUND_WHISPER_STEP = 1.5;
export const HOUND_SHOUT_STEP = 5;
export const GHOST_APPEAR_STEP = 3.2; // each blink she is this much closer
export const GHOST_TOUCH_RADIUS = 1.6;
export const GHOST_REST_MS = 9000;

/** Kinds that end the run when they reach you. */
export function isKiller(kind: GhoulArchetype): boolean {
  return kind === 'WEEPING_STONE' || kind === 'CRAWLER' || kind === 'WHISPER_HOUND';
}

// ── Spawning ───────────────────────────────────────────────────────────────

let _nextId = 0;

/** Everything in the graveyard, asleep where it was laid. */
export function spawnGraveyard(): GhoulState[] {
  return SPAWNS.map((s) => makeGhoul(s.kind, s.at));
}

export function makeGhoul(kind: GhoulArchetype, at: Point): GhoulState {
  _nextId += 1;
  return {
    id: `ghoul_${_nextId}`,
    archetype: kind,
    x: at.x,
    z: at.z,
    homeX: at.x,
    homeZ: at.z,
    awake: false,
    stunnedUntil: 0,
    silencedUntil: 0,
    startledAt: 0,
    restUntil: 0,
  };
}

// ── Geometry helpers ───────────────────────────────────────────────────────

export function distanceTo(g: GhoulState, p: Point): number {
  return Math.hypot(g.x - p.x, g.z - p.z);
}

/** Is this creature held in your gaze (in view, near enough, eyes open)? */
export function inGaze(g: GhoulState, player: Player, gaze: number): boolean {
  if (distanceTo(g, player) > GAZE_RANGE) return false;
  return Math.abs(angleDelta(bearing(player, g), gaze)) <= GAZE_CONE_HALF_ANGLE_RAD;
}

/** Move `step` metres straight toward the player (never past them). */
function approach(g: GhoulState, player: Player, step: number): GhoulState {
  const d = distanceTo(g, player);
  if (d <= 0.001 || step <= 0) return g;
  const k = Math.min(step, d) / d;
  return { ...g, x: g.x + (player.x - g.x) * k, z: g.z + (player.z - g.z) * k };
}

/** Each blink, stones step this far — further the more frightened you are. */
export function blinkStep(fearLevel: number): number {
  const t = fearLevel / 100;
  return GHOUL_BLINK_STEP_BASE + t * (GHOUL_BLINK_STEP_MAX - GHOUL_BLINK_STEP_BASE);
}

// ── Every frame ────────────────────────────────────────────────────────────

export interface WorldView {
  readonly player: Player;
  /** Where the player is looking (heading + head glance). */
  readonly gaze: number;
  readonly eyesClosed: boolean;
  readonly fearLevel: number;
  readonly now: number;
}

export function tickGhouls(
  ghouls: readonly GhoulState[],
  view: WorldView,
  dt: number,
): GhoulState[] {
  return ghouls.map((g) => tickOne(g, view, dt));
}

function tickOne(g0: GhoulState, v: WorldView, dt: number): GhoulState {
  let g = g0;
  const d = distanceTo(g, v.player);
  if (!g.awake) {
    if (d > WAKE_RADIUS[g.archetype] || v.now < g.restUntil) return g;
    g = { ...g, awake: true, startledAt: v.now };
  }
  if (g.stunnedUntil > v.now) return g;

  const seen = !v.eyesClosed && inGaze(g, v.player, v.gaze);
  switch (g.archetype) {
    case 'WEEPING_STONE':
    case 'HOLLOW_DECOY':
      if (seen) return g;
      return approach(g, v.player, (v.eyesClosed ? STONE_BLIND_SPEED : STONE_CREEP_SPEED) * dt);

    case 'CRAWLER':
      return seen ? g : approach(g, v.player, CRAWLER_SPEED * dt);

    case 'WHISPER_HOUND': {
      if (g.silencedUntil > v.now) return g;
      const prowl = v.eyesClosed || v.fearLevel > FEAR_WHISPER_HOUND_THRESHOLD;
      return prowl ? approach(g, v.player, HOUND_PROWL_SPEED * dt) : g;
    }

    case 'WAILING_GHOST':
      return g; // she only moves when you blink
  }
}

// ── When you blink ─────────────────────────────────────────────────────────

export function blinkGhouls(ghouls: readonly GhoulState[], view: WorldView): GhoulState[] {
  return ghouls.map((g) => {
    if (!g.awake || g.stunnedUntil > view.now) return g;
    switch (g.archetype) {
      case 'WEEPING_STONE':
      case 'HOLLOW_DECOY':
        // Your eyes were shut — gazed or not, it moved.
        return approach(g, view.player, blinkStep(view.fearLevel));
      case 'CRAWLER':
        return { ...approach(g, view.player, CRAWLER_LUNGE), startledAt: view.now };
      case 'WHISPER_HOUND':
        return g;
      case 'WAILING_GHOST': {
        // She reappears closer — straight ahead of you, where you are looking.
        const dist = Math.max(
          GHOST_TOUCH_RADIUS * 0.9,
          distanceTo(g, view.player) - GHOST_APPEAR_STEP,
        );
        const ahead = view.gaze + (Math.random() - 0.5) * 0.5;
        return {
          ...g,
          x: view.player.x + Math.sin(ahead) * dist,
          z: view.player.z - Math.cos(ahead) * dist,
          startledAt: view.now,
        };
      }
    }
  });
}

// ── When you speak ─────────────────────────────────────────────────────────

/** Whisper-Hounds hear every word; a shout brings them running. */
export function voiceGhouls(
  ghouls: readonly GhoulState[],
  view: WorldView,
  loud: boolean,
): GhoulState[] {
  return ghouls.map((g) => {
    if (g.archetype !== 'WHISPER_HOUND' || g.silencedUntil > view.now) return g;
    // A shout wakes hounds from far away.
    const hears =
      g.awake || distanceTo(g, view.player) <= WAKE_RADIUS.WHISPER_HOUND * (loud ? 2 : 1);
    if (!hears) return g;
    const step = loud ? HOUND_SHOUT_STEP : HOUND_WHISPER_STEP;
    return { ...approach(g, view.player, step), awake: true, startledAt: view.now };
  });
}

// ── Spells ─────────────────────────────────────────────────────────────────

/** Nearest awake creature held in your gaze within `range`, or null. */
export function nearestInGaze(
  ghouls: readonly GhoulState[],
  view: WorldView,
  range: number,
): GhoulState | null {
  let best: GhoulState | null = null;
  let bestD = range;
  for (const g of ghouls) {
    const d = distanceTo(g, view.player);
    if (d <= bestD && inGaze(g, view.player, view.gaze)) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

/** Drive a creature back the way it came and daze it. */
export function repel(
  g: GhoulState,
  player: Player,
  metres: number,
  stunUntil: number,
): GhoulState {
  const d = Math.max(0.001, distanceTo(g, player));
  return {
    ...g,
    x: g.x + ((g.x - player.x) / d) * metres,
    z: g.z + ((g.z - player.z) / d) * metres,
    stunnedUntil: stunUntil,
  };
}

/** The ghost, satisfied for now, goes back to her grave. */
export function sendHome(g: GhoulState, now: number): GhoulState {
  return {
    ...g,
    x: g.homeX,
    z: g.homeZ,
    awake: false,
    restUntil: now + GHOST_REST_MS,
    startledAt: now,
  };
}
