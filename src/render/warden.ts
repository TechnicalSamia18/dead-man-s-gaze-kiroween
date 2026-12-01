/**
 * src/render/warden.ts
 * The Warden of the Hollow — only present during the BOSS staring contest.
 * He stands wherever the player looks, creeping in as the timer runs down,
 * and surges to arm's length after the first blink.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { BOSS_STARE_DURATION_MS } from '../config/constants';
import { cloneModel } from './models';

const START_DISTANCE = 5.5;
const END_DISTANCE = 3.8;
const SURGE_DISTANCE = 1.7;
const EYE_HEIGHT_MODEL = 2.18;
const EYE_HEIGHT_FALLBACK = 2.3;

interface Warden {
  root: THREE.Group;
  body: THREE.Object3D;
  usingModel: boolean;
  eyes: THREE.Mesh[];
  eyeMat: THREE.MeshStandardMaterial;
}

let _w: Warden | null = null;
/** Before the boss, the Warden stands by the altar, watching. Gone when he comes for you. */
let _watcher: THREE.Object3D | null = null;
const WATCHER_POS = new THREE.Vector3(5.2, 0, -27);

export function initWarden(scene: THREE.Scene): void {
  const root = new THREE.Group();
  root.visible = false;

  const body = buildFallback();
  root.add(body);

  // Milky, unblinking eyes.
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xe8f0ff,
    emissive: new THREE.Color(0xe8f0ff),
    emissiveIntensity: 3,
    fog: false,
  });
  const eyeGeo = new THREE.SphereGeometry(0.06, 10, 10);
  const eyes = [new THREE.Mesh(eyeGeo, eyeMat), new THREE.Mesh(eyeGeo, eyeMat)];
  root.add(...eyes);

  scene.add(root);
  _w = { root, body, usingModel: false, eyes, eyeMat };
  placeEyes(_w);
}

/** Called by the scene when the gravekeeper model finishes loading. */
export function onWardenModelLoaded(): void {
  if (_w === null || _w.usingModel) return;
  const model = cloneModel('warden');
  if (model === null) return;
  _w.root.remove(_w.body);
  _w.body = model;
  _w.root.add(model);
  _w.usingModel = true;
  placeEyes(_w);

  const watcher = cloneModel('warden');
  const parent = _w.root.parent;
  if (watcher !== null && parent !== null) {
    watcher.position.copy(WATCHER_POS);
    watcher.lookAt(0, 0, 0);
    parent.add(watcher);
    _watcher = watcher;
  }
}

export function updateWarden(state: GameState, t: number): void {
  if (_w === null) return;
  const active = state.phase === 'BOSS';
  _w.root.visible = active;
  if (_watcher !== null) _watcher.visible = state.phase === 'PLAY' || state.phase === 'DEFEAT';
  if (!active) return;

  const progress = 1 - state.bossTimerRemaining / BOSS_STARE_DURATION_MS;
  const distance =
    state.bossBlinkCount > 0
      ? SURGE_DISTANCE
      : START_DISTANCE + (END_DISTANCE - START_DISTANCE) * progress;

  // He is always where you look.
  _w.root.position.set(Math.sin(state.headYaw) * distance, 0, -Math.cos(state.headYaw) * distance);
  _w.root.lookAt(0, 0, 0);

  // Illusion of lunging: a slight swell, then not.
  const lunge = Math.max(0, Math.sin(t * 1.7)) ** 8 * 0.06;
  _w.root.scale.setScalar(1 + lunge);

  _w.eyeMat.emissiveIntensity = 3 + progress * 3 + state.bossBlinkCount * 2;
}

export function disposeWarden(): void {
  _w = null;
}

function placeEyes(w: Warden): void {
  const y = w.usingModel ? EYE_HEIGHT_MODEL : EYE_HEIGHT_FALLBACK;
  const [l, r] = w.eyes;
  l?.position.set(-0.1, y, 0.24);
  r?.position.set(0.1, y, 0.24);
}

function buildFallback(): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ color: 0x08080c, roughness: 1 });
  const g = new THREE.Group();
  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.0, 9), mat);
  robe.position.y = 1.0;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), mat);
  head.position.y = 2.3;
  g.add(robe, head);
  return g;
}
