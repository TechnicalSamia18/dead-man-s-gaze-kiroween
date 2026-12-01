/**
 * src/render/intro.ts
 * The opening: you stand outside the graveyard's main gate in the fog. When the
 * vigil begins, the gate creaks open, you walk through to the heart of the
 * graveyard, and it slams shut behind you.
 *
 * The gate model's two iron leaves are a single mesh, so at load time it is cut
 * down the middle and each half is hung on its own hinge.
 */

import * as THREE from 'three';
import { cloneModel } from './models';
import { playGateCreak, playGateSlam } from '../audio/sfx';

export type IntroStage = 'WAITING' | 'OPENING' | 'WALKING' | 'SLAMMING' | 'DONE';

export const GATE_Z = 24.6; // on the fence ring, due south of the player's post
const START_Z = 32; // where you stand outside the gate
const EYE_HEIGHT = 1.7;
const OPEN_ANGLE = 1.75; // ≈ 100°, swung inward
const OPEN_S = 3.4;
const WALK_S = 7;
const SLAM_S = 0.35;
const SETTLE_S = 1.2;

interface Leaf {
  readonly pivot: THREE.Group;
  /** +1 for the left leaf, −1 for the right: both swing inward (−Z). */
  readonly sign: number;
}

let _stage: IntroStage = 'WAITING';
let _stageAt = 0;
let _leaves: Leaf[] = [];

export function introStage(): IntroStage {
  return _stage;
}

export function isIntroDone(): boolean {
  return _stage === 'DONE';
}

/** Begin the vigil — the gate starts to open. */
export function startIntro(): void {
  if (_stage !== 'WAITING') return;
  setStage('OPENING');
  playGateCreak(OPEN_S);
}

/** Skip straight to gameplay (dev shortcuts, or a player who's seen it). */
export function skipIntro(): void {
  if (import.meta.env.DEV) console.info('[intro] skipped');
  _stage = 'DONE';
  for (const l of _leaves) l.pivot.rotation.y = 0;
}

/** Build the main gate once the entrance model has loaded. */
export function buildMainGate(scene: THREE.Scene): void {
  const gate = cloneModel('entrance');
  if (gate === null) return;
  gate.position.set(0, 0, GATE_Z);
  // Model front (sign, lamps) faces +Z — out toward the road you arrive on.
  scene.add(gate);
  gate.updateMatrixWorld(true);

  const doors = gate.getObjectByName('Gate_low_2');
  let mesh: THREE.Mesh | null = null;
  doors?.traverse((c) => {
    if (mesh === null && (c as THREE.Mesh).isMesh) mesh = c as THREE.Mesh;
  });
  if (mesh === null) return;
  _leaves = splitIntoLeaves(scene, mesh);
}

/**
 * Drives the camera while the intro runs. Returns false once gameplay has the
 * camera (the scene then follows head yaw as normal).
 */
export function updateIntro(camera: THREE.PerspectiveCamera, t: number): boolean {
  if (_stage === 'DONE') return false;
  const now = performance.now() / 1000;
  const s = now - _stageAt;

  let z = START_Z;
  let open = 0;
  switch (_stage) {
    case 'WAITING':
      break;
    case 'OPENING': {
      // Jerky, reluctant swing — it sticks, then gives
      const p = Math.min(1, s / OPEN_S);
      open = easeInOut(p) - Math.sin(p * Math.PI * 5) * 0.03 * (1 - p);
      z = START_Z - p * 0.6;
      if (p >= 1) setStage('WALKING');
      break;
    }
    case 'WALKING': {
      const p = Math.min(1, s / WALK_S);
      open = 1;
      z = START_Z - 0.6 - (START_Z - 0.6) * easeInOut(p);
      if (p >= 1) {
        setStage('SLAMMING');
        playGateSlam();
      }
      break;
    }
    case 'SLAMMING': {
      z = 0;
      const p = Math.min(1, s / SLAM_S);
      open = 1 - p * p; // accelerating shut
      if (s >= SLAM_S + SETTLE_S) {
        open = 0;
        _stage = 'DONE';
      }
      break;
    }
  }

  for (const leaf of _leaves) leaf.pivot.rotation.y = leaf.sign * OPEN_ANGLE * Math.max(0, open);

  // Breathing while you wait; footsteps while you walk; a flinch at the slam.
  const walking = _stage === 'WALKING';
  const bob = walking ? Math.abs(Math.sin(t * 4.2)) * 0.05 : Math.sin(t * 1.1) * 0.012;
  const flinch = _stage === 'SLAMMING' && s < 0.5 ? Math.sin(s * 60) * 0.02 * (1 - s / 0.5) : 0;
  camera.position.set(flinch, EYE_HEIGHT + bob, z);
  camera.rotation.y = THREE.MathUtils.lerp(camera.rotation.y, 0, 0.1);
  camera.rotation.x = walking ? Math.sin(t * 2.1) * 0.008 : 0;
  return true;
}

// ── Internals ──────────────────────────────────────────────────────────────

function setStage(stage: IntroStage): void {
  _stage = stage;
  _stageAt = performance.now() / 1000;
  if (import.meta.env.DEV) console.info(`[intro] ${stage} @ ${_stageAt.toFixed(2)}s`);
}

function easeInOut(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
}

/**
 * Cut the double-gate mesh into left/right halves by triangle centroid and hang
 * each half from a pivot at its outer hinge. Done once at load.
 */
function splitIntoLeaves(scene: THREE.Scene, mesh: THREE.Mesh): Leaf[] {
  const geo = mesh.geometry;
  const pos = geo.attributes['position'];
  if (pos === undefined) return [];
  const index = geo.index ? Array.from(geo.index.array) : [...Array(pos.count).keys()];

  const world = mesh.matrixWorld;
  const box = new THREE.Box3().setFromObject(mesh);
  const midX = (box.min.x + box.max.x) / 2;
  const hingeZ = (box.min.z + box.max.z) / 2;

  const left: number[] = [];
  const right: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i + 2 < index.length; i += 3) {
    const i0 = index[i] ?? 0;
    const i1 = index[i + 1] ?? 0;
    const i2 = index[i + 2] ?? 0;
    a.fromBufferAttribute(pos, i0).applyMatrix4(world);
    b.fromBufferAttribute(pos, i1).applyMatrix4(world);
    c.fromBufferAttribute(pos, i2).applyMatrix4(world);
    ((a.x + b.x + c.x) / 3 < midX ? left : right).push(i0, i1, i2);
  }

  const leaves: Leaf[] = [];
  for (const [tris, hingeX, sign] of [
    [left, box.min.x, 1],
    [right, box.max.x, -1],
  ] as const) {
    if (tris.length === 0) continue;
    const half = geo.clone();
    half.setIndex(tris);
    const pivot = new THREE.Group();
    pivot.position.set(hingeX, 0, hingeZ);
    scene.add(pivot);
    pivot.updateMatrixWorld(true);
    const leaf = new THREE.Mesh(half, mesh.material);
    leaf.castShadow = true;
    // Same world placement as the original, expressed relative to the hinge
    leaf.applyMatrix4(new THREE.Matrix4().copy(pivot.matrixWorld).invert().multiply(world));
    pivot.add(leaf);
    leaves.push({ pivot, sign });
  }
  mesh.visible = false;
  return leaves;
}
