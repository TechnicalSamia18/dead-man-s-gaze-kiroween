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
 *   POCONG        → the shrouded corpse
 *   SHADE         → the shadow horror  (only seen in Grave Sight or under REVEAL)
 *   MOURNER       → the hooded woman   (held mid-sprint)
 *   HOWLER        → the nightmare beast
 *   BRUTE         → the giant
 *
 * The five newer creatures keep their own faces: no glowing eyes are added, so
 * — unlike the others — you do not see them coming through the fog.
 * Asleep, nothing has glowing eyes: a sleeping creature is only a shape.
 * Something you are watching never visibly moves, so its animation holds.
 *
 * All materials and geometries are shared and created once — the per-frame
 * path only swaps material references and sets numbers.
 */

import * as THREE from 'three';
import type { GameState } from '../game/stateMachine';
import { worldView } from '../game/stateMachine';
import type { GhoulArchetype, GhoulState, WorldView } from '../game/ghoulAI';
import { isSeen } from '../game/ghoulAI';
import { cloneModel, hasModel, loopClips, poseClip } from './models';
import type { CreatureKey } from './models';
import { addToOutline, removeFromOutline } from './postprocessing';

type BodyKey = Exclude<CreatureKey, 'warden'>;

// ── Tuning: where the glowing eyes sit on each body (metres) ──────────────
interface EyeLayout {
  readonly y: number;
  readonly z: number;
  readonly spread: number;
}
const EYES_FALLBACK: EyeLayout = { y: 1.78, z: 0.19, spread: 0.09 };
/** Bodies that get our glowing eyes. Rigged bodies (the spider) follow their head bone instead. */
const EYES_BY_MODEL: Partial<Record<BodyKey, EyeLayout>> = {
  golem: { y: 1.95, z: 0.32, spread: 0.12 },
  spider: { y: 1.45, z: 0.4, spread: 0.05 },
};
const EYE_RADIUS = 0.045; // the shared eye geometry
/** Beyond this, a creature is lost in the fog — skip drawing it. */
const DRAW_DISTANCE = 55;
/** Gaze-bound kinds whose animation must hold while you watch them. */
const HOLDS_WHEN_WATCHED: ReadonlySet<GhoulArchetype> = new Set<GhoulArchetype>([
  'HOWLER',
  'MOURNER',
]);

interface GhoulVisual {
  readonly root: THREE.Group;
  readonly bodyKey: BodyKey;
  body: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  /** Head bone of a rigged body (and its tip); eyes follow them each frame. */
  headBone: THREE.Object3D | null;
  headTop: THREE.Object3D | null;
  usingModel: boolean;
  /** Does this body wear our glowing eyes at all? */
  hasEyes: boolean;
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
    eyeGeo: new THREE.SphereGeometry(EYE_RADIUS, 8, 8),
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
  const view = worldView(state, now);
  // The Shade can only be seen through your eyelids or in REVEAL's light.
  const shadeShown = state.graveSightActive || view.revealed;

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
    v.mixer?.update(animationDelta(gh, view, now, delta));

    // Position jumps — no lerp, by design.
    const far = Math.hypot(gh.x - px, gh.z - pz) > DRAW_DISTANCE;
    v.root.visible =
      !hideAll &&
      !far &&
      !(state.graveSightActive && gh.archetype === 'HOLLOW_DECOY') &&
      (gh.archetype !== 'SHADE' || shadeShown);
    if (!v.root.visible) continue;
    v.root.position.set(gh.x, 0, gh.z);
    // Asleep, they stand like statues where they were laid. Awake, they face you.
    if (gh.awake) v.root.lookAt(px, 0, pz);
    if (v.headBone !== null) trackHead(v, v.headBone, v.headTop);
    // Asleep, a creature is only a shape in the dark: its eyes open when it wakes.
    v.eyeL.visible = v.hasEyes && gh.awake;
    v.eyeR.visible = v.hasEyes && gh.awake;
    applyLook(s, v, gh, state.graveSightActive, now);
  }

  // Remove visuals whose ghoul is gone (laid to rest, dissolved, or a new night).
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
    case 'POCONG':
      return 'pocong';
    case 'SHADE':
      return 'shade';
    case 'MOURNER':
      return 'mourner';
    case 'HOWLER':
      return 'howler';
    case 'BRUTE':
      return 'brute';
  }
}

/** How far to advance a body's animation this frame. */
function animationDelta(gh: GhoulState, view: WorldView, now: number, delta: number): number {
  if (gh.stunnedUntil > now) return 0;
  // Hounds are never gaze-bound — they crawl constantly. Gaze-bound bodies hold still.
  if (HOLDS_WHEN_WATCHED.has(gh.archetype) && isSeen(gh, view)) return 0;
  return delta;
}

/**
 * Animate the body: loop its chosen clips together (e.g. the spider's legs *and*
 * body), or hold a single pose. Null if the model has neither.
 */
function startAnimation(key: BodyKey, body: THREE.Object3D): THREE.AnimationMixer | null {
  const pose = poseClip(key);
  if (pose !== null) {
    const mixer = new THREE.AnimationMixer(body);
    const action = mixer.clipAction(pose.clip);
    action.play();
    action.time = pose.at;
    action.paused = true;
    mixer.update(0);
    return mixer;
  }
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
function findBone(body: THREE.Object3D, pattern: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  body.traverse((o) => {
    if (found === null && (o as THREE.Bone).isBone && pattern.test(o.name)) found = o;
  });
  return found;
}
const HEAD_BONE = /mixamorig.?Head(_\d+)?$/i;
const HEAD_TOP_BONE = /mixamorig.?HeadTop_End(_\d+)?$/i;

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
    headBone: model === null ? null : findBone(model, HEAD_BONE),
    headTop: model === null ? null : findBone(model, HEAD_TOP_BONE),
    usingModel: model !== null,
    hasEyes: true,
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
  v.headBone = findBone(model, HEAD_BONE);
  v.headTop = findBone(model, HEAD_TOP_BONE);
  v.usingModel = true;
  if (v.isThreat) addToOutline(model);
  placeEyes(v);
}

function placeEyes(v: GhoulVisual): void {
  // Until its model arrives every creature is the same shroud, with our eyes.
  // With its model, only the golem and the spider wear them; the others keep their own faces.
  const layout = v.usingModel ? EYES_BY_MODEL[v.bodyKey] : EYES_FALLBACK;
  v.hasEyes = layout !== undefined;
  v.eyeL.scale.setScalar(1);
  v.eyeR.scale.setScalar(1);
  const e = layout ?? EYES_FALLBACK;
  v.eyeL.position.set(-e.spread, e.y, e.z);
  v.eyeR.position.set(e.spread, e.y, e.z);
  v.rune.position.set(0, e.y + 0.55, 0);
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

// ── Eyes on a moving head ──────────────────────────────────────────────────

const _head = new THREE.Vector3();
const _top = new THREE.Vector3();
const _centre = new THREE.Vector3();
/** Head length to assume when the rig has no head-tip bone (metres). */
const DEFAULT_HEAD_LENGTH = 0.25;

/**
 * Put the eyes on the animated face (in the ghoul root's space). The head runs
 * from the head bone (base of the skull) to the head-tip bone; the eyes sit
 * just in front of its middle, spaced and sized to the head — not to a fixed
 * guess, which left them as two big orbs floating off the face.
 */
function trackHead(v: GhoulVisual, head: THREE.Object3D, top: THREE.Object3D | null): void {
  v.root.updateMatrixWorld(true);
  head.getWorldPosition(_head);
  v.root.worldToLocal(_head);
  let length = DEFAULT_HEAD_LENGTH;
  _centre.copy(_head);
  if (top !== null) {
    top.getWorldPosition(_top);
    v.root.worldToLocal(_top);
    length = Math.max(0.05, _head.distanceTo(_top));
    _centre.lerpVectors(_head, _top, 0.5);
  }
  const forward = length * 0.42;
  const spread = length * 0.14;
  const scale = (length * 0.09) / EYE_RADIUS;
  v.eyeL.position.set(_centre.x - spread, _centre.y, _centre.z + forward);
  v.eyeR.position.set(_centre.x + spread, _centre.y, _centre.z + forward);
  v.eyeL.scale.setScalar(scale);
  v.eyeR.scale.setScalar(scale);
  v.rune.position.set(_centre.x, _centre.y + 0.55, _centre.z);
}
