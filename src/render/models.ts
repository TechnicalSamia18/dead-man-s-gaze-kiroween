/**
 * src/render/models.ts
 * Loads every GLB built by `npm run assets:build` once, then hands out clones.
 *
 * - Creatures and set pieces are normalised to a target height (feet on y=0).
 * - Kits (cemetery, props, darkest, tree, lamp) are already in metres; each of
 *   their top-level nodes is a separate prop fetched by name with cloneProp().
 * Anything that fails to load simply never arrives — callers keep fallbacks.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export type CreatureKey =
  | 'golem'
  | 'stalker'
  | 'spider'
  | 'ghost'
  | 'warden'
  | 'howler'
  | 'mourner'
  | 'pocong'
  | 'shade'
  | 'brute';
export type SetPieceKey = 'chapel' | 'entrance' | 'altar' | 'statue' | 'pumpkin' | 'arena';
export type KitKey = 'cemetery' | 'props' | 'darkest' | 'tree' | 'lamp' | 'roulette';
export type GemKey = 'gemBlue' | 'gemFrost' | 'gemGreen' | 'gemBone' | 'gemFire';
export type ModelKey = CreatureKey | SetPieceKey | KitKey | GemKey;

interface ModelSpec {
  readonly url: string;
  /** Target height in metres; omit for kits that are already to scale. */
  readonly height?: number;
  /** Extra Y rotation so the model faces +Z (the lookAt direction). */
  readonly yaw?: number;
  /** Darken albedo (0–1) so clean stock textures read as old, wet, moss-dark stone. */
  readonly grime?: number;
  /**
   * Animation clips to loop (substring match on clip name). Omit to play none.
   * Some models ship clips that walk the root away — those must be left out.
   */
  readonly loop?: readonly string[];
  /**
   * Hold one frame of a clip instead of looping it: a rigged model with no idle
   * would otherwise stand in its bind pose (often a T-pose).
   */
  readonly pose?: { readonly clip: string; readonly at: number };
}

const BASE = '/assets/models/';

// If a creature turns up facing away from the player, set its yaw to Math.PI.
const SPECS: Record<ModelKey, ModelSpec> = {
  golem: { url: `${BASE}gravestone_golem.glb`, height: 2.3 },
  // Modelled facing +X: a quarter turn puts its head toward the player.
  stalker: { url: `${BASE}shadow_stalker.glb`, height: 2.4, yaw: -Math.PI / 2 },
  // Two rigs in one file: spider legs (Armature.001) + humanoid body (Armature.006).
  // The third clip (Armature|mixamo) walks the model off into the distance.
  // The bounds include the spider legs above its back; at 2 m the body itself
  // stands about as tall as a person (it was 1.3 m — far too small).
  spider: {
    url: `${BASE}monster_spider.glb`,
    height: 2.0,
    loop: ['Armature.001Action', 'Armature.006'],
  },
  ghost: { url: `${BASE}ghost.glb`, height: 2.1 },
  warden: { url: `${BASE}gravekeeper.glb`, height: 2.6 },
  // A crouching shadow beast: at 1.6 m it read as a small black blob in the fog.
  howler: { url: `${BASE}howler.glb`, height: 2.2, loop: ['battle_idle'] },
  // Her only clip is a sprint: held mid-stride, she is caught running at you.
  mourner: { url: `${BASE}mourner.glb`, height: 1.9, pose: { clip: 'RunFast', at: 0.18 } },
  // Modelled facing +X, like the stalker.
  pocong: { url: `${BASE}pocong.glb`, height: 1.9, yaw: -Math.PI / 2 },
  // Modelled facing −Z: turned round so it faces the player, not shows its back.
  shade: { url: `${BASE}shade.glb`, height: 2.8, yaw: Math.PI },
  brute: { url: `${BASE}brute.glb`, height: 3.6 },
  // The guardians' gemstones (stuff/new/gemstones)
  gemBlue: { url: `${BASE}gem_crystal_01.glb`, height: 0.34 },
  gemFrost: { url: `${BASE}gem_crystal_03.glb`, height: 0.34 },
  gemGreen: { url: `${BASE}gem_crystal_05.glb`, height: 0.34 },
  gemBone: { url: `${BASE}gem_crystal_07.glb`, height: 0.34 },
  gemFire: { url: `${BASE}gem_fiery.glb`, height: 0.4 },
  chapel: { url: `${BASE}chapel_ruin.glb`, height: 13 },
  entrance: { url: `${BASE}graveyard_entrance.glb`, height: 5 },
  altar: { url: `${BASE}sacrificial_altar.glb`, height: 1.9 },
  statue: { url: `${BASE}cemetery_statue.glb`, height: 2.9, grime: 0.75 },
  pumpkin: { url: `${BASE}halloween_pumpkin.glb`, height: 0.42 },
  roulette: { url: `${BASE}roulette_kit.glb`, grime: 0.8 },
  arena: { url: `${BASE}roulette_arena.glb`, grime: 0.8 },
  cemetery: { url: `${BASE}cemetery_kit.glb`, grime: 0.5 },
  props: { url: `${BASE}graveyard_props.glb`, grime: 0.6 },
  darkest: { url: `${BASE}darkest_kit.glb`, grime: 0.7 },
  tree: { url: `${BASE}dead_tree.glb` },
  lamp: { url: `${BASE}street_lamp.glb` },
};

interface Loaded {
  readonly root: THREE.Object3D;
  readonly animations: THREE.AnimationClip[];
}

const _loaded = new Map<ModelKey, Loaded>();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

/**
 * Starts loading every model. `onLoaded` fires once per model that loads.
 * Missing files are skipped silently.
 */
export function loadAllModels(onLoaded: (key: ModelKey) => void): void {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  for (const key of Object.keys(SPECS) as ModelKey[]) {
    const spec = SPECS[key];
    loader.load(
      spec.url,
      (gltf) => {
        prepareMeshes(gltf.scene, spec.grime ?? 1, CASTS_SHADOW.has(key));
        const root = spec.height === undefined ? gltf.scene : normalise(gltf.scene, spec.height);
        root.rotation.y = spec.yaw ?? 0;
        _loaded.set(key, { root, animations: gltf.animations });
        onLoaded(key);
      },
      undefined,
      () => {
        /* not built yet or missing — fallbacks stay */
      },
    );
  }
}

export function hasModel(key: ModelKey): boolean {
  return _loaded.has(key);
}

/** A fresh clone (skeleton-safe) sharing geometry and materials, or null. */
export function cloneModel(key: ModelKey): THREE.Object3D | null {
  const m = _loaded.get(key);
  return m === undefined ? null : cloneSkinned(m.root);
}

export function modelAnimations(key: ModelKey): readonly THREE.AnimationClip[] {
  return _loaded.get(key)?.animations ?? [];
}

/** The clips this model should loop in-game (see ModelSpec.loop). */
export function loopClips(key: ModelKey): THREE.AnimationClip[] {
  const wanted = SPECS[key].loop;
  if (wanted === undefined) return [];
  return modelAnimations(key).filter((c) => wanted.some((w) => c.name.includes(w)));
}

/** The clip and time to hold as a still pose (see ModelSpec.pose), or null. */
export function poseClip(key: ModelKey): { clip: THREE.AnimationClip; at: number } | null {
  const pose = SPECS[key].pose;
  if (pose === undefined) return null;
  const clip = modelAnimations(key).find((c) => c.name.includes(pose.clip));
  return clip === undefined ? null : { clip, at: Math.min(pose.at, clip.duration) };
}

/** Names of the props inside a kit (its top-level nodes). */
export function kitPropNames(kit: KitKey): string[] {
  const m = _loaded.get(kit);
  return m === undefined ? [] : m.root.children.map((c) => c.name);
}

/**
 * Clone one named prop out of a kit. Props sit on y=0, centred on x/z.
 * The clone is wrapped: compressed (quantized) meshes keep their real size and
 * offset in their own node transform, which callers must never overwrite.
 */
export function cloneProp(kit: KitKey, name: string): THREE.Object3D | null {
  const node = _loaded.get(kit)?.root.getObjectByName(name);
  if (node === undefined) return null;
  const wrapper = new THREE.Group();
  wrapper.name = name;
  wrapper.add(node.clone(true));
  return wrapper;
}

/** Bounding size of a kit prop in metres (for spacing fences, paving…). */
export function propSize(kit: KitKey, name: string, target: THREE.Vector3): THREE.Vector3 {
  const node = _loaded.get(kit)?.root.getObjectByName(name);
  if (node === undefined) return target.set(0, 0, 0);
  _box.setFromObject(node);
  return _box.getSize(target);
}

/**
 * Only big silhouettes cast moon shadows: the shadow pass otherwise redraws the
 * whole graveyard (Person A's performance audit, Dec 1: ~840 extra draw calls).
 * Small kit props — graves, pumpkins, skulls, paving — only receive shadows.
 */
const CASTS_SHADOW: ReadonlySet<ModelKey> = new Set<ModelKey>([
  'golem',
  'stalker',
  'spider',
  'warden',
  'howler',
  'mourner',
  'pocong',
  'shade',
  'brute',
  'chapel',
  'entrance',
  'altar',
  'statue',
  'arena',
  'tree',
]);

// ── Internals ──────────────────────────────────────────────────────────────

function prepareMeshes(root: THREE.Object3D, grime: number, castShadow: boolean): void {
  const seen = new Set<THREE.Material>();
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (grime < 1) {
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (seen.has(m)) continue;
        seen.add(m);
        const std = m as THREE.MeshStandardMaterial;
        if (std.color !== undefined) std.color.multiplyScalar(grime);
        if (std.roughness !== undefined) std.roughness = Math.min(1, std.roughness + 0.1);
      }
    }
    // Skinned meshes can vanish when their bind-pose bounds are stale.
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;
  });
}

/**
 * Wraps the scene so its feet sit on y=0, it is centred on x/z, and its
 * bounding-box height equals `height`.
 */
function normalise(root: THREE.Object3D, height: number): THREE.Object3D {
  root.updateMatrixWorld(true);
  _box.setFromObject(root);
  _box.getSize(_size);
  _box.getCenter(_center);

  root.position.x -= _center.x;
  root.position.y -= _box.min.y;
  root.position.z -= _center.z;

  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.scale.setScalar(_size.y > 0 ? height / _size.y : 1);
  return wrapper;
}
