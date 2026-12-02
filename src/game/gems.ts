/**
 * src/game/gems.ts
 * Gemstones — pure data and functions, no Three.js.
 *
 * Only the five guardians carry a gemstone, one each, each a different stone.
 * Lay a guardian to rest and its gemstone lies where it fell; walk over it to
 * take it. Carry all five and the altar's seal lets you in. Everything else
 * you lay to rest leaves nothing behind.
 */

import type { CreatureKind, Point } from './world';

export interface LooseGem {
  readonly id: string;
  readonly kind: CreatureKind;
  readonly x: number;
  readonly z: number;
  readonly droppedAt: number;
}

/** Walk this close to a gem and you take it. */
export const GEM_PICKUP_RADIUS = 1.6;

/** The guardians, in the order you meet them on the way north. */
export const GEM_BEARERS: readonly CreatureKind[] = ['SHADE', 'MOURNER', 'HOWLER', 'POCONG', 'BRUTE'];

/**
 * The glow of each guardian's gemstone (CSS hex) — the HUD's gem slots use it.
 * Taken from the gem models' own textures (see src/render/gemVisuals.ts).
 */
export const GEM_COLORS: Readonly<Partial<Record<CreatureKind, string>>> = {
  SHADE: '#4f9fd6', // deep-blue crystal
  MOURNER: '#a9d6f5', // frost-pale crystal
  HOWLER: '#5fdc8c', // green-glowing crystal
  POCONG: '#e8e6f2', // bone-white crystal
  BRUTE: '#e0234e', // the fiery crystal
};

/** Does this kind leave a gem behind? Only the guardians do. */
export function dropsGem(kind: CreatureKind): boolean {
  return GEM_BEARERS.includes(kind);
}

let _nextGemId = 0;

export function makeGem(kind: CreatureKind, at: Point, now: number): LooseGem {
  _nextGemId += 1;
  return { id: `gem_${_nextGemId}`, kind, x: at.x, z: at.z, droppedAt: now };
}

/** Split loose gems into those you are standing on (taken) and those still lying there. */
export function pickUpGems(
  loose: readonly LooseGem[],
  at: Point,
): { taken: LooseGem[]; left: LooseGem[] } {
  const taken: LooseGem[] = [];
  const left: LooseGem[] = [];
  for (const g of loose) {
    (Math.hypot(g.x - at.x, g.z - at.z) <= GEM_PICKUP_RADIUS ? taken : left).push(g);
  }
  return { taken, left };
}
