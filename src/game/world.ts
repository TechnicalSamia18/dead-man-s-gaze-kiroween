/**
 * src/game/world.ts
 * The map of Hollow Creek Graveyard — pure data, no Three.js.
 *
 * You enter through the main gate into the old ring of graves around your
 * starting post, then follow one long winding way north, zone by zone, to the
 * altar hidden deep in the graveyard. Where you can walk is defined here, and
 * both the game rules (collision) and the renderer (where to put things) read it.
 *
 * Coordinates: metres. +X east, −Z north (deeper). Heading 0 faces north.
 */

export interface Point {
  readonly x: number;
  readonly z: number;
}

// ── The way north ─────────────────────────────────────────────────────────

/** The starting ring: fenced, with the main gate at its south edge. */
export const RING_CENTER: Point = { x: 0, z: 0 };
export const RING_RADIUS = 23; // walkable radius inside the fence
export const MAIN_GATE: Point = { x: 0, z: 24.6 };
export const NORTH_GATE: Point = { x: 0, z: -24 };

/**
 * Centre line of the way from the north gate to the altar. The walkable strip is
 * HALF_WIDTH either side of it; dense dead forest closes in beyond.
 */
export const PATH: readonly Point[] = [
  { x: 0, z: -22 },
  { x: 0, z: -42 }, // the broken chapel
  { x: -12, z: -62 },
  { x: -30, z: -84 }, // Devil's Roulette plaza
  { x: -24, z: -108 },
  { x: -2, z: -128 }, // the dead forest
  { x: 16, z: -150 },
  { x: 18, z: -170 }, // crypt yards
  { x: 6, z: -190 },
  { x: 0, z: -208 }, // the altar clearing
];
export const PATH_HALF_WIDTH = 15;

/** The altar, hidden at the very end of the way. */
export const ALTAR: Point = { x: 0, z: -212 };
/** Step inside this radius and the altar takes you. */
export const ALTAR_TRIGGER_RADIUS = 10;
/** Where the trapped player is walked to, facing the altar. */
export const ALTAR_STAND: Point = { x: 0, z: -203 };
/** Radius of the ring of stone that rises to seal the clearing. */
export const ALTAR_ARENA_RADIUS = 13;

// ── Zones ─────────────────────────────────────────────────────────────────

export type ZoneId = 'RING' | 'CHAPEL' | 'ROULETTE' | 'FOREST' | 'CRYPTS' | 'ALTAR';

export interface Zone {
  readonly id: ZoneId;
  readonly name: string;
  readonly center: Point;
  readonly radius: number;
}

export const ZONES: readonly Zone[] = [
  { id: 'RING', name: 'The Old Rows', center: RING_CENTER, radius: 24 },
  { id: 'CHAPEL', name: 'The Broken Chapel', center: { x: 0, z: -46 }, radius: 18 },
  { id: 'ROULETTE', name: "The Devil's Roulette", center: { x: -30, z: -86 }, radius: 20 },
  { id: 'FOREST', name: 'The Dead Wood', center: { x: -4, z: -128 }, radius: 24 },
  { id: 'CRYPTS', name: 'The Crypt Yards', center: { x: 17, z: -168 }, radius: 20 },
  { id: 'ALTAR', name: 'The Altar', center: ALTAR, radius: 18 },
];

/** Which zone a point is in (first match), or null on the way between them. */
export function zoneAt(p: Point): ZoneId | null {
  for (const z of ZONES) {
    if (Math.hypot(p.x - z.center.x, p.z - z.center.z) <= z.radius) return z.id;
  }
  return null;
}

// ── Who waits where ───────────────────────────────────────────────────────

export type CreatureKind =
  | 'WEEPING_STONE' // golem — moves only when you blink or look away
  | 'HOLLOW_DECOY' // golem-shaped phantom — terrifies, cannot kill
  | 'CRAWLER' // stalker — rushes you whenever you are not looking at it
  | 'WHISPER_HOUND' // spider-thing — hunts by sound
  | 'WAILING_GHOST' // the bloodied girl — appears right in front of you when you blink
  | 'POCONG' // the shrouded corpse — hops at you; bound too tight for BEGONE to move it
  | 'SHADE' // a shadow — unseen unless revealed, drifts at you until you see it
  | 'MOURNER' // the hooded woman — keeps her distance and hurls her wail at you
  | 'HOWLER' // the long beast — its howl wakes the dead; lunges hard when you blink
  | 'BRUTE'; // the giant — your gaze means nothing to it; it never stops walking

export interface Spawn {
  readonly kind: CreatureKind;
  readonly at: Point;
}

/**
 * The guardians: one kind in each place on the way, and only they carry a
 * gemstone. The Old Rows, where you arrive, are empty: nothing is in sight at first.
 * Everything else (stones, crawlers, hounds, the girl, the phantoms) is not
 * placed: it appears out of nowhere as you go (see ambush.ts).
 */
export const SPAWNS: readonly Spawn[] = [
  { kind: 'SHADE', at: { x: 6, z: -58 } }, // inside the Broken Chapel
  { kind: 'MOURNER', at: { x: -40, z: -94 } }, // at the Devil's Roulette
  { kind: 'HOWLER', at: { x: 4, z: -127 } }, // in the Dead Wood
  { kind: 'POCONG', at: { x: 22, z: -165 } }, // among the coffins of the Crypt Yards
  { kind: 'BRUTE', at: { x: 8, z: -186 } }, // on the last stretch, guarding the altar
];

// ── The altar's seal ──────────────────────────────────────────────────────

/** Gemstones you must carry before the altar lets you in. */
export const GEMS_TO_OPEN_ALTAR = 5;
/** The seal is a wall at the edge of the clearing; this is how thick it is. */
export const ALTAR_SEAL_THICKNESS = 0.6;

/** While the altar is sealed, nothing may cross into its clearing. */
export function blockedBySeal(p: Point, open: boolean): boolean {
  if (open) return false;
  return Math.hypot(p.x - ALTAR.x, p.z - ALTAR.z) < ALTAR_ARENA_RADIUS + ALTAR_SEAL_THICKNESS;
}

// ── Where you can walk ────────────────────────────────────────────────────

/** Distance from a point to the closest point of the way's centre line. */
export function distanceToPath(p: Point): number {
  let best = Infinity;
  for (let i = 0; i + 1 < PATH.length; i++) {
    const a = PATH[i];
    const b = PATH[i + 1];
    if (a === undefined || b === undefined) continue;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz;
    const t =
      len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t)));
  }
  return best;
}

/** Inside the fenced ring, or on the way north. */
export function isWalkable(p: Point): boolean {
  if (Math.hypot(p.x - RING_CENTER.x, p.z - RING_CENTER.z) <= RING_RADIUS) return true;
  // The ring is fenced: leave it only through the north gate.
  if (p.z > NORTH_GATE.z + 2) return false;
  return distanceToPath(p) <= PATH_HALF_WIDTH;
}

// ── Solid things (filled in by the renderer as it places props) ────────────

export interface Collider {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

const _colliders: Collider[] = [];
const CELL = 8;
const _grid = new Map<string, Collider[]>();

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Register something solid (a tomb, a tree, a statue). */
export function addCollider(x: number, z: number, r: number): void {
  const c: Collider = { x, z, r };
  _colliders.push(c);
  const cx0 = Math.floor((x - r) / CELL);
  const cx1 = Math.floor((x + r) / CELL);
  const cz0 = Math.floor((z - r) / CELL);
  const cz1 = Math.floor((z + r) / CELL);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const k = cellKey(cx, cz);
      const list = _grid.get(k);
      if (list === undefined) _grid.set(k, [c]);
      else list.push(c);
    }
  }
}

/** Colliders near a point (same and neighbouring grid cells). */
export function collidersNear(p: Point): readonly Collider[] {
  const out: Collider[] = [];
  const cx = Math.floor(p.x / CELL);
  const cz = Math.floor(p.z / CELL);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const list = _grid.get(cellKey(cx + dx, cz + dz));
      if (list !== undefined) out.push(...list);
    }
  }
  return out;
}

/** For tests: forget every registered collider. */
export function clearColliders(): void {
  _colliders.length = 0;
  _grid.clear();
}
