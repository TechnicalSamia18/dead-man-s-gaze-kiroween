/**
 * src/render/graveyardScene.ts
 * Renderer, camera, moonlight and lantern. The graveyard itself is assembled by
 * graveyardLayout.ts (the starting ring) and graveyardRoute.ts (the long way
 * north); ghouls, spectres, the boss and the altar trap live in their own
 * modules and are driven from renderFrame(). The camera is the player's eyes.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GameState } from '../game/stateMachine';
import { loadAllModels } from './models';
import type { ModelKey } from './models';
import { buildLayoutSections, animateLayout, CHAPEL } from './graveyardLayout';
import { buildRouteSections } from './graveyardRoute';
import { updateChunks } from './worldChunks';
import { initLightPool, updateLightPool, addLightSource } from './lightPool';
import { initAltarTrap, updateAltarTrap } from './altarTrap';
import { BOSS_HOLD_MS } from '../game/bossFight';
import { initSky, updateSky, MOON_DIR } from './sky';
import { initGhoulVisuals, syncGhoulVisuals, disposeGhoulVisuals } from './ghoulVisuals';
import { initGemVisuals, updateGemVisuals, disposeGemVisuals } from './gemVisuals';
import { initWailVisuals, updateWailVisuals, disposeWailVisuals } from './wailVisuals';
import { initSpectres, updateSpectres, onGhostModelLoaded } from './spectres';
import { initGroundMist, updateGroundMist } from './groundMist';
import { updateIntro, buildMainGate } from './intro';
import {
  initWarden,
  updateWarden,
  onWardenModelLoaded,
  onBossModelLoaded,
  disposeWarden,
} from './warden';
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
const EYE_HEIGHT = 1.7;
/** The ground spans the whole graveyard, from the road outside the gate to past the altar. */
const GROUND_SIZE = 560;
const GROUND_CENTER_Z = -100;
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
  moon.shadow.mapSize.set(1024, 1024); // the fog hides the difference; half the cost
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 90;
  moon.shadow.camera.left = -32;
  moon.shadow.camera.right = 32;
  moon.shadow.camera.top = 32;
  moon.shadow.camera.bottom = -32;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.03;
  scene.add(moon, moon.target);

  initSky(scene);

  // The player's brass lantern
  const lantern = new THREE.PointLight(LANTERN_COLOR, 6, 12, 2.0);
  lantern.position.set(0, 1.4, 0);
  scene.add(lantern);

  // A fixed pool of real lights serves every lamp, candle and wisp in the graveyard.
  initLightPool(scene);
  // Blood-red glow inside the broken chapel
  addLightSource({
    x: CHAPEL.x - 2,
    y: 1.8,
    z: CHAPEL.z + 3,
    color: 0x5a0505,
    intensity: 8,
    distance: 14,
    kind: 'heartbeat',
  });

  // Ground — plain until the cemetery kit's grave-earth material arrives
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new THREE.MeshStandardMaterial({ color: 0x0b0d0f, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = GROUND_CENTER_Z;
  ground.receiveShadow = true;
  scene.add(ground);

  initPostProcessing(renderer, scene, camera);
  initGhoulVisuals(scene);
  initGemVisuals(scene);
  initWailVisuals(scene);
  initSpectres(scene);
  initGroundMist(scene);
  initWarden(scene);
  initAltarTrap(scene);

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
    disposeGemVisuals();
    disposeWailVisuals();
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

  // After the intro the camera is the player's eyes: body heading plus the head's glance.
  if (!inIntro) {
    const look = -(state.player.heading + state.headYaw);
    _s.camera.rotation.y = THREE.MathUtils.lerp(_s.camera.rotation.y, look, 0.25);
    _s.camera.rotation.x = 0;
    _s.camera.position.set(state.player.x, EYE_HEIGHT, state.player.z);
  }
  const eye = _s.camera.position;

  // Only the graveyard near you is drawn and lit.
  updateChunks(eye.x, eye.z);
  updateLightPool(eye.x, eye.z, t, delta);
  // The moon's shadow covers ~64 m around you, wherever you are.
  _s.moon.position.set(eye.x + MOON_DIR.x * 40, MOON_DIR.y * 40, eye.z + MOON_DIR.z * 40);
  _s.moon.target.position.set(eye.x, 0, eye.z);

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

  // Shaking: the boss, the trap taking hold of you, and a lunge in your face.
  if (!inIntro) {
    let amp = 0;
    if (state.phase === 'BOSS') {
      const p = 1 - state.bossTimerRemaining / BOSS_HOLD_MS;
      amp = p * 0.012 + Math.max(0, 1 - (now - state.bossSurgeAt) / 600) * 0.05;
      amp += Math.max(0, 1 - state.bossDistance / 6) * 0.02;
    } else if (state.phase === 'TRAPPED') {
      amp = 0.008;
    }
    _s.camera.position.x += Math.sin(t * 24) * amp;
    _s.camera.position.z += Math.sin(t * 18) * amp * 0.6;
    // Walking bob when moving
    _s.camera.position.y = EYE_HEIGHT + Math.abs(Math.sin(t * 4.2)) * walkBob(state, delta);
  }

  syncGhoulVisuals(state, t, delta);
  updateGemVisuals(state, t);
  updateWailVisuals(state, t);
  updateSpectres(state, t, delta);
  updateGroundMist(state.graveSightActive, t, delta, eye.x, eye.z);
  updateWarden(state, t, delta);
  updateAltarTrap(state, t);
  updatePostProcessing(state, t);
  renderComposer(delta);

  return delta;
}

function onModelLoaded(key: ModelKey): void {
  if (_s === null) return;
  buildLayoutSections(_s.scene, _s.ground);
  buildRouteSections(_s.scene);
  if (key === 'warden') onWardenModelLoaded();
  if (key === 'stalker') onBossModelLoaded();
  if (key === 'ghost') onGhostModelLoaded();
  if (key === 'entrance') buildMainGate(_s.scene);
}

/** How much the view bobs: only while the player is actually walking. */
let _lastX = 0;
let _lastZ = 0;
let _bob = 0;
function walkBob(state: GameState, delta: number): number {
  const moved = Math.hypot(state.player.x - _lastX, state.player.z - _lastZ);
  _lastX = state.player.x;
  _lastZ = state.player.z;
  // Running jolts the view harder than a careful walk.
  const target = moved > 0.001 && delta > 0 ? (state.running ? 0.085 : 0.045) : 0;
  _bob += (target - _bob) * Math.min(1, delta * 8);
  return _bob;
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
