/**
 * src/render/graveyardScene.ts
 * Renderer, camera, moonlight and lantern. The graveyard itself is assembled by
 * graveyardLayout.ts from the kits; ghouls, spectres and the Warden live in
 * their own modules and are driven from renderFrame().
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GameState } from '../game/stateMachine';
import { BOSS_STARE_DURATION_MS } from '../config/constants';
import { loadAllModels } from './models';
import type { ModelKey } from './models';
import { buildLayoutSections, animateLayout } from './graveyardLayout';
import { initSky, updateSky, MOON_DIR } from './sky';
import { initGhoulVisuals, syncGhoulVisuals, disposeGhoulVisuals } from './ghoulVisuals';
import { initSpectres, updateSpectres, onGhostModelLoaded } from './spectres';
import { initGroundMist, updateGroundMist } from './groundMist';
import { updateIntro, buildMainGate } from './intro';
import { initWarden, updateWarden, onWardenModelLoaded, disposeWarden } from './warden';
import {
  initPostProcessing,
  updatePostProcessing,
  renderComposer,
  resizeComposer,
  disposePostProcessing,
} from './postprocessing';

const FOG_COLOR = 0x05070a;
const GRAVE_SIGHT_COLOR = 0x1e1b4b;
const LANTERN_COLOR = 0xff9d42;
const GRAVE_SIGHT_LANTERN = 0x9d8fff;
const FOG_DENSITY = 0.045;
const IGNITE_FLARE_MS = 3000;
/** How long dawn takes to break (win) or the dark to close in (defeat). */
const ENDING_MS = 6000;
const HEMI_NIGHT = 0x22324d;
const _dawnTint = new THREE.Color(0x4a3e46); // grey-rose first light through the fog
const _dawnSky = new THREE.Color(0xc79a8a);
const _fogTint = new THREE.Color();

interface S {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  timer: THREE.Timer;
  lantern: THREE.PointLight;
  fog: THREE.FogExp2;
  background: THREE.Color;
  ground: THREE.Mesh;
  elapsed: number;
  hemi: THREE.HemisphereLight;
  moon: THREE.DirectionalLight;
}

let _s: S | null = null;

export function initScene(container: HTMLElement): () => void {
  const W = container.clientWidth || window.innerWidth;
  const H = container.clientHeight || window.innerHeight;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const background = new THREE.Color(FOG_COLOR);
  const fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
  scene.background = background;
  scene.fog = fog;

  // A faint environment so marble, iron and wet stone pick up reflections.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.06;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(70, W / H, 0.1, 100);
  camera.position.set(0, 1.7, 0);
  camera.rotation.order = 'YXZ';

  // Cold night sky above, near-black earth below
  const hemi = new THREE.HemisphereLight(HEMI_NIGHT, 0x050608, 0.45);
  scene.add(hemi);

  // Moon — cold key light and the one shadow caster
  // Positioned along the same direction as the painted moon, so shadows agree with it.
  const moon = new THREE.DirectionalLight(0x93b3e6, 1.0);
  moon.position.copy(MOON_DIR).multiplyScalar(40);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 90;
  moon.shadow.camera.left = -32;
  moon.shadow.camera.right = 32;
  moon.shadow.camera.top = 32;
  moon.shadow.camera.bottom = -32;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  scene.add(moon);

  initSky(scene);

  // The player's brass lantern
  const lantern = new THREE.PointLight(LANTERN_COLOR, 6, 12, 2.0);
  lantern.position.set(0, 1.4, 0);
  scene.add(lantern);

  // Blood-red glow from the chapel doorway
  const chapelGlow = new THREE.PointLight(0x5a0505, 8, 14, 2);
  chapelGlow.position.set(0, 1.8, -30);
  scene.add(chapelGlow);

  // Ground — plain until the cemetery kit's grave-earth material arrives
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({ color: 0x0b0d0f, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  initPostProcessing(renderer, scene, camera);
  initGhoulVisuals(scene);
  initSpectres(scene);
  initGroundMist(scene);
  initWarden(scene);

  _s = {
    renderer,
    scene,
    camera,
    timer: new THREE.Timer(),
    lantern,
    fog,
    background,
    ground,
    elapsed: 0,
    hemi,
    moon,
  };

  loadAllModels(onModelLoaded);

  // Dev only: expose the scene for inspection from the browser console.
  if (import.meta.env.DEV) (window as unknown as { __scene?: THREE.Scene }).__scene = scene;

  const onResize = (): void => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
    resizeComposer(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', onResize);

  return () => {
    window.removeEventListener('resize', onResize);
    disposeGhoulVisuals();
    disposeWarden();
    disposePostProcessing();
    renderer.dispose();
    if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    _s = null;
  };
}

export function renderFrame(state: GameState): number {
  if (_s === null) return 0;

  _s.timer.update();
  const delta = Math.min(_s.timer.getDelta(), 0.1);
  _s.elapsed += delta;
  const t = _s.elapsed;
  const now = Date.now();

  // The opening walk through the gate owns the camera until it finishes.
  const inIntro = updateIntro(_s.camera, t);

  // Camera yaw follows the head
  if (!inIntro) {
    _s.camera.rotation.y = THREE.MathUtils.lerp(_s.camera.rotation.y, -state.headYaw, 0.1);
  }

  // IGNITE flare: lantern blazes and the fog is burned back, then both fade.
  const flare = THREE.MathUtils.clamp((state.igniteStunUntil - now) / IGNITE_FLARE_MS, 0, 1);

  // Lantern flicker — never holds steady
  const flicker = 0.82 + Math.sin(t * 7.3) * 0.09 + Math.sin(t * 13.7) * 0.06;
  _s.lantern.intensity = 14 * flicker * (1 + flare * 2.5);
  _s.lantern.distance = 12 + flare * 10;
  // The lantern is in your hand — it travels with you
  _s.lantern.position.set(
    _s.camera.position.x + Math.sin(t * 3.7) * 0.05,
    1.4 + Math.sin(t * 5.9) * 0.03,
    _s.camera.position.z - 0.3 + Math.sin(t * 4.3) * 0.05,
  );

  // How far into the ending we are: dawn breaks on a win, the dark wins on a defeat.
  const ending =
    state.endedAt > 0 ? THREE.MathUtils.clamp((now - state.endedAt) / ENDING_MS, 0, 1) : 0;
  const dawn = state.phase === 'WIN' ? ending : 0;
  const dark = state.phase === 'DEFEAT' ? ending : 0;

  // Lamps gutter, the altar pulses, wisps drift; clouds cross the moon
  animateLayout(t);
  updateSky(state.graveSightActive, t, _s.camera.position, dawn);

  // Grave Sight / dawn / final darkness
  if (state.graveSightActive) _fogTint.setHex(GRAVE_SIGHT_COLOR);
  else _fogTint.setHex(FOG_COLOR).lerp(_dawnTint, dawn);
  _s.fog.color.copy(_fogTint);
  _s.background.copy(_fogTint);
  _s.fog.density = FOG_DENSITY * (1 - flare * 0.55) * (1 - dawn * 0.5) * (1 + dark * 1.5);
  _s.lantern.color.setHex(state.graveSightActive ? GRAVE_SIGHT_LANTERN : LANTERN_COLOR);
  // Defeat: your lantern gutters out. Dawn: you no longer need it.
  _s.lantern.intensity *= (1 - dark) * (1 - dawn * 0.7);
  _s.hemi.intensity = 0.45 + dawn * 1.6;
  _s.hemi.color.setHex(HEMI_NIGHT).lerp(_dawnSky, dawn);
  _s.moon.intensity = 1.0 * (1 - dawn * 0.6) * (1 - dark);

  // Boss shake
  if (inIntro) {
    // camera placed by the intro
  } else if (state.phase === 'BOSS' && state.bossTimerStart !== null) {
    const p = 1 - state.bossTimerRemaining / BOSS_STARE_DURATION_MS;
    const amp = p * 0.015 + state.bossBlinkCount * 0.012;
    _s.camera.position.x = Math.sin(t * 24) * amp;
    _s.camera.position.z = Math.sin(t * 18) * amp * 0.6;
  } else {
    _s.camera.position.x = THREE.MathUtils.lerp(_s.camera.position.x, 0, 0.1);
    _s.camera.position.z = THREE.MathUtils.lerp(_s.camera.position.z, 0, 0.1);
  }

  syncGhoulVisuals(state, t, delta);
  updateSpectres(state, t, delta);
  updateGroundMist(state.graveSightActive, t, delta);
  updateWarden(state, t, delta);
  updatePostProcessing(state, t);
  renderComposer(delta);

  return delta;
}

function onModelLoaded(key: ModelKey): void {
  if (_s === null) return;
  buildLayoutSections(_s.scene, _s.ground);
  if (key === 'warden') onWardenModelLoaded();
  if (key === 'ghost') onGhostModelLoaded();
  if (key === 'entrance') buildMainGate(_s.scene);
}

export function getCamera(): THREE.PerspectiveCamera | null {
  return _s?.camera ?? null;
}
export function getRenderer(): THREE.WebGLRenderer | null {
  return _s?.renderer ?? null;
}
export function getScene(): THREE.Scene | null {
  return _s?.scene ?? null;
}
