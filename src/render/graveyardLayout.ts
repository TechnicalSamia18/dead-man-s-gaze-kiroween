/**
 * src/render/graveyardLayout.ts
 * Builds Hollow Creek Graveyard out of the kits from `npm run assets:build`:
 * rows of mixed headstones with grave mounds, sarcophagus plots, bones and
 * rocks, a paved aisle to the chapel, lamps, dead trees, and a rusted iron
 * fence ring with the gate you came through behind you.
 *
 * Layout is seeded, so the graveyard is the same every run.
 * Player stands at the origin looking north (−Z).
 */

import * as THREE from 'three';
import { cloneModel, cloneProp, hasModel, propSize } from './models';
import type { KitKey, ModelKey } from './models';
import { addToChunk } from './worldChunks';
import { addLightSource } from './lightPool';
import type { LightSource } from './lightPool';
import { addCollider, ALTAR, ZONES } from '../game/world';
import type { Point } from '../game/world';

// ── Tuning ─────────────────────────────────────────────────────────────────
const SEED = 1313;
const FENCE_RADIUS = 24;
const CLEARING_RADIUS = 3.6; // keep the lantern circle open
const AISLE_HALF_WIDTH = 1.5; // paved path north to the chapel
const ROW_SPACING = 2.7;
const COL_SPACING = 2.3;
/** The broken chapel, on the way north beyond the ring's north gate. */
export const CHAPEL: Point = { x: 9, z: -55 };
const zoneCenter = (id: string): Point => ZONES.find((z) => z.id === id)?.center ?? { x: 0, z: 0 };
const ROULETTE = zoneCenter('ROULETTE');
const CRYPTS = zoneCenter('CRYPTS');
const SIDE_GATE_ANGLE = -0.96; // ≈ −55°, the Sketchfab entrance
const LAMP_LIGHT = 0xffa95c;

export type Prop = readonly [KitKey, string];

export const HEADSTONES: readonly Prop[] = [
  ['cemetery', 'Headstone_1'],
  ['cemetery', 'Headstone_2'],
  ['cemetery', 'Headstone_3'],
  ['cemetery', 'Headstone_4'],
  ['cemetery', 'Headstone_5'],
  ['cemetery', 'Headstone_6'],
  ['cemetery', 'Headstone_7'],
  ['cemetery', 'Headstone_8'],
  ['cemetery', 'Headstone_9'],
  ['cemetery', 'Headstone_10'],
  ['cemetery', 'Headstone_11'],
  ['cemetery', 'Wood_Cross'],
  ['props', 'grave_stone'],
  ['props', 'grave_half_circle'],
  ['props', 'grave_broken'],
  ['props', 'grave_pyramid'],
  ['props', 'grave_top'],
  ['props', 'cross'],
  ['darkest', 'Mogila_tipA_LP'],
  ['darkest', 'Mogila_tipB'],
  ['darkest', 'LP_tip_c'],
  ['darkest', 'Grave_Tip_D_LP'],
];

export const MOUNDS: readonly Prop[] = [
  ['props', 'grave_mound'],
  ['darkest', 'Graund_grave'],
  ['cemetery', 'Grave_Ground_1'],
  ['cemetery', 'Grave_Ground_2'],
];

/** Real-world size fixes for props whose source scale is off (multiplier). */
const PROP_SCALE: Readonly<Record<string, number>> = {
  skull: 0.1, // source is a 2.2 m skull
  rock: 0.18,
  cow_skeleton: 0.62,
  Mogila_tipB: 0.5, // 3.5 m headstone → 1.7 m
  Grave_Tip_D_LP: 0.8,
  Headstone_4: 0.85,
};

export const DEBRIS: readonly Prop[] = [
  ['props', 'skull'],
  ['props', 'rock'],
  ['props', 'rock'],
  ['props', 'brick'],
];

const SARCOPHAGI: ReadonlyArray<readonly [number, number, number]> = [
  // x, z, yaw
  [-6.5, -8.5, 0.1],
  [7.5, -11.5, -0.2],
  [-11, -15.5, 0.3],
  [11.5, -5.5, Math.PI / 2],
];

/** Hand-placed trees inside the fence — framing the view, overhanging graves. */
const TREE_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [-8, -5],
  [9, -3.5],
  [-12.5, 2],
  [13, 3],
  [-4.5, -17],
  [5.5, -19],
  [-15, -9],
  [16, -10],
  [-19, -2],
  [19, -3],
  [-9.5, -22],
  [10, -24],
  [-17, -17],
  [18, -16],
  [-3.5, 5],
  [4, 6.5],
  [-6, -12],
  [7, -8],
  [-21, -10],
  [21, -9],
  [-14, -21],
  [14, -20],
];
/** Dead forest crowding the fence from outside — silhouettes against the sky. */
const FOREST_TREES = 46;
const FOREST_MIN_R = 26;
const FOREST_MAX_R = 40;

// ── Monuments ────────────────────────────────────────────────────────────────
/** Weeping statues lining the path and standing among the graves: x, z, yaw. */
const STATUE_SPOTS: ReadonlyArray<readonly [number, number, number]> = [
  [-3.3, -8, Math.PI / 2],
  [3.3, -8, -Math.PI / 2],
  [-3.3, -16.5, Math.PI / 2],
  [3.3, -16.5, -Math.PI / 2],
  [-6.5, 2.5, 0.6],
  [14.5, -15.5, -0.4],
  [-9, -19.5, 0.2],
];
/** The devil statues: huge, horned, half-swallowed by fog. x, z, yaw. */
const DEVIL_SPOTS: ReadonlyArray<readonly [number, number, number]> = [[17, -6.5, -0.9]];
/** The whole Devil's Roulette stage, walled, in its own plaza on the way north. */
const ARENA_SCALE = 0.4;
/** Broken-open crypt yards (the diorama's tomb clusters), deep in the Crypt Yards. */
const CRYPT_YARDS: ReadonlyArray<readonly [string, number, number]> = [
  ['broken_tombs_a', CRYPTS.x - 9, CRYPTS.z - 4],
  ['broken_tombs_b', CRYPTS.x + 10, CRYPTS.z + 6],
];
/** Ground the graves must leave empty for monuments. */
const CLEARINGS: ReadonlyArray<readonly [number, number, number]> = [
  ...STATUE_SPOTS.map(([x, z]) => [x, z, 1.4] as const),
  ...DEVIL_SPOTS.map(([x, z]) => [x, z, 3.4] as const),
  [-6, -15, 2.2], // broken tomb
  [6.5, -21.5, 2.2], // broken tomb
];

/** Tops of flat headstones (filled in by placeGraves) — pumpkins sit up there. */
const _graveTops: Array<{ x: number; z: number; y: number; yaw: number }> = [];
/** Headstones whose tops are crosses or points — nothing can sit on those. */
const NO_TOP = new Set(['Wood_Cross', 'cross', 'Headstone_7', 'grave_pyramid', 'Mogila_tipB']);

const LAMP_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [2.1, -5.5],
  [-2.1, -12.5],
  [2.1, -19.5],
  [-9, -2.5],
  [10, -13],
];
/** This lamp is dead: no light, leaning. Index into LAMP_SPOTS. */
const DEAD_LAMP = 4;

const WISP_COLOR = 0x5dffb0;
const WISP_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [-7.5, -10],
  [8.5, -15],
  [-13, -6],
  [12, -21],
];

// ── State ──────────────────────────────────────────────────────────────────

export interface Wisp {
  readonly orb: THREE.Mesh;
  readonly light: LightSource;
  readonly x: number;
  readonly z: number;
  readonly phase: number;
}

export interface GraveyardLayout {
  /** Will-o'-wisps drifting over graves (their glow is a pooled light source). */
  readonly wisps: Wisp[];
}

const _layout: GraveyardLayout = { wisps: [] };
const _built = new Set<string>();
const _size = new THREE.Vector3();
let _rand = mulberry32(SEED);

export function getLayout(): GraveyardLayout {
  return _layout;
}

/**
 * Call whenever a model finishes loading. Each section is built once, as soon
 * as every kit it needs is available.
 */
export function buildLayoutSections(scene: THREE.Scene, ground: THREE.Mesh): void {
  section('ground', ['cemetery'], () => texturedGround(ground));
  section('graves', ['cemetery', 'props', 'darkest'], () => placeGraves(scene));
  section('fence', ['cemetery'], () => placeFence(scene));
  section('trees', ['tree'], () => placeTrees(scene));
  section('lamps', ['lamp'], () => placeLamps(scene));
  section('chapel', ['chapel'], () => {
    // The ruin turns its broken face to the path you arrive on.
    placeSetPiece(scene, 'chapel', CHAPEL.x, CHAPEL.z, null, { x: 0, z: -36 }, 5.5);
  });
  section('entrance', ['entrance'], () => {
    const r = FENCE_RADIUS + 0.5;
    for (const a of [SIDE_GATE_ANGLE, -SIDE_GATE_ANGLE]) {
      placeSetPiece(scene, 'entrance', Math.sin(a) * r, -Math.cos(a) * r, null, { x: 0, z: 0 }, 0);
    }
  });
  section('altar', ['altar', 'props', 'darkest'], () => placeAltar(scene));
  section('guardians', ['golem', 'props'], () => placeGuardians(scene));
  section('wisps', [], () => placeWisps(scene));
  section('statues', ['statue', 'props'], () => placeStatues(scene));
  section('roulette', ['roulette'], () => placeRouletteSet(scene));
  section('pumpkins', ['pumpkin', 'roulette', 'cemetery', 'props', 'darkest'], () =>
    placePumpkins(scene),
  );
  section('arena', ['arena'], () => {
    const arena = cloneModel('arena');
    if (arena === null) return;
    arena.position.set(ROULETTE.x - 6, 0, ROULETTE.z - 4);
    arena.lookAt(ROULETTE.x + 6, 0, ROULETTE.z + 12);
    arena.scale.multiplyScalar(ARENA_SCALE);
    addToChunk(scene, arena);
    // hellish under-light
    addLightSource({
      x: ROULETTE.x - 6,
      y: 1.2,
      z: ROULETTE.z - 4,
      color: 0xff4a12,
      intensity: 10,
      distance: 14,
      kind: 'hellfire',
    });
  });
}

function section(name: string, needs: readonly ModelKey[], build: () => void): void {
  if (_built.has(name) || !needs.every(hasModel)) return;
  _built.add(name);
  _rand = mulberry32(SEED + name.length * 97); // stable per section, independent of load order
  build();
}

// ── Sections ───────────────────────────────────────────────────────────────

/** Re-use the cemetery kit's grave-ground PBR material, tiled across the floor. */
function texturedGround(ground: THREE.Mesh): void {
  const src = cloneProp('cemetery', 'Grave_Ground_1');
  let found: THREE.MeshStandardMaterial | null = null;
  src?.traverse((c) => {
    const m = c as THREE.Mesh;
    if (found === null && m.isMesh) found = m.material as THREE.MeshStandardMaterial;
  });
  if (found === null) return;
  const mat = (found as THREE.MeshStandardMaterial).clone();
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
    const tex = mat[key];
    if (tex === null) continue;
    const tiled = tex.clone();
    tiled.wrapS = THREE.RepeatWrapping;
    tiled.wrapT = THREE.RepeatWrapping;
    tiled.repeat.set(110, 110); // ~5 m tiles across the whole 560 m ground
    tiled.anisotropy = 8;
    tiled.needsUpdate = true;
    mat[key] = tiled;
  }
  mat.color.setHex(0x23262b); // dark, cold, damp earth — moonlight shouldn't read as snow
  ground.material = mat;
}

function placeGraves(scene: THREE.Scene): void {
  const blocked = SARCOPHAGI.map(([x, z]) => new THREE.Vector2(x, z));

  for (let z = 4.5; z >= -22; z -= ROW_SPACING) {
    for (let x = -20; x <= 20; x += COL_SPACING) {
      const jx = x + (rand() - 0.5) * 0.7;
      const jz = z + (rand() - 0.5) * 0.6;
      const dist = Math.hypot(jx, jz);
      if (Math.abs(jx) < AISLE_HALF_WIDTH + 0.6) continue;
      if (dist < CLEARING_RADIUS || dist > FENCE_RADIUS - 2.5) continue;
      if (blocked.some((b) => Math.hypot(b.x - jx, b.y - jz) < 2.6)) continue;
      if (CLEARINGS.some(([cx, cz, r]) => Math.hypot(cx - jx, cz - jz) < r)) continue;
      if (rand() < 0.12) continue; // gaps read as old, unkempt rows

      const yaw = (rand() - 0.5) * 0.25;
      const kind = pick(HEADSTONES);
      const size = 0.85 + rand() * 0.3;
      const stone = place(scene, kind, jx, jz, yaw, size);
      if (stone !== null) {
        // Old stones lean and sink.
        const sink = rand() * 0.08;
        stone.rotation.x = (rand() - 0.5) * 0.16;
        stone.rotation.z = (rand() - 0.5) * 0.12;
        stone.position.y = -sink;
        if (!NO_TOP.has(kind[1])) {
          propSize(kind[0], kind[1], _size);
          _graveTops.push({
            x: jx,
            z: jz,
            y: _size.y * size * (PROP_SCALE[kind[1]] ?? 1) - sink - 0.03,
            yaw,
          });
        }
      }
      if (rand() < 0.55) {
        // Mound on the side facing the player, so stone faces read.
        const mound = pick(MOUNDS);
        propSize(mound[0], mound[1], _size);
        const len = Math.max(_size.x, _size.z);
        place(
          scene,
          mound,
          jx,
          jz + len / 2 + 0.15,
          yaw + (_size.x > _size.z ? Math.PI / 2 : 0),
          0.9,
        );
      }
      if (rand() < 0.3) {
        place(
          scene,
          pick(DEBRIS),
          jx + (rand() - 0.5) * 1.6,
          jz + 0.6 + rand(),
          rand() * 6.28,
          0.7 + rand() * 0.6,
        );
      }
    }
  }

  // Sarcophagus plots with low iron fencing
  SARCOPHAGI.forEach(([x, z, yaw], i) => {
    place(
      scene,
      ['darkest', i % 2 === 0 ? 'sarcophagus_tip_B' : 'sarcophagus_tip_A'],
      x,
      z,
      yaw,
      1,
    );
    plotFence(scene, x, z, yaw, i % 2 === 0 ? 'Fence_LP' : 'fence_low');
  });

  // Set dressing near the player — the first things the lantern touches
  place(scene, ['props', 'cow_skeleton'], 4.8, -4.2, 0.6, 1);
  place(scene, ['props', 'skull'], -2.4, -3.4, 2.2, 1.3);
  place(scene, ['props', 'skull'], 1.8, -9.5, 0.4, 1);
  const coffin = place(scene, ['cemetery', 'Wooden_Coffin_With_a_Cross'], -7.4, -3.6, 0.5, 0.9);
  if (coffin !== null) coffin.rotation.x = -0.22; // propped against the tree
  place(scene, ['cemetery', 'Wooden_Coffin_Wooden_Coffin_'], 12.5, -14, -0.6, 0.9);

  // Exhumed: coffins dragged up and left lying beside their graves, bones spilling out
  const exhumed: ReadonlyArray<readonly [number, number, number]> = [
    [-4.6, -6.8, 1.2],
    [5.2, -12.6, -0.4],
    [-10.5, -11.5, 0.7],
    [15.5, -6.5, 2.1],
  ];
  exhumed.forEach(([x, z, yaw], i) => {
    const name = i % 2 === 0 ? 'Wooden_Coffin_Wooden_Coffin_' : 'Wooden_Coffin_With_a_Cross';
    const c = place(scene, ['cemetery', name], x, z, yaw, 0.85);
    if (c !== null) {
      c.rotation.x = -Math.PI / 2 + 0.06; // lying on its back, one end raised
      c.position.y = 0.32;
    }
    place(scene, ['props', 'skull'], x + 0.9, z + 0.5, rand() * 6, 1.1);
    place(scene, ['props', 'brick'], x - 0.8, z - 0.3, rand() * 6, 1.4);
  });

  // Bones near the lantern — the first thing it touches
  const bones: ReadonlyArray<readonly [number, number]> = [
    [-1.2, -4.4],
    [2.6, -3.9],
    [-3.1, -1.6],
    [3.4, 1.2],
    [-2.6, 2.1],
    [0.9, -6.2],
  ];
  for (const [x, z] of bones)
    place(scene, ['props', 'skull'], x, z, rand() * 6, 0.8 + rand() * 0.5);
  place(scene, ['props', 'cow_skeleton'], -12.5, -7.5, 2.4, 0.9);

  // Low stone walls along the aisle mouth
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      place(scene, ['props', 'stone_wall'], side * (AISLE_HALF_WIDTH + 0.5), -21 - i * 1.5, 0, 1);
    }
  }

  placeAisle(scene);
}

function plotFence(scene: THREE.Scene, cx: number, cz: number, yaw: number, piece: string): void {
  propSize('darkest', piece, _size);
  const scale = 0.42;
  const w = _size.x * scale;
  const half = [1.4, 2.0]; // half extents of the plot (x, z) before rotation
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const sides: Array<[number, number, number, number]> = [
    [0, -half[1]!, 0, half[0]! * 2],
    [0, half[1]!, 0, half[0]! * 2],
    [-half[0]!, 0, Math.PI / 2, half[1]! * 2],
    [half[0]!, 0, Math.PI / 2, half[1]! * 2],
  ];
  for (const [lx, lz, rot, length] of sides) {
    const count = Math.max(1, Math.round(length / w));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count - 0.5;
      const px = lx + (rot === 0 ? t * length : 0);
      const pz = lz + (rot === 0 ? 0 : t * length);
      const obj = place(
        scene,
        ['darkest', piece],
        cx + px * c + pz * s,
        cz - px * s + pz * c,
        yaw + rot,
        scale,
      );
      if (obj !== null) obj.scale.x = (length / count / _size.x) * 1.02;
    }
  }
}

function placeAisle(scene: THREE.Scene): void {
  propSize('props', 'paving', _size);
  const step = Math.max(0.5, Math.min(_size.x, _size.z) * 0.98);
  const across = Math.max(_size.x, _size.z) > _size.z ? Math.PI / 2 : 0;
  // From outside the main gate, past your post, on to the chapel
  for (let z = FENCE_RADIUS + 7; z > -FENCE_RADIUS - 1; z -= step) {
    const tile = place(
      scene,
      ['props', 'paving'],
      (rand() - 0.5) * 0.15,
      z,
      across + (rand() - 0.5) * 0.06,
      1,
    );
    if (tile !== null) tile.position.y = -0.02;
  }
}

function placeFence(scene: THREE.Scene): void {
  propSize('cemetery', 'Old_Fence', _size);
  const count = Math.round((2 * Math.PI * FENCE_RADIUS) / _size.x);
  const segment = (2 * Math.PI * FENCE_RADIUS) / count;

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    if (
      angleGap(a, Math.PI) < 0.27 || // main gate (built by intro.ts) behind you
      angleGap(a, 0) < 0.07 || // north gate to the chapel
      angleGap(a, SIDE_GATE_ANGLE) < 0.16 ||
      angleGap(a, -SIDE_GATE_ANGLE) < 0.16
    ) {
      continue;
    }
    const obj = place(
      scene,
      ['cemetery', 'Old_Fence'],
      Math.sin(a) * FENCE_RADIUS,
      -Math.cos(a) * FENCE_RADIUS,
      -a,
      0.75,
    );
    if (obj !== null) {
      obj.scale.x = (segment / _size.x) * 1.01;
      obj.rotation.z = (rand() - 0.5) * 0.05; // sagging, rusted
    }
  }

  // The fence is a wall: you leave the ring only through the north gate.
  for (let a = 0; a < Math.PI * 2; a += 0.05) {
    if (angleGap(a, 0) < 0.075 || angleGap(a, Math.PI) < 0.27) continue;
    addCollider(Math.sin(a) * FENCE_RADIUS, -Math.cos(a) * FENCE_RADIUS, 0.7);
  }

  // The north gate hangs open — the way north begins here
  place(scene, ['cemetery', 'Old_Cemetery_Gate_Open'], 0, -FENCE_RADIUS, 0, 0.8);
}

function placeTrees(scene: THREE.Scene): void {
  for (const [x, z] of TREE_SPOTS) {
    const tree = place(scene, ['tree', 'tree'], x, z, rand() * Math.PI * 2, 0.75 + rand() * 0.55);
    if (tree !== null) tree.rotation.z = (rand() - 0.5) * 0.14;
  }
  // The dead forest pressing in around the fence
  for (let i = 0; i < FOREST_TREES; i++) {
    const a = (i / FOREST_TREES) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    if (angleGap(a, 0) < 0.6) continue; // the way north (the route builds its own forest)
    if (angleGap(a, Math.PI) < 0.4) continue; // keep the road to the main gate clear
    const r = FOREST_MIN_R + rand() * (FOREST_MAX_R - FOREST_MIN_R);
    const tree = place(
      scene,
      ['tree', 'tree'],
      Math.sin(a) * r,
      -Math.cos(a) * r,
      rand() * Math.PI * 2,
      1.0 + rand() * 0.9,
    );
    if (tree !== null) tree.rotation.z = (rand() - 0.5) * 0.2;
  }
}

function placeLamps(scene: THREE.Scene): void {
  LAMP_SPOTS.forEach(([x, z], i) => {
    const lamp = place(scene, ['lamp', 'street_lamp'], x, z, rand() * Math.PI, 0.85);
    if (lamp === null) return;
    if (i === DEAD_LAMP) {
      lamp.rotation.z = 0.22; // knocked askew, long dead
      return;
    }
    addLightSource({ x, y: 2.45, z, color: LAMP_LIGHT, intensity: 7, distance: 9, kind: 'lamp' });
  });
}

/** The sacrificial altar at the very end of the way: blood light, a ring of skulls. */
function placeAltar(scene: THREE.Scene): void {
  const AX = ALTAR.x;
  const ALTAR_Z = ALTAR.z;
  placeSetPiece(scene, 'altar', AX, ALTAR_Z, 0, null, 1.2);
  const ring = 9;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2;
    place(
      scene,
      ['props', 'skull'],
      AX + Math.sin(a) * 2.1,
      ALTAR_Z - Math.cos(a) * 2.1,
      -a + Math.PI,
      1.1,
    );
  }
  for (const side of [-1, 1]) {
    place(scene, ['darkest', 'stone_bar'], AX + side * 1.6, ALTAR_Z + 1.2, 0, 1.3);
    place(scene, ['darkest', 'sarcophagus_tip_A'], AX + side * 4.2, ALTAR_Z - 0.5, 0, 1);
  }
  addLightSource({
    x: AX,
    y: 1.9,
    z: ALTAR_Z,
    color: 0xc4111c,
    intensity: 9,
    distance: 12,
    kind: 'heartbeat',
  });
}

/** Two golems standing as statues at the chapel steps — dormant, eyeless… for now. */
function placeGuardians(scene: THREE.Scene): void {
  for (const side of [-1, 1]) {
    const x = CHAPEL.x - 7 + side * 3.6;
    const z = CHAPEL.z + 8;
    place(scene, ['props', 'stone_wall'], x, z, Math.PI / 2, 1.2); // plinth
    const golem = cloneModel('golem');
    if (golem === null) continue;
    golem.position.set(x, 0.95, z);
    golem.lookAt(0, 0.95, -30);
    golem.scale.multiplyScalar(1.15);
    addToChunk(scene, golem);
  }
}

/** Will-o'-wisps: small cold-green lights bobbing over the graves. */
function placeWisps(scene: THREE.Scene): void {
  const orbGeo = new THREE.SphereGeometry(0.07, 10, 10);
  const orbMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(WISP_COLOR).multiplyScalar(4),
    fog: false,
  });
  WISP_SPOTS.forEach(([x, z], i) => {
    const orb = new THREE.Mesh(orbGeo, orbMat);
    orb.position.set(x, 1, z);
    addToChunk(scene, orb);
    const light = addLightSource({
      x,
      y: 1,
      z,
      color: WISP_COLOR,
      intensity: 2.2,
      distance: 5,
      kind: 'wisp',
    });
    _layout.wisps.push({ orb, light, x, z, phase: i * 1.7 });
  });
}

/** Weeping statues on plinths along the path and among the graves. */
function placeStatues(scene: THREE.Scene): void {
  STATUE_SPOTS.forEach(([x, z, yaw], i) => {
    const plinth = place(scene, ['props', 'stone_wall'], x, z, yaw + Math.PI / 2, 0.9);
    const lift = plinth === null ? 0 : 0.72;
    const statue = cloneModel('statue');
    if (statue === null) return;
    statue.position.set(x, lift, z);
    statue.rotation.y = yaw;
    statue.rotation.z = i % 3 === 2 ? 0.06 : 0; // one or two have started to lean
    addToChunk(scene, statue);
    addCollider(x, z, 0.7);
  });
}

/** Devil statues, broken tombs, crypt yards, spiders and candles from the diorama. */
function placeRouletteSet(scene: THREE.Scene): void {
  for (const [x, z, yaw] of DEVIL_SPOTS) {
    place(scene, ['roulette', 'devil_statue'], x, z, yaw, 0.62);
    place(scene, ['roulette', 'candles'], x + 0.5, z + 2.2, yaw, 0.28);
  }

  // Broken tombs split open among the graves
  place(scene, ['roulette', 'broken_tomb_c'], -6, -15, 0.3, 0.45);
  place(scene, ['roulette', 'broken_tomb_d'], 6.5, -21.5, -0.5, 0.5);

  // Crypt yards beyond the fence
  for (const [name, x, z] of CRYPT_YARDS) {
    place(scene, ['roulette', name], x, z, rand() * Math.PI * 2, 0.55);
  }

  // Upright coffins flank the chapel; one lies open by the altar
  for (const side of [-1, 1]) {
    const cx = CHAPEL.x - 6 + side * 4;
    place(scene, ['roulette', 'dracula_coffin'], cx, CHAPEL.z + 5, side * -0.3, 0.42);
  }
  place(scene, ['roulette', 'open_coffin'], ALTAR.x - 2.6, ALTAR.z + 1.4, 0.4, 0.75);
  place(scene, ['roulette', 'candles'], ALTAR.x, ALTAR.z + 0.2, 0, 0.22);

  // Spiders on the stones, the path and the sarcophagi
  const spiders: ReadonlyArray<readonly [number, number]> = [
    [-1.6, -5.2],
    [2.2, -7.6],
    [-6.4, -8.1],
    [7.4, -11.2],
    [-4.8, -3.1],
    [11.6, -5.2],
    [-11, -15.2],
    [0.6, -13.4],
    [4.1, -2.8],
    [-8.8, -2.2],
  ];
  for (const [x, z] of spiders) {
    place(scene, ['roulette', 'spider'], x, z, rand() * Math.PI * 2, 0.5 + rand() * 0.5);
  }
}

/** Jack-o'-lanterns grinning from the graves, a few lit from inside. */
function placePumpkins(scene: THREE.Scene): void {
  const spots: ReadonlyArray<readonly [number, number]> = [
    [-1.9, -3.6],
    [2.0, -4.8],
    [-2.1, -9.6],
    [2.0, -11.8],
    [-2.0, -18.2],
    [2.1, -22.5],
    [-5.6, -5.9],
    [6.2, -6.8],
    [-9.4, -9.2],
    [9.8, -10.6],
    [-12.4, -4.8],
    [12.8, -2.1],
    [ALTAR.x + 1.3, ALTAR.z + 2.4],
    [ALTAR.x - 1.3, ALTAR.z + 2.4],
    [-2.3, FENCE_RADIUS + 2.2], // flanking the main gate, outside — the first thing you see
    [2.3, FENCE_RADIUS + 2.2],
    [16.2, -4.4],
  ];
  spots.forEach(([x, z], i) => {
    const p = cloneModel('pumpkin');
    if (p === null) return;
    p.position.set(x, 0, z);
    p.lookAt(0, 0, 0); // grinning at you
    p.rotation.y += (rand() - 0.5) * 0.6;
    p.scale.multiplyScalar(0.8 + rand() * 0.6);
    addToChunk(scene, p);
    if (i < 4 || i === 14 || i === 15) {
      addLightSource({
        x,
        y: 0.35,
        z,
        color: 0xff7a1a,
        intensity: 1.6,
        distance: 3.2,
        kind: 'candle',
      });
    }
  });

  // Jack-o'-lanterns set on top of the headstones, grinning down the rows
  for (let i = 0; i < _graveTops.length; i++) {
    const top = _graveTops[i];
    if (top === undefined || rand() > 0.3) continue;
    const p = cloneModel('pumpkin');
    if (p === null) break;
    p.position.set(top.x, top.y, top.z);
    p.lookAt(0, top.y, 0);
    p.rotation.y += (rand() - 0.5) * 0.8;
    p.scale.multiplyScalar(0.7 + rand() * 0.35);
    addToChunk(scene, p);
  }

  // A few huge rotting pumpkins
  for (const [x, z] of [
    [-7.2, -2.4],
    [8.6, -16.4],
    [-3.4, -21.5],
  ] as const) {
    place(scene, ['roulette', 'big_pumpkin'], x, z, rand() * 6, 1);
  }
}

/** Called every frame by the scene: lamps gutter, the altar pulses, wisps drift. */
export function animateLayout(t: number): void {
  for (const w of _layout.wisps) {
    const x = w.x + Math.sin(t * 0.37 + w.phase) * 1.4;
    const z = w.z + Math.cos(t * 0.29 + w.phase * 1.3) * 1.1;
    const y = 0.9 + Math.sin(t * 1.1 + w.phase) * 0.35;
    w.orb.position.set(x, y, z);
    w.light.x = x;
    w.light.y = y;
    w.light.z = z;
  }
}

const _wispGeo = new THREE.SphereGeometry(0.07, 10, 10);
const _wispMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color(0x5dffb0).multiplyScalar(4),
  fog: false,
});

/** Register a wisp somewhere along the way (used by the route builder). */
export function addWisp(scene: THREE.Scene, x: number, z: number): void {
  const orb = new THREE.Mesh(_wispGeo, _wispMat);
  orb.position.set(x, 1, z);
  addToChunk(scene, orb);
  const light = addLightSource({
    x,
    y: 1,
    z,
    color: WISP_COLOR,
    intensity: 2.2,
    distance: 5,
    kind: 'wisp',
  });
  _layout.wisps.push({ orb, light, x, z, phase: Math.random() * 10 });
}

/** A single big model. Faces `face` when yaw is null. Solid within `solidRadius`. */
export function placeSetPiece(
  scene: THREE.Scene,
  key: 'chapel' | 'entrance' | 'altar' | 'statue' | 'pumpkin',
  x: number,
  z: number,
  yaw: number | null,
  face: Point | null,
  solidRadius: number,
): THREE.Object3D | null {
  const obj = cloneModel(key);
  if (obj === null) return null;
  obj.position.set(x, 0, z);
  if (yaw === null && face !== null) obj.lookAt(face.x, 0, face.z);
  else obj.rotation.y = yaw ?? 0;
  addToChunk(scene, obj);
  if (solidRadius > 0) addCollider(x, z, solidRadius);
  return obj;
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** Things you can walk over or through: no collider. */
const NOT_SOLID = new Set([
  'grave_mound',
  'Graund_grave',
  'Grave_Ground_1',
  'Grave_Ground_2',
  'paving',
  'skull',
  'brick',
  'rock',
  'spider',
  'candles',
  'big_pumpkin',
  'cow_skeleton',
  'Old_Fence',
  'Fence_LP',
  'fence_low',
  'Old_Cemetery_Gate_Open',
  'open_coffin',
]);
/** Thin props whose bounding box overstates their solid footprint (radius before scale). */
const SOLID_RADIUS: Readonly<Record<string, number>> = {
  tree: 0.55,
  street_lamp: 0.25,
  stone_bar: 0.2,
};

/** Place one kit prop in the world: chunked for culling, and solid unless walk-over. */
export function place(
  scene: THREE.Scene,
  [kit, name]: Prop,
  x: number,
  z: number,
  yaw: number,
  scale: number,
): THREE.Object3D | null {
  const obj = cloneProp(kit, name);
  if (obj === null) return null;
  const k = scale * (PROP_SCALE[name] ?? 1);
  obj.position.set(x, 0, z);
  obj.rotation.y = yaw;
  obj.scale.setScalar(k);
  addToChunk(scene, obj);
  if (!NOT_SOLID.has(name)) {
    const fixed = SOLID_RADIUS[name];
    if (fixed !== undefined) {
      addCollider(x, z, fixed * k);
    } else {
      propSize(kit, name, _size);
      addCollider(x, z, Math.min(1.8, (Math.max(_size.x, _size.z) * k) / 2) * 0.8);
    }
  }
  return obj;
}

export function pick<T>(list: readonly T[]): T {
  const item = list[Math.floor(rand() * list.length)];
  if (item === undefined) throw new Error('pick() on empty list');
  return item;
}

export function rand(): number {
  return _rand();
}

/** Small, fast seeded PRNG so the graveyard is identical every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}
