/**
 * src/render/warden.ts
 * The thing beneath the altar, and the one who watches you on the way there.
 *
 *  - The Watcher (the gravekeeper) stands by the broken chapel as you approach,
 *    lantern in hand, watching you. Come close and he is simply gone.
 *  - The boss is a giant stalker. It climbs out of the earth behind the altar,
 *    then is wherever the state says — circling you when you look away,
 *    lunging when you blink. At dawn it burns away into embers.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { BOSS_RISE_MS, bossPosition } from '../game/bossFight';
import { CHAPEL } from './graveyardLayout';
import { cloneModel } from './models';

const BOSS_SCALE = 2.6; // the stalker is ~2.4 m: this one stands over six
const BURIED_DEPTH = 7;
const EMBER_COUNT = 520;
const EMBER_LIFE_S = 5;
const WATCHER_POS = new THREE.Vector3(CHAPEL.x - 6, 0, CHAPEL.z + 7);
const WATCHER_VANISH_DISTANCE = 10;

interface Boss {
  root: THREE.Group;
  body: THREE.Object3D | null;
  glow: THREE.PointLight;
}

interface Embers {
  points: THREE.Points;
  positions: Float32Array;
  velocities: Float32Array;
  material: THREE.PointsMaterial;
  startedAt: number; // seconds (scene time); -1 = not burning
}

let _boss: Boss | null = null;
let _embers: Embers | null = null;
let _watcher: THREE.Object3D | null = null;
let _watcherGone = false;
/** Where it last stood — the embers burst from here. */
const _lastPos = new THREE.Vector3();

export function initWarden(scene: THREE.Scene): void {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  // Created now (dark) so the light count never changes mid-game.
  const glow = new THREE.PointLight(0xff2a1a, 0, 14, 2);
  scene.add(glow);
  _boss = { root, body: null, glow };
  _embers = buildEmbers(scene);
}

/** Called when models arrive: the stalker becomes the boss, the gravekeeper the Watcher. */
export function onWardenModelLoaded(): void {
  if (_boss === null) return;
  const parent = _boss.root.parent;
  if (_watcher === null && parent !== null) {
    const w = cloneModel('warden');
    if (w !== null) {
      w.position.copy(WATCHER_POS);
      parent.add(w);
      _watcher = w;
    }
  }
}

export function onBossModelLoaded(): void {
  if (_boss === null || _boss.body !== null) return;
  const body = cloneModel('stalker');
  if (body === null) return;
  body.scale.multiplyScalar(BOSS_SCALE);
  _boss.root.add(body);
  _boss.body = body;
}

export function updateWarden(state: GameState, t: number, delta: number): void {
  if (_boss === null) return;
  const now = Date.now();
  updateWatcher(state);
  updateEmbers(state, t, delta);

  const active =
    state.phase === 'BOSS' || (state.phase === 'DEFEAT' && state.defeatCause === 'BOSS');
  _boss.root.visible = active && _boss.body !== null;
  if (!_boss.root.visible) {
    _boss.glow.intensity = 0;
    return;
  }

  const pos = bossPosition(state);
  let y = 0;
  if (state.bossTimerStart !== null && now < state.bossTimerStart) {
    // Clawing its way up out of the earth
    const p = THREE.MathUtils.clamp(1 - (state.bossTimerStart - now) / BOSS_RISE_MS, 0, 1);
    y = -BURIED_DEPTH * (1 - p ** 1.8) + Math.sin(p * 50) * 0.05 * (1 - p);
  }
  _boss.root.position.set(pos.x, y, pos.z);
  _boss.root.lookAt(state.player.x, y, state.player.z);
  _lastPos.set(pos.x, 0, pos.z);

  // It swells as it lunges, and breathes heavily the rest of the time.
  const lunge = Math.max(0, 1 - (now - state.bossSurgeAt) / 450);
  const breath = Math.max(0, Math.sin(t * 1.4)) ** 6 * 0.04;
  _boss.root.scale.setScalar(1 + breath + lunge * 0.12);

  // A red glow bleeds from it; brighter the closer it gets
  _boss.glow.position.set(pos.x, y + 5, pos.z);
  _boss.glow.intensity = 6 + Math.max(0, 1 - state.bossDistance / 12) * 14 + lunge * 20;
}

export function disposeWarden(): void {
  _boss = null;
  _embers = null;
  _watcher = null;
}

// ── The Watcher ───────────────────────────────────────────────────────────

function updateWatcher(state: GameState): void {
  if (_watcher === null) return;
  if (state.phase !== 'PLAY') {
    _watcher.visible = false;
    if (state.phase === 'TITLE' || state.phase === 'CALIBRATION') _watcherGone = false;
    return;
  }
  const d = Math.hypot(state.player.x - WATCHER_POS.x, state.player.z - WATCHER_POS.z);
  if (d < WATCHER_VANISH_DISTANCE) _watcherGone = true; // come close and he is gone
  _watcher.visible = !_watcherGone;
  if (_watcher.visible) _watcher.lookAt(state.player.x, 0, state.player.z);
}

// ── Dawn: it burns away ───────────────────────────────────────────────────

function buildEmbers(scene: THREE.Scene): Embers {
  const positions = new Float32Array(EMBER_COUNT * 3);
  const velocities = new Float32Array(EMBER_COUNT * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: new THREE.Color(0xffa040).multiplyScalar(3), // HDR — blooms
    map: softDot(),
    size: 0.12,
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
    // Ignite: scatter embers through its body, flung up and out
    for (let i = 0; i < EMBER_COUNT; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.6;
      e.positions[i * 3] = _lastPos.x + Math.cos(a) * r;
      e.positions[i * 3 + 1] = Math.random() * 6;
      e.positions[i * 3 + 2] = _lastPos.z + Math.sin(a) * r;
      e.velocities[i * 3] = Math.cos(a) * (0.4 + Math.random() * 1.2);
      e.velocities[i * 3 + 1] = 0.8 + Math.random() * 2;
      e.velocities[i * 3 + 2] = Math.sin(a) * (0.4 + Math.random() * 1.2);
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
  for (let i = 0; i < EMBER_COUNT * 3; i++) {
    e.positions[i] = (e.positions[i] ?? 0) + (e.velocities[i] ?? 0) * delta;
  }
  const attr = e.points.geometry.attributes['position'];
  if (attr !== undefined) attr.needsUpdate = true;
}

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
