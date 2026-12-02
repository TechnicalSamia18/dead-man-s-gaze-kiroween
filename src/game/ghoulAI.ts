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
 *  POCONG         Wrapped in its burial shroud, it cannot walk: it hops. A hop on
 *                 every blink, and another every moment you look away. Bound too
 *                 tight for BEGONE to move it.
 *  SHADE          You cannot see it. It drifts toward you, gaze or no gaze — until
 *                 REVEAL shows it; then, held in your gaze, it stops.
 *  MOURNER        Keeps her distance, backing away if you come for her, and while
 *                 you are not looking at her she hurls her wail at you. A wail that
 *                 reaches you floods you with fear and drains the lantern.
 *                 SILENCE stops her voice.
 *  HOWLER         Rushes you when unwatched, lunges hard on every blink — and while
 *                 you are not looking at it, it howls, waking everything near it.
 *  BRUTE          Your gaze means nothing to it: it never stops walking toward you.
 *                 It takes two RESTs to put down.
 */

import {
  GHOUL_BLINK_STEP_BASE,
  GHOUL_BLINK_STEP_MAX,
  FEAR_WHISPER_HOUND_THRESHOLD,
  GAZE_CONE_HALF_ANGLE_RAD,
} from '../config/constants';
import type { CreatureKind, Point } from './world';
import { SPAWNS, isWalkable } from './world';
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
  /** Last time it lunged, appeared, hopped, howled or shrieked — renderer and audio react. */
  readonly startledAt: number;
  /** The ghost won't return to you before this. */
  readonly restUntil: number;
  /** RESTs still needed to put it down for good (the Brute takes two). */
  readonly wounds: number;
  /** Its next hop (Pocong), wail (Mourner) or howl (Howler) is due at this time. */
  readonly nextActAt: number;
  /** Appeared out of nowhere on the way (not a guardian): left far behind, it is gone. */
  readonly wanderer: boolean;
}

/** A Mourner's wail, flying straight at where you stood when she let it go. */
export interface Wail {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Unit direction of travel. */
  readonly dx: number;
  readonly dz: number;
  /** Metres flown so far. */
  readonly travelled: number;
  readonly bornAt: number;
}

// ── Tuning ─────────────────────────────────────────────────────────────────

/** How close you must come before each kind wakes. */
export const WAKE_RADIUS: Record<GhoulArchetype, number> = {
  WEEPING_STONE: 16,
  HOLLOW_DECOY: 16,
  CRAWLER: 20,
  WHISPER_HOUND: 24,
  WAILING_GHOST: 14,
  POCONG: 14,
  SHADE: 12,
  MOURNER: 26,
  HOWLER: 18,
  BRUTE: 18,
};

export const POCONG_HOP = 1.8; // metres per hop
export const POCONG_HOP_MS = 1500; // a hop this often while you look away
export const SHADE_SPEED = 0.8; // m/s, while unrevealed or unwatched
export const SHADE_BLINK_STEP = 1;
/**
 * REVEAL shows the Shade this long — longer than REVEAL's own outline (3 s), so
 * there is time for IGNITE and then REST despite the 1.5 s spell cooldown.
 */
export const SHADE_EXPOSED_MS = 6000;
export const MOURNER_NEAR = 14; // closer than this and she backs away
export const MOURNER_FAR = 22; // further than this and she follows
export const MOURNER_SPEED = 1.4; // slower than you walk: you can catch her
export const MOURNER_RANGE = 28; // she throws from up to this far
export const MOURNER_THROW_MS = 3800;
export const WAIL_SPEED = 9; // m/s — fast, but you can step aside
export const WAIL_HIT_RADIUS = 0.9;
export const WAIL_MAX_TRAVEL = 34;
export const HOWLER_SPEED = 1.6;
export const HOWLER_LUNGE = 4;
export const HOWL_MS = 7000;
export const HOWL_RADIUS = 30; // a howl wakes everything this close to the howler
export const BRUTE_SPEED = 0.85;
export const BRUTE_WOUNDS = 2;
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

/** Kinds that end the run when they reach you. The ghost, decoys and the Mourner cannot. */
export function isKiller(kind: GhoulArchetype): boolean {
  return (
    kind === 'WEEPING_STONE' ||
    kind === 'CRAWLER' ||
    kind === 'WHISPER_HOUND' ||
    kind === 'POCONG' ||
    kind === 'SHADE' ||
    kind === 'HOWLER' ||
    kind === 'BRUTE'
  );
}

// ── Spawning ───────────────────────────────────────────────────────────────

let _nextId = 0;

/** Everything in the graveyard, asleep where it was laid. */
export function spawnGraveyard(): GhoulState[] {
  return SPAWNS.map((s) => makeGhoul(s.kind, s.at));
}

export function makeGhoul(kind: GhoulArchetype, at: Point, wanderer = false): GhoulState {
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
    wounds: kind === 'BRUTE' ? BRUTE_WOUNDS : 1,
    nextActAt: 0,
    wanderer,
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
  /** REVEAL is burning: the Shade can be seen (and so held by your gaze). */
  readonly revealed: boolean;
}

/** Is this creature watched right now? A Shade only counts once REVEAL shows it. */
export function isSeen(g: GhoulState, v: WorldView): boolean {
  if (v.eyesClosed) return false;
  if (g.archetype === 'SHADE' && !v.revealed) return false;
  return inGaze(g, v.player, v.gaze);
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
    g = wake(g, v.now);
  }
  if (g.stunnedUntil > v.now) return g;

  const seen = isSeen(g, v);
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

    case 'POCONG':
      // It cannot walk, only hop — and never while you are looking at it.
      if (seen || v.now < g.nextActAt) return g;
      return { ...approach(g, v.player, POCONG_HOP), nextActAt: v.now + POCONG_HOP_MS, startledAt: v.now };

    case 'SHADE':
      return seen ? g : approach(g, v.player, SHADE_SPEED * dt);

    case 'MOURNER':
      return keepDistance(g, v.player, dt);

    case 'HOWLER':
      return seen ? g : approach(g, v.player, HOWLER_SPEED * dt);

    case 'BRUTE':
      return approach(g, v.player, BRUTE_SPEED * dt); // your gaze means nothing to it
  }
}

/** Waking: each kind's first act is timed from the moment it opens its eyes. */
function wake(g: GhoulState, now: number): GhoulState {
  const firstAct =
    g.archetype === 'POCONG'
      ? now + POCONG_HOP_MS
      : g.archetype === 'MOURNER'
        ? now + MOURNER_THROW_MS / 2
        : now; // the Howler howls the moment it wakes
  return { ...g, awake: true, startledAt: now, nextActAt: firstAct };
}

/** The Mourner backs away if you come for her and follows if you get too far. */
function keepDistance(g: GhoulState, player: Player, dt: number): GhoulState {
  const d = distanceTo(g, player);
  if (d < MOURNER_NEAR) {
    const step = MOURNER_SPEED * dt;
    const k = step / Math.max(0.001, d);
    const away = { x: g.x + (g.x - player.x) * k, z: g.z + (g.z - player.z) * k };
    // She cannot back into the dead forest: cornered, she stands her ground.
    return isWalkable(away) ? { ...g, ...away } : g;
  }
  if (d > MOURNER_FAR) return approach(g, player, MOURNER_SPEED * dt);
  return g;
}

// ── Her wail ───────────────────────────────────────────────────────────────

let _nextWailId = 0;

/** Every Mourner whose wail is due — awake, unwatched, in range, not silenced — lets it go. */
export function throwWails(
  ghouls: readonly GhoulState[],
  view: WorldView,
): { ghouls: GhoulState[]; wails: Wail[] } {
  const wails: Wail[] = [];
  const out = ghouls.map((g) => {
    if (g.archetype !== 'MOURNER' || !g.awake || view.now < g.nextActAt) return g;
    if (g.stunnedUntil > view.now || g.silencedUntil > view.now) return g;
    const d = distanceTo(g, view.player);
    if (d > MOURNER_RANGE || d < 0.5 || isSeen(g, view)) return g;
    _nextWailId += 1;
    wails.push({
      id: `wail_${_nextWailId}`,
      x: g.x,
      z: g.z,
      dx: (view.player.x - g.x) / d,
      dz: (view.player.z - g.z) / d,
      travelled: 0,
      bornAt: view.now,
    });
    return { ...g, nextActAt: view.now + MOURNER_THROW_MS, startledAt: view.now };
  });
  return { ghouls: out, wails };
}

/** Wails fly straight on. Returns those still flying and how many reached you. */
export function moveWails(
  wails: readonly Wail[],
  player: Point,
  dt: number,
): { wails: Wail[]; hits: number } {
  const flying: Wail[] = [];
  let hits = 0;
  const step = WAIL_SPEED * dt;
  for (const w of wails) {
    const next: Wail = {
      ...w,
      x: w.x + w.dx * step,
      z: w.z + w.dz * step,
      travelled: w.travelled + step,
    };
    if (Math.hypot(next.x - player.x, next.z - player.z) <= WAIL_HIT_RADIUS) hits += 1;
    else if (next.travelled < WAIL_MAX_TRAVEL) flying.push(next);
  }
  return { wails: flying, hits };
}

// ── The howl ───────────────────────────────────────────────────────────────

/** An unwatched Howler howls when it is due: everything asleep near it wakes. */
export function howl(
  ghouls: readonly GhoulState[],
  view: WorldView,
): { ghouls: GhoulState[]; howled: boolean } {
  const howlers = ghouls.filter(
    (g) =>
      g.archetype === 'HOWLER' &&
      g.awake &&
      view.now >= g.nextActAt &&
      g.stunnedUntil <= view.now &&
      !isSeen(g, view),
  );
  if (howlers.length === 0) return { ghouls: [...ghouls], howled: false };
  const ids = new Set(howlers.map((h) => h.id));
  const out = ghouls.map((g) => {
    if (ids.has(g.id)) return { ...g, nextActAt: view.now + HOWL_MS, startledAt: view.now };
    if (g.awake || view.now < g.restUntil) return g;
    const heard = howlers.some((h) => Math.hypot(h.x - g.x, h.z - g.z) <= HOWL_RADIUS);
    return heard ? wake(g, view.now) : g;
  });
  return { ghouls: out, howled: true };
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
      case 'MOURNER':
      case 'BRUTE':
        return g;
      case 'POCONG':
        return { ...approach(g, view.player, POCONG_HOP), startledAt: view.now };
      case 'SHADE':
        return approach(g, view.player, SHADE_BLINK_STEP);
      case 'HOWLER':
        return { ...approach(g, view.player, HOWLER_LUNGE), startledAt: view.now };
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
    // You cannot aim a word at what you cannot see.
    if (g.archetype === 'SHADE' && !view.revealed) continue;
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
