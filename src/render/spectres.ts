/**
 * src/render/spectres.ts
 * Ambient ghosts (the blood-stained spirit) drifting through the fog between
 * the graves. They are atmosphere, not threats: they never touch game state.
 * Each one fades in, drifts, fades out, and reappears somewhere else.
 * They burn brighter in Grave Sight. They are not there when you arrive in the
 * Old Rows, and they vanish when the altar takes you.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { cloneModel } from './models';

const COUNT = 6;
const CYCLE_S = 11; // seconds per fade-in / drift / fade-out cycle
const MIN_RADIUS = 9;
const MAX_RADIUS = 19;

interface Spectre {
  readonly root: THREE.Group;
  readonly materials: THREE.MeshStandardMaterial[];
  angle: number;
  radius: number;
  speed: number;
  phase: number;
  cycle: number;
}

let _scene: THREE.Scene | null = null;
const _spectres: Spectre[] = [];

export function initSpectres(scene: THREE.Scene): void {
  _scene = scene;
}

/** Build the ghosts once the model has loaded. */
export function onGhostModelLoaded(): void {
  if (_scene === null || _spectres.length > 0) return;
  for (let i = 0; i < COUNT; i++) {
    const body = cloneModel('ghost');
    if (body === null) return;
    const materials: THREE.MeshStandardMaterial[] = [];
    // Each ghost gets its own translucent material copies (made once, here).
    body.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      const mat = src.clone();
      mat.transparent = true;
      mat.depthWrite = false;
      mat.emissive = new THREE.Color(0x9fb4c8);
      mat.emissiveIntensity = 0.35;
      mesh.material = mat;
      mesh.castShadow = false;
      materials.push(mat);
    });
    const root = new THREE.Group();
    root.add(body);
    _scene.add(root);
    const s: Spectre = {
      root,
      materials,
      angle: 0,
      radius: 0,
      speed: 0,
      phase: (i / COUNT) * CYCLE_S,
      cycle: -1,
    };
    _spectres.push(s);
  }
}

export function updateSpectres(state: GameState, t: number, delta: number): void {
  // Nothing is in sight when you arrive: they only drift around you once you
  // have left the Old Rows, and never at the altar.
  const hidden = state.phase !== 'PLAY' || state.zone === 'RING';
  for (let i = 0; i < _spectres.length; i++) {
    const s = _spectres[i];
    if (s === undefined) continue;

    const local = t + s.phase;
    const cycle = Math.floor(local / CYCLE_S);
    if (cycle !== s.cycle) {
      s.cycle = cycle;
      respawn(s, cycle * 7.13 + i * 3.7);
    }

    // Drift sideways along the arc, bobbing like something underwater.
    s.angle += s.speed * delta;
    const bob = Math.sin(local * 1.3) * 0.12;
    // Around wherever you are, mostly ahead of where you face.
    const a = s.angle + state.player.heading;
    const px = state.player.x;
    const pz = state.player.z;
    s.root.position.set(px + Math.sin(a) * s.radius, 0.15 + bob, pz - Math.cos(a) * s.radius);
    s.root.lookAt(px, s.root.position.y, pz);

    // Fade envelope across the cycle: in, hold, out, gone.
    const p = (local % CYCLE_S) / CYCLE_S;
    let alpha = p < 0.2 ? p / 0.2 : p < 0.55 ? 1 : p < 0.75 ? 1 - (p - 0.55) / 0.2 : 0;
    alpha *= 0.3 + Math.sin(local * 9.1) * 0.05; // faint shimmer
    if (state.graveSightActive) alpha = Math.min(0.85, alpha * 1.9);

    s.root.visible = !hidden && alpha > 0.01;
    for (const m of s.materials) {
      m.opacity = alpha;
      m.emissiveIntensity = state.graveSightActive ? 1.2 : 0.12;
    }
  }
}

/** Pick a new place in the fog, deterministic per cycle so it feels authored. */
function respawn(s: Spectre, seed: number): void {
  const r1 = fract(Math.sin(seed) * 43758.5453);
  const r2 = fract(Math.sin(seed * 1.7) * 24634.6345);
  s.angle = (r1 - 0.5) * 2.4; // mostly in front of the player (±69°)
  s.radius = MIN_RADIUS + r2 * (MAX_RADIUS - MIN_RADIUS);
  s.speed = (r2 > 0.5 ? 1 : -1) * (0.03 + r1 * 0.03);
}

function fract(x: number): number {
  return x - Math.floor(x);
}
