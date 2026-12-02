/**
 * src/render/altarTrap.ts
 * The clearing seals. When the altar takes you, a ring of tall black grave
 * slabs grinds up out of the earth around it, one after another like teeth.
 * They stay up for the fight and sink back when a new night begins.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { TRAP_MS } from '../game/bossFight';
import { ALTAR, ALTAR_ARENA_RADIUS } from '../game/world';
import { cloneProp, hasModel } from './models';

const COUNT = 16;
const SLAB = 'Mogila_tipB'; // a tall, narrow headstone from the darkest kit
const SLAB_SCALE = 0.85; // ≈ 3 m tall
const BURIED = -3.6;

interface Slab {
  readonly obj: THREE.Object3D;
  /** 0–1: when in the trap sequence this one starts to rise. */
  readonly delay: number;
}

let _scene: THREE.Scene | null = null;
const _slabs: Slab[] = [];

export function initAltarTrap(scene: THREE.Scene): void {
  _scene = scene;
}

function build(scene: THREE.Scene): void {
  for (let i = 0; i < COUNT; i++) {
    const obj = cloneProp('darkest', SLAB);
    if (obj === null) return;
    const a = (i / COUNT) * Math.PI * 2;
    obj.position.set(
      ALTAR.x + Math.sin(a) * ALTAR_ARENA_RADIUS,
      BURIED,
      ALTAR.z - Math.cos(a) * ALTAR_ARENA_RADIUS,
    );
    obj.lookAt(ALTAR.x, BURIED, ALTAR.z);
    obj.rotation.z = (Math.random() - 0.5) * 0.12; // not quite straight
    obj.scale.setScalar(SLAB_SCALE);
    obj.visible = false;
    scene.add(obj);
    // Rising from the back of the clearing round to the way you came in.
    const fromBack = Math.abs(((a + Math.PI) % (Math.PI * 2)) - Math.PI) / Math.PI;
    _slabs.push({ obj, delay: (1 - fromBack) * 0.55 + Math.random() * 0.08 });
  }
}

export function updateAltarTrap(state: GameState, t: number): void {
  if (_scene !== null && _slabs.length === 0 && hasModel('darkest')) build(_scene);
  if (_slabs.length === 0) return;

  const sealed =
    state.phase === 'TRAPPED' ||
    state.phase === 'BOSS' ||
    state.phase === 'WIN' ||
    state.phase === 'DEFEAT';
  const progress =
    state.phase === 'TRAPPED'
      ? Math.min(1, (Date.now() - state.trappedAt) / TRAP_MS)
      : sealed
        ? 1
        : 0;

  for (const s of _slabs) {
    const k = THREE.MathUtils.clamp((progress - s.delay) / 0.35, 0, 1);
    s.obj.visible = k > 0;
    // Grinding up: eased, with a shudder while it moves
    const shudder = k > 0 && k < 1 ? Math.sin(t * 60 + s.delay * 40) * 0.03 : 0;
    s.obj.position.y = BURIED * (1 - easeOut(k)) + shudder;
  }
}

function easeOut(k: number): number {
  return 1 - (1 - k) ** 3;
}
