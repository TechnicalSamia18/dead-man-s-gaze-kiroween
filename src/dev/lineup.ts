/**
 * src/dev/lineup.ts — dev only (?lineup)
 * A line-up for checking creatures exactly as the game shows them: real ghoul
 * visuals (with their glowing eyes and loop animations) in a row 5 m away, and
 * the ghost and Warden models behind them. Used to check facing and eyes.
 */

import * as THREE from 'three';
import { cloneModel, hasModel } from '../render/models';
import type { CreatureKey } from '../render/models';
import type { GameState } from '../game/stateMachine';
import type { GhoulArchetype, GhoulState } from '../game/ghoulAI';
import { getScene } from '../render/graveyardScene';

/** id parity picks the body: odd → golem, even → stalker (see ghoulVisuals). */
const GHOULS: ReadonlyArray<readonly [string, GhoulArchetype, number]> = [
  ['line_1', 'WEEPING_STONE', -0.5], // golem
  ['line_2', 'WEEPING_STONE', -0.17], // stalker
  ['line_3', 'WHISPER_HOUND', 0.17], // spider-hound
  ['line_4', 'HOLLOW_DECOY', 0.5], // stalker
];
const BACK_ROW: readonly CreatureKey[] = ['ghost', 'warden'];

export function lineupState(state: GameState): GameState {
  const ghouls: GhoulState[] = GHOULS.map(([id, archetype, angle]) => ({
    id,
    archetype,
    distance: 5,
    angleFromPlayer: angle,
    isSignalBearer: false,
    stunnedUntil: 0,
    silenced: false,
    silencedUntil: 0,
  }));
  return { ...state, ghouls, headYaw: 0 };
}

let _built = false;

export function updateLineup(): void {
  const scene = getScene();
  if (scene === null || _built || !BACK_ROW.every(hasModel)) return;
  _built = true;
  BACK_ROW.forEach((key, i) => {
    const body = cloneModel(key);
    if (body === null) return;
    body.position.set(i === 0 ? -2.2 : 2.2, 0, -9);
    body.lookAt(body.position.x, 0, 0);
    scene.add(body);
  });
  const light = new THREE.PointLight(0xffffff, 35, 16, 1.5);
  light.position.set(0, 3, -2.5);
  scene.add(light);
}
