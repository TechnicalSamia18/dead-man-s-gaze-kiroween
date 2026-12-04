/**
 * src/render/altarTrap.ts
 * The altar's clearing, sealed twice.
 *
 *  - The seal: until you carry enough gemstones, a wall of dull red light rings
 *    the clearing, and its gate stands shut. When you have them, the light
 *    bleeds away and the gate's doors are gone.
 *  - The trap: when the altar takes you, a ring of tall black grave slabs
 *    grinds up out of the earth around it, one after another like teeth.
 *    They stay up for the fight and sink back when a new night begins.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { isAltarOpen } from '../game/stateMachine';
import { TRAP_MS } from '../game/bossFight';
import { ALTAR, ALTAR_ARENA_RADIUS } from '../game/world';
import { cloneModel, cloneProp, hasModel } from './models';

const COUNT = 16;
const SLAB = 'Mogila_tipB'; // a tall, narrow headstone from the darkest kit
const SLAB_SCALE = 0.85; // ≈ 3 m tall
const BURIED = -3.6;

const SEAL_HEIGHT = 4.5;
const SEAL_COLOR = 0x9b1020;
const SEAL_OPACITY = 0.2;
/** When the seal breaks, its light bleeds away over this long. */
const SEAL_FADE_MS = 2600;
/** How strongly the wall shows again once it has shut you in (1 = as when sealed). */
const TRAPPED_SEAL = 0.7;
/** The gate stands in the seal, facing the way you come (south, +Z). */
const GATE_DOORS = 'Gate_low_2';

interface Slab {
  readonly obj: THREE.Object3D;
  /** 0–1: when in the trap sequence this one starts to rise. */
  readonly delay: number;
}

let _scene: THREE.Scene | null = null;
const _slabs: Slab[] = [];
let _seal: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial> | null = null;
let _gateDoors: THREE.Object3D | null = null;
let _gateBuilt = false;

export function initAltarTrap(scene: THREE.Scene): void {
  _scene = scene;
  // The wall of light: an open cylinder, seen from both sides, glowing in the fog.
  _seal = new THREE.Mesh(
    new THREE.CylinderGeometry(ALTAR_ARENA_RADIUS, ALTAR_ARENA_RADIUS, SEAL_HEIGHT, 72, 1, true),
    new THREE.MeshBasicMaterial({
      color: SEAL_COLOR,
      transparent: true,
      opacity: SEAL_OPACITY,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  _seal.position.set(ALTAR.x, SEAL_HEIGHT / 2, ALTAR.z);
  scene.add(_seal);
}

function buildSlabs(scene: THREE.Scene): void {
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

/** The gate in the seal, on the side the way comes in from. */
function buildGate(scene: THREE.Scene): void {
  _gateBuilt = true;
  const gate = cloneModel('entrance');
  if (gate === null) return;
  gate.position.set(ALTAR.x, 0, ALTAR.z + ALTAR_ARENA_RADIUS);
  scene.add(gate);
  _gateDoors = gate.getObjectByName(GATE_DOORS) ?? null;
}

export function updateAltarTrap(state: GameState, t: number): void {
  if (_scene !== null && _slabs.length === 0 && hasModel('darkest')) buildSlabs(_scene);
  if (_scene !== null && !_gateBuilt && hasModel('entrance')) buildGate(_scene);
  updateSeal(state, t);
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

/** The wall of light breathes while it holds; once the gems are yours it bleeds away. */
function updateSeal(state: GameState, t: number): void {
  if (_seal === null) return;
  const inside = state.phase === 'TRAPPED' || state.phase === 'BOSS' || state.phase === 'WIN';
  let strength = 1;
  if (state.phase === 'TRAPPED' || state.phase === 'BOSS') {
    // Shut in: the wall of light rises again around you, fainter, until dawn.
    strength = TRAPPED_SEAL * Math.min(1, (Date.now() - state.trappedAt) / 1200);
  } else if (inside) strength = 0;
  else if (isAltarOpen(state)) {
    const since = state.altarOpenedAt > 0 ? Date.now() - state.altarOpenedAt : SEAL_FADE_MS;
    strength = Math.max(0, 1 - since / SEAL_FADE_MS);
  }
  _seal.visible = strength > 0.01;
  _seal.material.opacity =
    SEAL_OPACITY * strength * (0.75 + Math.sin(t * 1.7) * 0.15 + Math.sin(t * 9.3) * 0.08);
  if (_gateDoors !== null) _gateDoors.visible = !isAltarOpen(state) || inside;
}

function easeOut(k: number): number {
  return 1 - (1 - k) ** 3;
}
