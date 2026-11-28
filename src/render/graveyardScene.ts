/**
 * src/render/graveyardScene.ts
 * Three.js graveyard scene — receives GameState snapshots and renders them.
 * Owns all Three.js objects. Never imports from src/game/ state mutators.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import type { GhoulState } from '../game/ghoulAI';
import { isInGazeCone } from '../game/stateMachine';
import { ZONE_SAFE_RADIUS, ZONE_MID_RADIUS, ZONE_FOG_RADIUS } from '../config/constants';

// ── Constants ──────────────────────────────────────────────────────────────

const FOG_COLOR = 0x05070a;
const LANTERN_COLOR = 0xff9d42;
const GHOUL_COLOR = 0x6ee7b7;      // spectral green — Stage 1 placeholder
const DECOY_COLOR = 0x818cf8;      // indigo — slightly different so we can tell in dev
const HOUND_COLOR = 0xfde68a;      // sickly yellow
const TOMBSTONE_COLOR = 0x2a2a35;
const GROUND_COLOR = 0x0a0c0f;
const CRYPT_COLOR = 0x1a1a24;
const FENCE_COLOR = 0x1c1c1c;

// ── Scene state ────────────────────────────────────────────────────────────

interface SceneObjects {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Clock;
  lanternLight: THREE.PointLight;
  ambientLight: THREE.AmbientLight;
  ghoulMeshes: Map<string, THREE.Mesh>;
  ghoulGeometry: THREE.SphereGeometry;
  ghoulMaterials: Record<string, THREE.MeshStandardMaterial>;
  tombstones: THREE.InstancedMesh;
  animFrameId: number;
}

// Scratch objects — reused every frame, never allocated inside the loop
const _scratchVec = new THREE.Vector3();
const _scratchMatrix = new THREE.Matrix4();
const _scratchQuat = new THREE.Quaternion();
const _scratchScale = new THREE.Vector3(1, 1, 1);

let _objects: SceneObjects | null = null;

// ── Init ───────────────────────────────────────────────────────────────────

export function initScene(container: HTMLElement): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.08);

  const camera = new THREE.PerspectiveCamera(
    75,
    container.clientWidth / container.clientHeight,
    0.1,
    50,
  );
  camera.position.set(0, 1.7, 0); // eye height

  const clock = new THREE.Clock();

  // ── Lighting ──
  const ambientLight = new THREE.AmbientLight(0x05070a, 0.4);
  scene.add(ambientLight);

  // Lantern — the only real light source, casts shadows
  const lanternLight = new THREE.PointLight(LANTERN_COLOR, 3.5, 18, 2);
  lanternLight.position.set(0, 1.4, 0);
  lanternLight.castShadow = true;
  lanternLight.shadow.mapSize.set(512, 512);
  lanternLight.shadow.camera.near = 0.1;
  lanternLight.shadow.camera.far = 18;
  scene.add(lanternLight);

  // ── Ground ──
  const groundGeo = new THREE.PlaneGeometry(60, 60, 1, 1);
  const groundMat = new THREE.MeshStandardMaterial({
    color: GROUND_COLOR,
    roughness: 1,
    metalness: 0,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ── Tombstones (InstancedMesh) ──
  const tombstones = buildTombstones(scene);

  // ── Iron fence ring ──
  buildFenceRing(scene);

  // ── Central crypt ──
  buildCrypt(scene);

  // ── Dead trees ──
  buildTrees(scene);

  // ── Ghoul shared geometry & materials ──
  const ghoulGeometry = new THREE.SphereGeometry(0.4, 8, 8);
  const ghoulMaterials: Record<string, THREE.MeshStandardMaterial> = {
    WEEPING_STONE: new THREE.MeshStandardMaterial({
      color: GHOUL_COLOR,
      emissive: new THREE.Color(GHOUL_COLOR),
      emissiveIntensity: 0.6,
      roughness: 0.8,
    }),
    HOLLOW_DECOY: new THREE.MeshStandardMaterial({
      color: DECOY_COLOR,
      emissive: new THREE.Color(DECOY_COLOR),
      emissiveIntensity: 0.4,
      roughness: 0.8,
      transparent: true,
      opacity: 0.75,
    }),
    WHISPER_HOUND: new THREE.MeshStandardMaterial({
      color: HOUND_COLOR,
      emissive: new THREE.Color(HOUND_COLOR),
      emissiveIntensity: 0.5,
      roughness: 0.8,
    }),
  };

  _objects = {
    renderer,
    scene,
    camera,
    clock,
    lanternLight,
    ambientLight,
    ghoulMeshes: new Map(),
    ghoulGeometry,
    ghoulMaterials,
    tombstones,
    animFrameId: 0,
  };

  // Handle resize
  const onResize = (): void => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', onResize);

  // Return cleanup
  return () => {
    window.removeEventListener('resize', onResize);
    if (_objects !== null) {
      cancelAnimationFrame(_objects.animFrameId);
      _objects.ghoulGeometry.dispose();
      Object.values(_objects.ghoulMaterials).forEach((m) => m.dispose());
      groundGeo.dispose();
      groundMat.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
      _objects = null;
    }
  };
}

// ── Per-frame render ───────────────────────────────────────────────────────

/**
 * Call every frame with the latest GameState.
 * Returns delta time in seconds (for the game tick).
 */
export function renderFrame(state: GameState): number {
  if (_objects === null) return 0;
  const { renderer, scene, camera, clock, lanternLight } = _objects;

  const delta = clock.getDelta();
  const elapsed = clock.getElapsedTime();

  // Camera yaw — smooth follow of headYaw
  camera.rotation.y = THREE.MathUtils.lerp(camera.rotation.y, -state.headYaw, 0.12);

  // Lantern flicker — noise on intensity and position
  const flicker = 0.85 + Math.sin(elapsed * 7.3) * 0.08 + Math.sin(elapsed * 13.1) * 0.07;
  lanternLight.intensity = 3.5 * flicker;
  _scratchVec.set(
    Math.sin(elapsed * 4.1) * 0.04,
    1.4 + Math.sin(elapsed * 6.7) * 0.03,
    Math.sin(elapsed * 5.3) * 0.04,
  );
  lanternLight.position.copy(_scratchVec);

  // Grave Sight — tint the fog and background
  if (state.graveSightActive) {
    (scene.fog as THREE.FogExp2).color.setHex(0x1e1b4b);
    scene.background = new THREE.Color(0x1e1b4b);
  } else {
    (scene.fog as THREE.FogExp2).color.setHex(FOG_COLOR);
    scene.background = new THREE.Color(FOG_COLOR);
  }

  // Sync ghouls
  syncGhouls(state.ghouls, state);

  renderer.render(scene, camera);
  return delta;
}

// ── Ghoul mesh sync ────────────────────────────────────────────────────────

function syncGhouls(ghouls: readonly GhoulState[], state: GameState): void {
  if (_objects === null) return;
  const { scene, ghoulMeshes, ghoulGeometry, ghoulMaterials } = _objects;
  const now = Date.now();

  // Remove meshes for ghouls that no longer exist
  for (const [id, mesh] of ghoulMeshes) {
    if (!ghouls.find((g) => g.id === id)) {
      scene.remove(mesh);
      ghoulMeshes.delete(id);
    }
  }

  // Add or update meshes for active ghouls
  for (const ghoul of ghouls) {
    let mesh = ghoulMeshes.get(ghoul.id);

    if (mesh === undefined) {
      const mat = ghoulMaterials[ghoul.archetype];
      if (mat === undefined) continue;
      mesh = new THREE.Mesh(ghoulGeometry, mat);
      mesh.castShadow = false;
      scene.add(mesh);
      ghoulMeshes.set(ghoul.id, mesh);
    }

    // Position: convert polar (distance, angle) to Cartesian
    const x = Math.sin(ghoul.angleFromPlayer) * ghoul.distance;
    const z = -Math.cos(ghoul.angleFromPlayer) * ghoul.distance;
    mesh.position.set(x, 0.4, z);

    // Stunned ghouls pulse orange
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (ghoul.stunnedUntil > now) {
      mat.emissive.setHex(0xff6600);
      mat.emissiveIntensity = 0.9 + Math.sin(Date.now() * 0.01) * 0.1;
    } else {
      const baseColor = ghoul.archetype === 'WEEPING_STONE'
        ? GHOUL_COLOR
        : ghoul.archetype === 'HOLLOW_DECOY'
        ? DECOY_COLOR
        : HOUND_COLOR;
      mat.emissive.setHex(baseColor);
      mat.emissiveIntensity = 0.5 + Math.sin(Date.now() * 0.003 + parseFloat(ghoul.id.split('_')[1] ?? '0')) * 0.1;
    }

    // Grave Sight: true ghouls glow crimson, decoys go dark
    if (state.graveSightActive) {
      if (ghoul.archetype === 'HOLLOW_DECOY') {
        mat.emissiveIntensity = 0.05; // nearly invisible
      } else if (ghoul.archetype === 'WEEPING_STONE') {
        mat.emissive.setHex(0xf43f5e);
        mat.emissiveIntensity = 1.0;
      } else if (ghoul.archetype === 'WHISPER_HOUND') {
        mat.emissive.setHex(0xfde68a);
        mat.emissiveIntensity = 1.0;
      }
    }

    // Sigil bearer — extra subtle pulse in normal vision so Reveal can highlight it
    if (ghoul.isSignalBearer && state.activeSpell === 'reveal') {
      mat.emissive.setHex(0xf43f5e);
      mat.emissiveIntensity = 1.2;
    }
  }
}

// ── World geometry builders ────────────────────────────────────────────────

function buildTombstones(scene: THREE.Scene): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(0.3, 0.7, 0.1);
  const mat = new THREE.MeshStandardMaterial({ color: TOMBSTONE_COLOR, roughness: 1 });
  const count = 32;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  // Distribute tombstones in the mid-ground ring (4m–11m), random angles
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
    const radius = 4 + Math.random() * 7;
    const x = Math.sin(angle) * radius;
    const z = -Math.cos(angle) * radius;
    const tilt = (Math.random() - 0.5) * 0.25;

    _scratchVec.set(x, 0.35, z);
    _scratchQuat.setFromEuler(new THREE.Euler(tilt, angle + Math.PI + (Math.random() - 0.5) * 0.3, 0));
    _scratchMatrix.compose(_scratchVec, _scratchQuat, _scratchScale);
    mesh.setMatrixAt(i, _scratchMatrix);
  }

  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

function buildFenceRing(scene: THREE.Scene): void {
  const postGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4);
  const railGeo = new THREE.BoxGeometry(1.2, 0.03, 0.03);
  const mat = new THREE.MeshStandardMaterial({ color: FENCE_COLOR, roughness: 0.9, metalness: 0.6 });

  const postCount = 36;
  const radius = ZONE_MID_RADIUS;

  for (let i = 0; i < postCount; i++) {
    const angle = (i / postCount) * Math.PI * 2;
    const x = Math.sin(angle) * radius;
    const z = -Math.cos(angle) * radius;

    const post = new THREE.Mesh(postGeo, mat);
    post.position.set(x, 0.6, z);
    scene.add(post);

    // Rail between this post and the next
    const nextAngle = ((i + 1) / postCount) * Math.PI * 2;
    const nx = Math.sin(nextAngle) * radius;
    const nz = -Math.cos(nextAngle) * radius;
    const rail = new THREE.Mesh(railGeo, mat);
    rail.position.set((x + nx) / 2, 1.0, (z + nz) / 2);
    rail.lookAt(nx, 1.0, nz);
    scene.add(rail);
  }

  postGeo.dispose();
  railGeo.dispose();
}

function buildCrypt(scene: THREE.Scene): void {
  // Main body
  const bodyGeo = new THREE.BoxGeometry(5, 4, 4);
  const mat = new THREE.MeshStandardMaterial({ color: CRYPT_COLOR, roughness: 1 });
  const body = new THREE.Mesh(bodyGeo, mat);
  body.position.set(0, 2, -20);
  body.castShadow = true;
  body.receiveShadow = true;
  scene.add(body);

  // Bell tower
  const towerGeo = new THREE.BoxGeometry(1.5, 3, 1.5);
  const tower = new THREE.Mesh(towerGeo, mat);
  tower.position.set(0, 5.5, -20);
  tower.castShadow = true;
  scene.add(tower);

  bodyGeo.dispose();
  towerGeo.dispose();
}

function buildTrees(scene: THREE.Scene): void {
  const trunkGeo = new THREE.CylinderGeometry(0.08, 0.12, 2.5, 5);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 1 });

  // 10 dead trees scattered around the mid-ground
  const positions: [number, number][] = [
    [-7, -6], [8, -5], [-10, 3], [9, 4], [-5, -10],
    [6, -11], [-11, -3], [10, -9], [-8, 7], [7, 8],
  ];

  for (const [x, z] of positions) {
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.set(x, 1.25, z);
    trunk.rotation.z = (Math.random() - 0.5) * 0.15;
    trunk.castShadow = true;
    scene.add(trunk);

    // A few bare branches
    for (let b = 0; b < 3; b++) {
      const branchGeo = new THREE.CylinderGeometry(0.03, 0.06, 0.8 + Math.random() * 0.5, 4);
      const branch = new THREE.Mesh(branchGeo, trunkMat);
      branch.position.set(
        x + (Math.random() - 0.5) * 0.5,
        2.2 + Math.random() * 0.5,
        z + (Math.random() - 0.5) * 0.5,
      );
      branch.rotation.z = (Math.random() - 0.5) * 1.2;
      branch.rotation.x = (Math.random() - 0.5) * 0.5;
      scene.add(branch);
      branchGeo.dispose();
    }
  }

  trunkGeo.dispose();
  trunkMat.dispose();
}

// ── Camera shake for boss ──────────────────────────────────────────────────

/** Call during boss phase — intensity 0–1 based on how long the stare has lasted. */
export function applyBossShake(camera: THREE.PerspectiveCamera, intensity: number, elapsed: number): void {
  if (intensity <= 0) return;
  camera.position.x = Math.sin(elapsed * 23.1) * 0.012 * intensity;
  camera.position.z = Math.sin(elapsed * 17.7) * 0.008 * intensity;
}

/** Expose camera for external use (boss fight, post-processing). */
export function getCamera(): THREE.PerspectiveCamera | null {
  return _objects?.camera ?? null;
}

export function getRenderer(): THREE.WebGLRenderer | null {
  return _objects?.renderer ?? null;
}

export function getScene(): THREE.Scene | null {
  return _objects?.scene ?? null;
}
