/**
 * src/render/graveyardRoute.ts
 * The long way north: from the ring's north gate past the broken chapel, the
 * Devil's Roulette, the dead wood and the crypt yards, to the altar.
 *
 * A paved way winds along the centre line from world.ts; dense dead forest walls
 * it in; graves crowd both sides; lamps gutter (some long dead) and each zone
 * gets its own dressing. Every prop is solid unless you could step over it.
 */

import * as THREE from 'three';
import { hasModel, cloneModel, propSize } from './models';
import type { ModelKey } from './models';
import { addToChunk } from './worldChunks';
import { addLightSource } from './lightPool';
import {
  place,
  placeSetPiece,
  pick,
  rand,
  addWisp,
  HEADSTONES,
  MOUNDS,
  DEBRIS,
  CHAPEL,
} from './graveyardLayout';
import type { Prop } from './graveyardLayout';
import {
  PATH,
  PATH_HALF_WIDTH,
  ZONES,
  ALTAR,
  ALTAR_ARENA_RADIUS,
  addCollider,
} from '../game/world';
import type { Point, ZoneId } from '../game/world';

const LAMP_LIGHT = 0xffa95c;
const _size = new THREE.Vector3();
const _built = new Set<string>();

// ── Sampling the way ──────────────────────────────────────────────────────

interface Sample {
  readonly x: number;
  readonly z: number;
  /** Direction of travel (heading convention: 0 = north). */
  readonly dir: number;
}

const _lengths: number[] = [];
let _total = 0;
for (let i = 0; i + 1 < PATH.length; i++) {
  const a = PATH[i];
  const b = PATH[i + 1];
  const len = a !== undefined && b !== undefined ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
  _lengths.push(len);
  _total += len;
}

/** The point `s` metres along the way, and which way the way runs there. */
function along(s: number): Sample {
  let left = Math.max(0, Math.min(_total, s));
  for (let i = 0; i < _lengths.length; i++) {
    const len = _lengths[i] ?? 0;
    const a = PATH[i];
    const b = PATH[i + 1];
    if (a === undefined || b === undefined) continue;
    if (left <= len || i === _lengths.length - 1) {
      const t = len > 0 ? left / len : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        dir: Math.atan2(b.x - a.x, -(b.z - a.z)),
      };
    }
    left -= len;
  }
  return { x: 0, z: 0, dir: 0 };
}

/** Offset sideways from the way: +lateral is to the right of travel. */
function beside(p: Sample, lateral: number): Point {
  return { x: p.x + Math.cos(p.dir) * lateral, z: p.z + Math.sin(p.dir) * lateral };
}

/** rotation.y that turns a prop's front (+Z) toward a point. */
function facing(from: Point, to: Point): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

const SET_PIECE_CLEARINGS: ReadonlyArray<readonly [Point, number]> = [
  [CHAPEL, 9],
  [{ x: -36, z: -94 }, 9], // the Devil's Roulette arena
  [ALTAR, ALTAR_ARENA_RADIUS + 3],
];
function inClearing(p: Point): boolean {
  return SET_PIECE_CLEARINGS.some(([c, r]) => Math.hypot(p.x - c.x, p.z - c.z) < r);
}

function zoneCenter(id: ZoneId): Point {
  return ZONES.find((z) => z.id === id)?.center ?? { x: 0, z: 0 };
}

// ── Building ──────────────────────────────────────────────────────────────

/** Call whenever a model finishes loading: each part is built once its kits are in. */
export function buildRouteSections(scene: THREE.Scene): void {
  part('paving', ['props'], () => paveTheWay(scene));
  part('forest', ['tree'], () => plantForest(scene));
  part('graves', ['cemetery', 'props', 'darkest'], () => lineWithGraves(scene));
  part('lamps', ['lamp'], () => lampTheWay(scene));
  part('dressing', ['statue', 'darkest', 'roulette', 'cemetery', 'pumpkin', 'props'], () =>
    dressTheWay(scene),
  );
  part('wisps', [], () => scatterWisps(scene));
  part('roulette', ['roulette', 'statue', 'pumpkin'], () => dressRoulette(scene));
  part('wood', ['props', 'roulette', 'cemetery'], () => dressDeadWood(scene));
  part('crypts', ['darkest', 'roulette', 'statue', 'cemetery'], () => dressCrypts(scene));
  part('altar', ['statue', 'darkest', 'pumpkin', 'tree'], () => dressAltar(scene));
}

function part(name: string, needs: readonly ModelKey[], build: () => void): void {
  if (_built.has(name) || !needs.every(hasModel)) return;
  _built.add(name);
  build();
}

function paveTheWay(scene: THREE.Scene): void {
  propSize('props', 'paving', _size);
  const step = Math.max(0.6, Math.min(_size.x, _size.z) * 0.98);
  for (let s = 2; s < _total - 4; s += step) {
    const p = along(s);
    const wobble = (rand() - 0.5) * 0.2;
    const tile = place(
      scene,
      ['props', 'paving'],
      p.x + wobble,
      p.z,
      -p.dir + (rand() - 0.5) * 0.08,
      1,
    );
    if (tile !== null) tile.position.y = -0.02;
  }
}

/** Dead forest walls the way in on both sides — two ranks deep — and leans into it. */
function plantForest(scene: THREE.Scene): void {
  for (let s = 0; s < _total; s += 3.6) {
    const p = along(s);
    for (const side of [-1, 1]) {
      // Front rank right at the edge of the way, back rank behind it
      for (const [from, spread] of [
        [PATH_HALF_WIDTH - 1, 3],
        [PATH_HALF_WIDTH + 3, 8],
      ] as const) {
        if (rand() < 0.25) continue;
        const at = beside(p, side * (from + rand() * spread));
        if (inClearing(at)) continue;
        const tree = place(scene, ['tree', 'tree'], at.x, at.z, rand() * 6.28, 0.9 + rand() * 0.9);
        if (tree !== null) tree.rotation.z = (rand() - 0.5) * 0.24;
      }
    }
    // Trees inside the way itself — things to hide behind, things to hide behind *you*.
    if (rand() < 0.4) {
      const at = beside(p, (rand() < 0.5 ? -1 : 1) * (4.5 + rand() * 8));
      if (!inClearing(at))
        place(scene, ['tree', 'tree'], at.x, at.z, rand() * 6.28, 0.7 + rand() * 0.6);
    }
  }
}

/** Graves crowd both sides of the way in two uneven rows, facing it. */
function lineWithGraves(scene: THREE.Scene): void {
  for (let s = 3; s < _total - 6; s += 1.7) {
    const p = along(s);
    for (const side of [-1, 1]) {
      for (const [from, spread] of [
        [2.8, 3.2],
        [6.8, 5.5],
      ] as const) {
        if (rand() < 0.22) continue;
        const at = beside(p, side * (from + rand() * spread));
        if (inClearing(at)) continue;
        const kind = pick(HEADSTONES);
        const stone = place(
          scene,
          kind,
          at.x,
          at.z,
          facing(at, p) + (rand() - 0.5) * 0.5,
          0.85 + rand() * 0.35,
        );
        if (stone !== null) {
          stone.rotation.x = (rand() - 0.5) * 0.2;
          stone.rotation.z = (rand() - 0.5) * 0.16;
          stone.position.y = -rand() * 0.12;
        }
        if (rand() < 0.4) {
          const toward = facing(at, p);
          const m = { x: at.x + Math.sin(toward) * 1.3, z: at.z + Math.cos(toward) * 1.3 };
          place(scene, pick(MOUNDS), m.x, m.z, toward, 0.9);
        }
        if (rand() < 0.25) {
          place(scene, pick(DEBRIS), at.x + rand() - 0.5, at.z + rand() - 0.5, rand() * 6, 1);
        }
      }
    }
  }
}

/** Every few metres something that stops you: a statue, a sarcophagus, an open coffin… */
function dressTheWay(scene: THREE.Scene): void {
  for (let s = 10; s < _total - 12; s += 5.5) {
    const p = along(s);
    const side = rand() < 0.5 ? -1 : 1;
    const at = beside(p, side * (4 + rand() * 8));
    if (inClearing(at)) continue;
    const roll = rand();
    const face = facing(at, p);
    if (roll < 0.16) {
      placeSetPiece(scene, 'statue', at.x, at.z, null, p, 0.7);
    } else if (roll < 0.3) {
      place(
        scene,
        ['darkest', rand() < 0.5 ? 'sarcophagus_tip_A' : 'sarcophagus_tip_B'],
        at.x,
        at.z,
        face + Math.PI / 2,
        1,
      );
    } else if (roll < 0.4) {
      place(
        scene,
        ['roulette', rand() < 0.5 ? 'broken_tomb_c' : 'broken_tomb_d'],
        at.x,
        at.z,
        face,
        0.45,
      );
    } else if (roll < 0.5) {
      const c = place(
        scene,
        ['cemetery', rand() < 0.5 ? 'Wooden_Coffin_Wooden_Coffin_' : 'Wooden_Coffin_With_a_Cross'],
        at.x,
        at.z,
        face,
        0.85,
      );
      if (c !== null && rand() < 0.6) {
        c.rotation.x = -Math.PI / 2 + 0.06; // dragged up, lying open on the ground
        c.position.y = 0.32;
      }
    } else if (roll < 0.58) {
      place(scene, ['roulette', 'dracula_coffin'], at.x, at.z, face, 0.42);
    } else if (roll < 0.7) {
      const pumpkin = cloneModel('pumpkin');
      if (pumpkin !== null) {
        pumpkin.position.set(at.x, 0, at.z);
        pumpkin.rotation.y = face;
        pumpkin.scale.multiplyScalar(0.8 + rand() * 0.6);
        addToChunk(scene, pumpkin);
        if (rand() < 0.4) {
          addLightSource({
            x: at.x,
            y: 0.35,
            z: at.z,
            color: 0xff7a1a,
            intensity: 1.6,
            distance: 3.5,
            kind: 'candle',
          });
        }
      }
    } else if (roll < 0.8) {
      place(scene, ['roulette', 'spider'], at.x, at.z, rand() * 6, 0.8 + rand() * 0.6);
      place(scene, ['props', 'skull'], at.x + 0.6, at.z + 0.4, rand() * 6, 1.2);
    } else {
      place(scene, ['props', 'stone_wall'], at.x, at.z, face + Math.PI / 2, 1);
      place(
        scene,
        ['props', 'stone_wall'],
        at.x + Math.cos(face) * 1.5,
        at.z - Math.sin(face) * 1.5,
        face + Math.PI / 2,
        1,
      );
    }
  }
}

/** Lamps gutter along the way — and some died long ago. */
function lampTheWay(scene: THREE.Scene): void {
  let i = 0;
  for (let s = 8; s < _total - 10; s += 21) {
    const p = along(s);
    const at = beside(p, (i % 2 === 0 ? 1 : -1) * 2.8);
    i++;
    const lamp = place(scene, ['lamp', 'street_lamp'], at.x, at.z, rand() * Math.PI, 0.85);
    if (lamp === null) continue;
    if (i % 3 === 0) {
      lamp.rotation.z = 0.2; // dead, knocked askew: a long dark stretch
      continue;
    }
    addLightSource({
      x: at.x,
      y: 2.45,
      z: at.z,
      color: LAMP_LIGHT,
      intensity: 7,
      distance: 10,
      kind: 'lamp',
    });
  }
}

function scatterWisps(scene: THREE.Scene): void {
  for (const s of [40, 75, 112, 138, 160, 190]) {
    const at = beside(along(s), (rand() - 0.5) * 18);
    addWisp(scene, at.x, at.z);
  }
}

/** The Devil's Roulette: a horned idol, candles, rotting pumpkins, statues watching. */
function dressRoulette(scene: THREE.Scene): void {
  const c = zoneCenter('ROULETTE');
  place(scene, ['roulette', 'devil_statue'], c.x + 9, c.z - 6, -2.2, 0.62);
  place(scene, ['roulette', 'candles'], c.x + 8, c.z - 3, 0, 0.3);
  addLightSource({
    x: c.x + 8,
    y: 0.6,
    z: c.z - 3,
    color: 0xff9440,
    intensity: 3,
    distance: 6,
    kind: 'candle',
  });
  for (const [dx, dz] of [
    [6, 8],
    [-4, 10],
    [12, 2],
  ] as const) {
    place(scene, ['roulette', 'big_pumpkin'], c.x + dx, c.z + dz, rand() * 6, 1);
  }
  for (const [dx, dz] of [
    [10, 10],
    [-10, 8],
  ] as const) {
    const at = { x: c.x + dx, z: c.z + dz };
    placeSetPiece(scene, 'statue', at.x, at.z, null, c, 0.7);
  }
}

/** The Dead Wood: crowded trees, bones in the roots, spiders, a coffin dragged up. */
function dressDeadWood(scene: THREE.Scene): void {
  const c = zoneCenter('FOREST');
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const r = 5 + rand() * 18;
    const at = { x: c.x + Math.sin(a) * r, z: c.z - Math.cos(a) * r };
    if (rand() < 0.5) place(scene, pick(DEBRIS), at.x, at.z, rand() * 6, 1.2);
    else place(scene, ['roulette', 'spider'], at.x, at.z, rand() * 6, 0.6 + rand() * 0.6);
  }
  place(scene, ['props', 'cow_skeleton'], c.x + 5, c.z + 3, 1.1, 0.8);
  const coffin = place(
    scene,
    ['cemetery', 'Wooden_Coffin_With_a_Cross'],
    c.x - 7,
    c.z - 2,
    0.6,
    0.85,
  );
  if (coffin !== null) {
    coffin.rotation.x = -Math.PI / 2 + 0.06;
    coffin.position.y = 0.32;
  }
}

/** The Crypt Yards: sarcophagi, upright coffins, statues, broken tombs. */
function dressCrypts(scene: THREE.Scene): void {
  const c = zoneCenter('CRYPTS');
  const sarcophagi: ReadonlyArray<readonly [number, number, number]> = [
    [-5, -8, 0.2],
    [6, -10, -0.3],
    [-8, 5, 1.4],
    [4, 9, 0.1],
  ];
  sarcophagi.forEach(([dx, dz, yaw], i) => {
    place(
      scene,
      ['darkest', i % 2 === 0 ? 'sarcophagus_tip_B' : 'sarcophagus_tip_A'],
      c.x + dx,
      c.z + dz,
      yaw,
      1,
    );
  });
  for (const side of [-1, 1]) {
    place(scene, ['roulette', 'dracula_coffin'], c.x + side * 11, c.z - 2, side * 0.4, 0.42);
    placeSetPiece(scene, 'statue', c.x + side * 6, c.z + 2, null, { x: c.x, z: c.z + 20 }, 0.7);
  }
  place(scene, ['roulette', 'broken_tomb_c'], c.x + 2, c.z - 2, 0.7, 0.5);
  place(scene, ['roulette', 'broken_tomb_d'], c.x - 3, c.z + 3, -0.4, 0.5);
}

/**
 * The Altar clearing: a ring of statues facing the stone, dead trees leaning in,
 * pumpkins guttering. The stones that seal it rise later (see altarTrap.ts).
 */
function dressAltar(scene: THREE.Scene): void {
  const ring = 7;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2 + 0.3;
    const r = ALTAR_ARENA_RADIUS + 2.5;
    const at = { x: ALTAR.x + Math.sin(a) * r, z: ALTAR.z - Math.cos(a) * r };
    // Leave the way in open.
    if (Math.abs(Math.sin(a)) < 0.35 && Math.cos(a) < 0) continue;
    if (i % 2 === 0) placeSetPiece(scene, 'statue', at.x, at.z, null, ALTAR, 0.7);
    else place(scene, ['tree', 'tree'], at.x, at.z, rand() * 6, 1.3 + rand() * 0.6);
  }
  for (const [dx, dz] of [
    [-3, 5],
    [3, 5],
    [-6, -2],
    [6, -2],
  ] as const) {
    const p = cloneModel('pumpkin');
    if (p === null) continue;
    p.position.set(ALTAR.x + dx, 0, ALTAR.z + dz);
    p.lookAt(ALTAR.x, 0, ALTAR.z + 10);
    addToChunk(scene, p);
    addCollider(ALTAR.x + dx, ALTAR.z + dz, 0.3);
  }
}
