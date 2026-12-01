/**
 * src/render/warden.ts
 * The Warden of the Hollow.
 *
 *  - Before the boss he stands by the altar, watching you all night.
 *  - RISING: he climbs out of the earth wherever you are looking.
 *  - STARE: he holds your gaze, creeping closer as the timer runs down.
 *    Blink once and he is suddenly at arm's length — no tween, he is just *there*.
 *  - WIN: at dawn he shatters into embers that drift up into the light.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { BOSS_STARE_DURATION_MS } from '../config/constants';
import { BOSS_RISE_MS } from '../game/bossFight';
import { cloneModel } from './models';

const START_DISTANCE = 5.5;
const END_DISTANCE = 3.8;
const SURGE_DISTANCE = 1.7;
const BURIED_DEPTH = 2.9; // how far below ground he starts his rise
const EYE_HEIGHT_MODEL = 2.18;
const EYE_HEIGHT_FALLBACK = 2.3;
const EMBER_COUNT = 420;
const EMBER_LIFE_S = 4.5;

interface Warden {
  root: THREE.Group;
  body: THREE.Object3D;
  usingModel: boolean;
  eyes: THREE.Mesh[];
  eyeMat: THREE.MeshStandardMaterial;
}

interface Embers {
  points: THREE.Points;
  positions: Float32Array;
  velocities: Float32Array;
  material: THREE.PointsMaterial;
  startedAt: number; // seconds (scene time); -1 = not burning
}

let _w: Warden | null = null;
let _embers: Embers | null = null;
/** Before the boss, the Warden stands by the altar, watching. Gone when he comes for you. */
let _watcher: THREE.Object3D | null = null;
const WATCHER_POS = new THREE.Vector3(5.2, 0, -27);
/** Where he last stood — the embers burst from here. */
const _lastPos = new THREE.Vector3();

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
  _embers = buildEmbers(scene);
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

export function updateWarden(state: GameState, t: number, delta: number): void {
  if (_w === null) return;
  const now = Date.now();
  const active = state.phase === 'BOSS';
  _w.root.visible = active;
  if (_watcher !== null) _watcher.visible = state.phase === 'PLAY' || state.phase === 'DEFEAT';

  updateEmbers(state, t, delta);
  if (!active || state.bossTimerStart === null) return;

  const stareStart = state.bossTimerStart;
  const rising = now < stareStart;
  const progress = 1 - state.bossTimerRemaining / BOSS_STARE_DURATION_MS;
  const distance =
    state.bossBlinkCount > 0
      ? SURGE_DISTANCE
      : START_DISTANCE + (END_DISTANCE - START_DISTANCE) * progress;

  // Rising out of the earth: slow, then a final heave
  let y = 0;
  if (rising) {
    const p = THREE.MathUtils.clamp(1 - (stareStart - now) / BOSS_RISE_MS, 0, 1);
    y = -BURIED_DEPTH * (1 - p ** 2.2) + Math.sin(p * 40) * 0.02 * (1 - p);
  }

  // He is always where you look.
  _w.root.position.set(Math.sin(state.headYaw) * distance, y, -Math.cos(state.headYaw) * distance);
  _w.root.lookAt(0, y, 0);
  _lastPos.copy(_w.root.position);

  // Breathing swell — the illusion that he is about to lunge. After the surge it grows.
  const surged = state.bossSurgeAt > 0;
  const swell = Math.max(0, Math.sin(t * (surged ? 3.1 : 1.7))) ** 8 * (surged ? 0.1 : 0.06);
  _w.root.scale.setScalar(1 + swell);

  _w.eyeMat.emissiveIntensity = rising ? 1.5 : 3 + progress * 3 + state.bossBlinkCount * 2;
}

export function disposeWarden(): void {
  _w = null;
  _embers = null;
}

// ── Dawn: the Warden burns away ───────────────────────────────────────────

function buildEmbers(scene: THREE.Scene): Embers {
  const positions = new Float32Array(EMBER_COUNT * 3);
  const velocities = new Float32Array(EMBER_COUNT * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: new THREE.Color(0xffa040).multiplyScalar(3), // HDR — blooms
    map: softDot(),
    size: 0.09,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, material);
  points.visible = false;
  points.frustumCulled = false;
  scene.add(points);
  return { points, positions, velocities, material, startedAt: -1 };
}

function updateEmbers(state: GameState, t: number, delta: number): void {
  const e = _embers;
  if (e === null) return;

  if (state.phase === 'WIN' && e.startedAt < 0) {
    // Ignite: scatter embers through his silhouette, flung up and out
    for (let i = 0; i < EMBER_COUNT; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.45;
      e.positions[i * 3] = _lastPos.x + Math.cos(a) * r;
      e.positions[i * 3 + 1] = Math.random() * 2.6;
      e.positions[i * 3 + 2] = _lastPos.z + Math.sin(a) * r;
      e.velocities[i * 3] = Math.cos(a) * (0.3 + Math.random() * 0.9);
      e.velocities[i * 3 + 1] = 0.6 + Math.random() * 1.6;
      e.velocities[i * 3 + 2] = Math.sin(a) * (0.3 + Math.random() * 0.9);
    }
    e.startedAt = t;
    e.points.visible = true;
  }
  if (state.phase !== 'WIN') {
    e.startedAt = -1;
    e.points.visible = false;
    return;
  }

  const age = t - e.startedAt;
  e.material.opacity = Math.max(0, 1 - age / EMBER_LIFE_S);
  for (let i = 0; i < EMBER_COUNT; i++) {
    e.positions[i * 3] = (e.positions[i * 3] ?? 0) + (e.velocities[i * 3] ?? 0) * delta;
    e.positions[i * 3 + 1] = (e.positions[i * 3 + 1] ?? 0) + (e.velocities[i * 3 + 1] ?? 0) * delta;
    e.positions[i * 3 + 2] = (e.positions[i * 3 + 2] ?? 0) + (e.velocities[i * 3 + 2] ?? 0) * delta;
  }
  const attr = e.points.geometry.attributes['position'];
  if (attr !== undefined) attr.needsUpdate = true;
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** A soft round glow, so embers read as sparks rather than square pixels. */
function softDot(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new THREE.CanvasTexture(canvas);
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
