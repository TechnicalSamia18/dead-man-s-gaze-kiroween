/**
 * src/render/worldChunks.ts
 * The graveyard is far too big to draw all at once. Every placed prop goes into
 * a 32 m square chunk; chunks beyond the fog are hidden. Cheap: one visibility
 * flip per chunk, re-evaluated only when you cross into a new chunk.
 */

import * as THREE from 'three';

const CHUNK = 32;
/** Chunks whose centre is farther than this are not drawn (the fog hides them anyway). */
const VIEW_DISTANCE = 80;

const _chunks = new Map<string, { group: THREE.Group; cx: number; cz: number }>();
let _lastKey = '';

function keyOf(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Add a world object to the chunk that contains its position. */
export function addToChunk(scene: THREE.Scene, obj: THREE.Object3D): void {
  const cx = Math.floor(obj.position.x / CHUNK);
  const cz = Math.floor(obj.position.z / CHUNK);
  const key = keyOf(cx, cz);
  let chunk = _chunks.get(key);
  if (chunk === undefined) {
    const group = new THREE.Group();
    group.name = `chunk ${key}`;
    scene.add(group);
    chunk = { group, cx, cz };
    _chunks.set(key, chunk);
    _lastKey = ''; // force a visibility pass to include the new chunk
  }
  chunk.group.add(obj);
}

/** Show only the chunks near the player. Call every frame; it does real work rarely. */
export function updateChunks(px: number, pz: number): void {
  const key = keyOf(Math.floor(px / CHUNK), Math.floor(pz / CHUNK));
  if (key === _lastKey) return;
  _lastKey = key;
  for (const c of _chunks.values()) {
    const dx = (c.cx + 0.5) * CHUNK - px;
    const dz = (c.cz + 0.5) * CHUNK - pz;
    c.group.visible = Math.hypot(dx, dz) <= VIEW_DISTANCE;
  }
}
