/**
 * src/render/gemVisuals.ts
 * The gemstones the guardians leave behind. Each guardian has its own crystal
 * model (stuff/new/gemstones): it rises out of the spot where the guardian
 * fell and hangs there, turning slowly, until you walk over it.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import type { CreatureKind } from '../game/world';
import { cloneModel, hasModel } from './models';
import type { GemKey } from './models';

/** Which crystal each guardian leaves. */
export const GEM_MODEL: Readonly<Partial<Record<CreatureKind, GemKey>>> = {
  SHADE: 'gemBlue',
  MOURNER: 'gemFrost',
  HOWLER: 'gemGreen',
  POCONG: 'gemBone',
  BRUTE: 'gemFire',
};

const HOVER_Y = 0.85;
const BOB = 0.05;
const SPIN = 0.9; // rad/s
/** A gem that has just fallen rises out of the ground over this long. */
const RISE_MS = 900;

interface Shared {
  scene: THREE.Scene;
  gems: Map<string, THREE.Object3D>;
}

let _s: Shared | null = null;

export function initGemVisuals(scene: THREE.Scene): void {
  _s = { scene, gems: new Map() };
}

export function updateGemVisuals(state: GameState, t: number): void {
  if (_s === null) return;
  const s = _s;
  const now = Date.now();
  const live = new Set<string>();

  for (const gem of state.looseGems) {
    const key = GEM_MODEL[gem.kind];
    if (key === undefined) continue;
    live.add(gem.id);
    let obj = s.gems.get(gem.id);
    if (obj === undefined) {
      if (!hasModel(key)) continue; // still loading: it appears a moment later
      const clone = cloneModel(key);
      if (clone === null) continue;
      obj = clone;
      s.scene.add(obj);
      s.gems.set(gem.id, obj);
    }
    const rise = Math.min(1, (now - gem.droppedAt) / RISE_MS);
    const phase = gem.droppedAt * 0.001;
    obj.position.set(gem.x, HOVER_Y * easeOut(rise) + Math.sin(t * 1.8 + phase) * BOB, gem.z);
    obj.rotation.y = t * SPIN + phase;
  }

  for (const [id, obj] of s.gems) {
    if (!live.has(id)) {
      s.scene.remove(obj);
      s.gems.delete(id);
    }
  }
}

export function disposeGemVisuals(): void {
  if (_s === null) return;
  for (const obj of _s.gems.values()) _s.scene.remove(obj);
  _s = null;
}

function easeOut(k: number): number {
  return 1 - (1 - k) ** 3;
}
