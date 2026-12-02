/**
 * src/render/wailVisuals.ts
 * The Mourner's wail in flight: a pale knot of light with a cold halo, racing
 * at you at head height. It pierces the fog so you can see it coming — and
 * step aside. One mesh pair per wail; geometry and materials are shared.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';

const WAIL_COLOR = 0xc7d2fe;
const HEIGHT = 1.5;

interface Shared {
  scene: THREE.Scene;
  coreGeo: THREE.SphereGeometry;
  haloGeo: THREE.SphereGeometry;
  coreMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  wails: Map<string, THREE.Group>;
}

let _s: Shared | null = null;

export function initWailVisuals(scene: THREE.Scene): void {
  _s = {
    scene,
    coreGeo: new THREE.SphereGeometry(0.16, 10, 10),
    haloGeo: new THREE.SphereGeometry(0.45, 12, 12),
    coreMat: new THREE.MeshStandardMaterial({
      color: WAIL_COLOR,
      emissive: new THREE.Color(WAIL_COLOR),
      emissiveIntensity: 5,
      fog: false,
    }),
    haloMat: new THREE.MeshBasicMaterial({
      color: WAIL_COLOR,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
    wails: new Map(),
  };
}

export function updateWailVisuals(state: GameState, t: number): void {
  if (_s === null) return;
  const s = _s;
  const live = new Set<string>();
  for (const w of state.wails) {
    live.add(w.id);
    let g = s.wails.get(w.id);
    if (g === undefined) {
      g = new THREE.Group();
      g.add(new THREE.Mesh(s.coreGeo, s.coreMat), new THREE.Mesh(s.haloGeo, s.haloMat));
      s.scene.add(g);
      s.wails.set(w.id, g);
    }
    // A wavering flight, as if it were screaming
    g.position.set(w.x, HEIGHT + Math.sin(t * 17 + w.travelled) * 0.06, w.z);
    g.scale.setScalar(1 + Math.sin(t * 23 + w.travelled * 2) * 0.12);
  }
  for (const [id, g] of s.wails) {
    if (!live.has(id)) {
      s.scene.remove(g);
      s.wails.delete(id);
    }
  }
}

export function disposeWailVisuals(): void {
  if (_s === null) return;
  for (const g of _s.wails.values()) _s.scene.remove(g);
  _s.coreGeo.dispose();
  _s.haloGeo.dispose();
  _s.coreMat.dispose();
  _s.haloMat.dispose();
  _s = null;
}
