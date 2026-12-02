/**
 * src/render/ghoulVisuals.ts
 * Keeps one scene object per ghoul in GameState. Ghouls never tween — their
 * position is set straight from state, so a blink makes them *jump*.
 *
 *   WEEPING_STONE → gravestone golem   (green eyes, crimson outline in Grave Sight)
 *   HOLLOW_DECOY  → gravestone golem   (flickering eyes, vanishes in Grave Sight)
 *   CRAWLER       → shadow stalker     (its own red eyes)
 *   WHISPER_HOUND → monster spider     (sickly yellow eyes, always crawling)
 *   WAILING_GHOST → the bloodied girl  (her own face)
 *
 * Positions are world coordinates; awake creatures turn to face the player.
 *
 * All materials and geometries are shared and created once — the per-frame
 * path only swaps material references and sets numbers.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import type { GhoulArchetype, GhoulState } from '../game/ghoulAI';
import { cloneModel, hasModel, loopClips } from './models';
import { addToOutline, removeFromOutline } from './postprocessing';

type BodyKey = 'golem' | 'stalker' | 'spider' | 'ghost';

// ── Tuning: where the glowing eyes sit on each body (metres) ──────────────
// Adjust if the eyes float off a model's face.
interface EyeLayout {
  readonly y: number;
  readonly z: number;
  readonly spread: number;
}
const EYES_FALLBACK: EyeLayout = { y: 1.78, z: 0.19, spread: 0.09 };
const EYES_BY_MODEL: Record<BodyKey, EyeLayout> = {
  golem: { y: 1.95, z: 0.32, spread: 0.12 },
  stalker: { y: 2.12, z: 0.24, spread: 0.08 },
  spider: { y: 0.95, z: 0.55, spread: 0.1 },
  ghost: { y: 1.9, z: 0.2, spread: 0.08 },
};
/** Beyond this, a creature is lost in the fog — skip drawing it. */
const DRAW_DISTANCE = 55;

interface GhoulVisual {
  readonly root: THREE.Group;
  readonly bodyKey: BodyKey;
  body: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  /** Head bone of a rigged body; eyes follow it each frame. */
  headBone: THREE.Object3D | null;
  usingModel: boolean;
  readonly eyeL: THREE.Mesh;
  readonly eyeR: THREE.Mesh;
  readonly rune: THREE.Mesh;
  readonly archetype: GhoulArchetype;
  readonly isThreat: boolean;
  lastSeen: number;
}

interface Shared {
  scene: THREE.Scene;
  visuals: Map<string, GhoulVisual>;
  frame: number;
  eyeGeo: THREE.SphereGeometry;
  runeGeo: THREE.OctahedronGeometry;
  fallbackTpl: THREE.Group;
  eyeGreen: THREE.MeshStandardMaterial;
  eyeYellow: THREE.MeshStandardMaterial;
  eyeStunned: THREE.MeshStandardMaterial;
  eyeCrimson: THREE.MeshStandardMaterial;
  eyeDecoy: THREE.MeshStandardMaterial;
  runeMat: THREE.MeshStandardMaterial;
}

let _s: Shared | null = null;

function glow(hex: number, intensity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    emissive: new THREE.Color(hex),
    emissiveIntensity: intensity,
    roughness: 0,
    fog: false, // eyes pierce the fog — they are seen before the body
  });
}

export function initGhoulVisuals(scene: THREE.Scene): void {
  _s = {
    scene,
    visuals: new Map(),
    frame: 0,
    eyeGeo: new THREE.SphereGeometry(0.045, 8, 8),
    runeGeo: new THREE.OctahedronGeometry(0.14, 0),
    fallbackTpl: buildFallbackBody(),
    eyeGreen: glow(0x6ee7b7, 4),
    eyeYellow: glow(0xfde68a, 4),
    eyeStunned: glow(0xff6a00, 5),
    eyeCrimson: glow(0xf43f5e, 6),
    eyeDecoy: glow(0x6ee7b7, 4),
    runeMat: glow(0xf43f5e, 6),
  };
}

export function syncGhoulVisuals(state: GameState, t: number, delta: number): void {
  if (_s === null) return;
  const s = _s;
  s.frame += 1;
  const now = Date.now();
  const hideAll = state.phase === 'WIN';
  const px = state.player.x;
  const pz = state.player.z;

  updateSharedMaterials(s, t);

  for (const gh of state.ghouls) {
    let v = s.visuals.get(gh.id);
    if (v === undefined) {
      v = createVisual(s, gh);
      s.visuals.set(gh.id, v);
    } else if (!v.usingModel) {
      upgradeToModel(v);
    }
    v.lastSeen = s.frame;
    // Hounds are never gaze-bound — they crawl constantly. Stones stay statues.
    v.mixer?.update(gh.stunnedUntil > now ? 0 : delta);

    // Position jumps — no lerp, by design.
    const far = Math.hypot(gh.x - px, gh.z - pz) > DRAW_DISTANCE;
    v.root.visible =
      !hideAll && !far && !(state.graveSightActive && gh.archetype === 'HOLLOW_DECOY');
    if (!v.root.visible) continue;
    v.root.position.set(gh.x, 0, gh.z);
    // Asleep, they stand like statues where they were laid. Awake, they face you.
    if (gh.awake) v.root.lookAt(px, 0, pz);
    if (v.headBone !== null) trackHead(v, v.headBone);
    applyLook(s, v, gh, state.graveSightActive, now);
  }

  // Remove visuals whose ghoul is gone (banished, sealed, or wave cleared).
  for (const [id, v] of s.visuals) {
    if (v.lastSeen !== s.frame) {
      if (v.isThreat) removeFromOutline(v.root);
      s.scene.remove(v.root);
      s.visuals.delete(id);
    }
  }
}

export function disposeGhoulVisuals(): void {
  if (_s === null) return;
  for (const v of _s.visuals.values()) _s.scene.remove(v.root);
  _s.eyeGeo.dispose();
  _s.runeGeo.dispose();
  for (const m of [
    _s.eyeGreen,
    _s.eyeYellow,
    _s.eyeStunned,
    _s.eyeCrimson,
    _s.eyeDecoy,
    _s.runeMat,
  ]) {
    m.dispose();
  }
  _s = null;
}

// ── Internals ──────────────────────────────────────────────────────────────

/** Hounds are spiders; stones and decoys alternate golem / stalker by id. */
function bodyKeyFor(gh: GhoulState): BodyKey {
  switch (gh.archetype) {
    case 'WHISPER_HOUND':
      return 'spider';
    case 'CRAWLER':
      return 'stalker';
    case 'WAILING_GHOST':
      return 'ghost';
    case 'WEEPING_STONE':
    case 'HOLLOW_DECOY': // decoys are golems too: their tell is a flicker in the eyes
      return 'golem';
  }
}

/** Start the body's crawl/idle loop, if the model has one. */
/** Loop the model's chosen clips together (e.g. the spider's legs *and* body). */
function startAnimation(key: BodyKey, body: THREE.Object3D): THREE.AnimationMixer | null {
  const clips = loopClips(key);
  if (clips.length === 0) return null;
  const mixer = new THREE.AnimationMixer(body);
  const offset = Math.random(); // desync the pack
  for (const clip of clips) {
    const action = mixer.clipAction(clip);
    action.time = offset * clip.duration;
    action.play();
  }
  return mixer;
}

/** Rigged bodies carry their eyes on the head bone, so they stay on the face as it moves. */
function findHeadBone(body: THREE.Object3D): THREE.Object3D | null {
  let head: THREE.Object3D | null = null;
  body.traverse((o) => {
    if (head === null && (o as THREE.Bone).isBone && /mixamorig.?Head(_\d+)?$/i.test(o.name))
      head = o;
  });
  return head;
}

function createVisual(s: Shared, gh: GhoulState): GhoulVisual {
  const root = new THREE.Group();
  const bodyKey = bodyKeyFor(gh);
  const model = cloneModel(bodyKey);
  const body = model ?? s.fallbackTpl.clone(true);
  root.add(body);

  const eyeL = new THREE.Mesh(s.eyeGeo, s.eyeGreen);
  const eyeR = new THREE.Mesh(s.eyeGeo, s.eyeGreen);
  const rune = new THREE.Mesh(s.runeGeo, s.runeMat);
  rune.visible = false;
  root.add(eyeL, eyeR, rune);

  const v: GhoulVisual = {
    root,
    bodyKey,
    body,
    mixer: model === null ? null : startAnimation(bodyKey, model),
    headBone: model === null ? null : findHeadBone(model),
    usingModel: model !== null,
    eyeL,
    eyeR,
    rune,
    archetype: gh.archetype,
    isThreat: gh.archetype !== 'HOLLOW_DECOY',
    lastSeen: 0,
  };
  placeEyes(v);
  if (v.isThreat) addToOutline(body);
  s.scene.add(root);
  return v;
}

/** Swap the primitive silhouette for the real model once it finishes loading. */
function upgradeToModel(v: GhoulVisual): void {
  if (!hasModel(v.bodyKey)) return;
  const model = cloneModel(v.bodyKey);
  if (model === null) return;
  if (v.isThreat) removeFromOutline(v.body);
  v.root.remove(v.body);
  v.body = model;
  v.root.add(model);
  v.mixer = startAnimation(v.bodyKey, model);
  v.headBone = findHeadBone(model);
  v.usingModel = true;
  if (v.isThreat) addToOutline(model);
  placeEyes(v);
}

function eyeLayout(v: GhoulVisual): EyeLayout {
  return v.usingModel ? EYES_BY_MODEL[v.bodyKey] : EYES_FALLBACK;
}

function placeEyes(v: GhoulVisual): void {
  // The stalker model has its own glowing red eyes — ours would float inside it.
  const ownEyes = v.usingModel && (v.bodyKey === 'stalker' || v.bodyKey === 'ghost');
  v.eyeL.visible = !ownEyes;
  v.eyeR.visible = !ownEyes;
  const e = eyeLayout(v);
  v.eyeL.position.set(-e.spread, e.y, e.z);
  v.eyeR.position.set(e.spread, e.y, e.z);
  v.rune.position.set(0, runeHeight(v), 0);
}

function runeHeight(v: GhoulVisual): number {
  return eyeLayout(v).y + 0.55;
}

function applyLook(
  s: Shared,
  v: GhoulVisual,
  gh: GhoulState,
  graveSight: boolean,
  now: number,
): void {
  let mat: THREE.Material;
  if (graveSight) {
    mat = gh.archetype === 'WHISPER_HOUND' ? s.eyeYellow : s.eyeCrimson;
  } else if (gh.stunnedUntil > now) {
    mat = s.eyeStunned;
  } else if (gh.archetype === 'WHISPER_HOUND') {
    mat = s.eyeYellow;
  } else if (gh.archetype === 'HOLLOW_DECOY') {
    mat = s.eyeDecoy;
  } else {
    mat = s.eyeGreen;
  }
  v.eyeL.material = mat;
  v.eyeR.material = mat;
}

/** Shared pulses — one write per material per frame, not per ghoul. */
function updateSharedMaterials(s: Shared, t: number): void {
  s.eyeGreen.emissiveIntensity = 3.5 + Math.sin(t * 2.1) * 0.8;
  s.eyeYellow.emissiveIntensity = 3.5 + Math.sin(t * 3.3) * 1.0;
  s.eyeCrimson.emissiveIntensity = 5 + Math.sin(t * 4) * 1.2;
  s.runeMat.emissiveIntensity = 5 + Math.sin(t * 6) * 1.5;
  // Decoy tell: a faint, irregular shimmer. Visible to a calm player who looks for it.
  s.eyeDecoy.emissiveIntensity =
    3.5 + Math.sin(t * 2.1) * 0.8 - (Math.sin(t * 0.9) * Math.sin(t * 7.3) > 0.55 ? 2.2 : 0);
}

/** Primitive shroud silhouette, used until the GLB models load. */
function buildFallbackBody(): THREE.Group {
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d0d12, roughness: 0.9 });
  const g = new THREE.Group();
  const shroud = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 7), dark);
  shroud.position.y = 0.45;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.1, 6), dark);
  body.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), dark);
  head.position.y = 1.75;
  const armGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.9, 5);
  const armL = new THREE.Mesh(armGeo, dark);
  armL.position.set(-0.28, 1, 0);
  armL.rotation.z = 0.35;
  const armR = new THREE.Mesh(armGeo, dark);
  armR.position.set(0.28, 1, 0);
  armR.rotation.z = -0.35;
  g.add(shroud, body, head, armL, armR);
  g.traverse((c) => {
    c.castShadow = true;
  });
  return g;
}

const _head = new THREE.Vector3();
const HEAD_EYE_FORWARD = 0.14; // eyes sit this far in front of the head bone (m)
const HEAD_EYE_SPREAD = 0.06;

/** Put the eyes on the animated head bone (in the ghoul root's space). */
function trackHead(v: GhoulVisual, head: THREE.Object3D): void {
  v.root.updateMatrixWorld(true);
  head.getWorldPosition(_head);
  v.root.worldToLocal(_head);
  v.eyeL.position.set(_head.x - HEAD_EYE_SPREAD, _head.y, _head.z + HEAD_EYE_FORWARD);
  v.eyeR.position.set(_head.x + HEAD_EYE_SPREAD, _head.y, _head.z + HEAD_EYE_FORWARD);
  v.rune.position.set(_head.x, _head.y + 0.55, _head.z);
}
