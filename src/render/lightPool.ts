/**
 * src/render/lightPool.ts
 * Dozens of lamps, candles, wisps and altar fires — but only POOL_SIZE real
 * PointLights. Each light in three.js costs every lit surface, and changing the
 * number of lights recompiles every shader, so the pool size is fixed: the
 * pool's lights hop to the sources nearest the player.
 */

import * as THREE from 'three';

export type LightKind = 'lamp' | 'candle' | 'heartbeat' | 'wisp' | 'hellfire';

export interface LightSource {
  x: number;
  y: number;
  z: number;
  readonly color: number;
  readonly intensity: number;
  readonly distance: number;
  readonly kind: LightKind;
  /** Per-source phase so lamps don't flicker in unison. */
  readonly phase: number;
}

const POOL_SIZE = 6; // + lantern + boss glow = 8 point lights in total
const REASSIGN_EVERY_S = 0.3;

const _sources: LightSource[] = [];
const _pool: THREE.PointLight[] = [];
const _assigned: (LightSource | null)[] = [];
let _sinceAssign = Infinity;

export function initLightPool(scene: THREE.Scene): void {
  for (let i = 0; i < POOL_SIZE; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 10, 2);
    scene.add(light);
    _pool.push(light);
    _assigned.push(null);
  }
}

/** Register a light in the world. Returns it so moving sources (wisps) can be updated. */
export function addLightSource(src: Omit<LightSource, 'phase'>): LightSource {
  const s: LightSource = { ...src, phase: Math.random() * 100 };
  _sources.push(s);
  _sinceAssign = Infinity;
  return s;
}

export function updateLightPool(px: number, pz: number, t: number, dt: number): void {
  _sinceAssign += dt;
  if (_sinceAssign >= REASSIGN_EVERY_S) {
    _sinceAssign = 0;
    // Nearest sources win the real lights.
    const nearest = [..._sources]
      .sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz))
      .slice(0, POOL_SIZE);
    for (let i = 0; i < POOL_SIZE; i++) _assigned[i] = nearest[i] ?? null;
  }
  for (let i = 0; i < POOL_SIZE; i++) {
    const light = _pool[i];
    if (light === undefined) continue;
    const s = _assigned[i];
    if (s === null || s === undefined) {
      light.intensity = 0;
      continue;
    }
    light.position.set(s.x, s.y, s.z);
    light.color.setHex(s.color);
    light.distance = s.distance;
    light.intensity = s.intensity * animate(s, t);
  }
}

/** How each kind of flame or glow breathes. */
function animate(s: LightSource, t: number): number {
  const p = s.phase;
  switch (s.kind) {
    case 'lamp': {
      const dip = Math.sin(t * 0.7 + p) > 0.93 ? 0.25 : 1; // occasional near-blackout
      return dip * (0.85 + Math.sin(t * 9 + p) * 0.08 + Math.sin(t * 23 + p) * 0.05);
    }
    case 'candle':
      return 0.8 + Math.sin(t * 11 + p) * 0.12 + Math.sin(t * 27 + p) * 0.08;
    case 'heartbeat': {
      const beat =
        Math.max(0, Math.sin(t * 5.2)) ** 6 + Math.max(0, Math.sin(t * 5.2 - 0.9)) ** 8 * 0.6;
      return 0.6 + beat;
    }
    case 'wisp':
      return 0.7 + Math.sin(t * 6 + p) * 0.3;
    case 'hellfire':
      return 0.75 + Math.sin(t * 3.1 + p) * 0.15 + Math.sin(t * 13 + p) * 0.1;
  }
}
