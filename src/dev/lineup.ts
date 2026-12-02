/**
 * src/dev/lineup.ts — dev only (?lineup)
 * A line-up for checking creatures exactly as the game shows them: every kind
 * as a real ghoul visual (with its eyes, pose and animation), in two rows in
 * front of you, and the Warden model behind them. Used to check size, facing
 * and eyes. REVEAL is held on so the Shade is visible.
 * Combine with ?lineup&at=x,z,heading to walk up close to one of them.
 */

import * as THREE from 'three';
import { cloneModel, hasModel } from '../render/models';
import type { GameState } from '../game/stateMachine';
import type { GhoulArchetype, GhoulState } from '../game/ghoulAI';
import { makeGhoul } from '../game/ghoulAI';
import { dropsGem, makeGem } from '../game/gems';
import { getScene } from '../render/graveyardScene';

const ROWS: ReadonlyArray<readonly [GhoulArchetype, number, number]> = [
  // archetype, x, z
  ['WEEPING_STONE', -6, -6],
  ['CRAWLER', -3, -6],
  ['WHISPER_HOUND', 0, -6],
  ['WAILING_GHOST', 3, -6],
  ['HOLLOW_DECOY', 6, -6],
  ['POCONG', -8, -12],
  ['SHADE', -4, -12],
  ['MOURNER', 0, -12],
  ['HOWLER', 4, -12],
  ['BRUTE', 8, -12],
];

export function lineupState(state: GameState): GameState {
  // ?lineup=HOWLER shows only that creature, alone, 4.5 m in front of you.
  const only = new URLSearchParams(location.search).get('lineup')?.toUpperCase() ?? '';
  const single = ROWS.find(([kind]) => kind === only);
  const rows = single === undefined ? ROWS : [[single[0], 0, -4.5] as const];
  const ghouls: GhoulState[] = rows.map(([kind, x, z]) => ({
    ...makeGhoul(kind, { x, z }),
    awake: true,
  }));
  const shown = { revealUntil: Number.MAX_SAFE_INTEGER, shadeExposedUntil: Number.MAX_SAFE_INTEGER };
  if (single !== undefined) return { ...state, ghouls, headYaw: 0, ...shown };
  // One gemstone of every colour, lying in a row just ahead of you.
  const now = Date.now();
  const looseGems = ROWS.filter(([kind]) => dropsGem(kind)).map(([kind], i) =>
    makeGem(kind, { x: -4 + i, z: -3 }, now),
  );
  return { ...state, ghouls, looseGems, headYaw: 0, ...shown };
}

let _built = false;

export function updateLineup(): void {
  const scene = getScene();
  if (scene === null || _built || !hasModel('warden')) return;
  _built = true;
  const body = cloneModel('warden');
  if (body !== null) {
    body.position.set(0, 0, -18);
    body.lookAt(0, 0, 0);
    scene.add(body);
  }
  const light = new THREE.PointLight(0xffffff, 35, 20, 1.5);
  light.position.set(0, 3, -5);
  scene.add(light);
}
