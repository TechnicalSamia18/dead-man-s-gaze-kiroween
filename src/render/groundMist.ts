/**
 * src/render/groundMist.ts
 * Fog that hugs the ground: stacked horizontal sheets of drifting mist, thickest
 * at ankle height and thinning upward, so headstones, trees and creatures rise
 * out of it. A few low wisps add volume between the graves.
 *
 * Sheets fade out near the player (so the lantern circle stays readable) and
 * toward their outer edge (so there is never a visible rim). They turn slowly
 * at different speeds, which reads as mist rolling across the graveyard.
 */

import * as THREE from 'three';

const MIST_COLOR = 0x8a9ab0;
const SIGHT_COLOR = 0x7461e0;

// height (m), opacity, spin (rad/s)
const LAYERS: ReadonlyArray<readonly [number, number, number]> = [
  [0.05, 0.9, 0.004],
  [0.16, 0.8, -0.006],
  [0.3, 0.65, 0.008],
  [0.48, 0.45, -0.005],
  [0.72, 0.28, 0.003],
  [1.0, 0.14, -0.004],
];
const SHEET_RADIUS = 34;
const WISP_COUNT = 110;

interface Sheet {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  readonly opacity: number;
  readonly spin: number;
}

interface Wisp {
  readonly sprite: THREE.Sprite;
  readonly angle: number;
  readonly radius: number;
  readonly phase: number;
}

const _sheets: Sheet[] = [];
const _wisps: Wisp[] = [];
let _wispMat: THREE.SpriteMaterial | null = null;

export function initGroundMist(scene: THREE.Scene): void {
  const geo = new THREE.CircleGeometry(SHEET_RADIUS, 48);
  geo.rotateX(-Math.PI / 2);

  LAYERS.forEach(([y, opacity, spin], i) => {
    const mat = new THREE.MeshBasicMaterial({
      map: paintSheet(512, i),
      color: MIST_COLOR,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.rotation.y = i * 1.3;
    mesh.renderOrder = 3;
    scene.add(mesh);
    _sheets.push({ mesh, mat, opacity, spin });
  });

  // Low wisps between the graves for depth — short and wide, never wall-like.
  _wispMat = new THREE.SpriteMaterial({
    map: paintWisp(256),
    color: MIST_COLOR,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    fog: true,
  });
  for (let i = 0; i < WISP_COUNT; i++) {
    const sprite = new THREE.Sprite(_wispMat);
    const w = 3 + Math.random() * 4;
    sprite.scale.set(w, w * 0.2, 1);
    sprite.renderOrder = 4;
    scene.add(sprite);
    _wisps.push({
      sprite,
      angle: (Math.random() - 0.5) * Math.PI * 1.8,
      radius: 5.5 + Math.random() * 20,
      phase: Math.random() * 100,
    });
  }
}

/** The mist travels with you (px, pz): its clear centre is always your lantern circle. */
export function updateGroundMist(
  graveSight: boolean,
  t: number,
  delta: number,
  px: number,
  pz: number,
): void {
  const color = graveSight ? SIGHT_COLOR : MIST_COLOR;
  for (const s of _sheets) {
    s.mesh.position.x = px;
    s.mesh.position.z = pz;
    s.mesh.rotation.y += s.spin * delta;
    s.mat.color.setHex(color);
    // Slow breathing so the mist never looks painted on
    s.mat.opacity = s.opacity * (0.85 + Math.sin(t * 0.21 + s.spin * 400) * 0.15);
  }
  if (_wispMat !== null) _wispMat.color.setHex(color);
  for (const w of _wisps) {
    const a = w.angle + Math.sin(t * 0.05 + w.phase) * 0.15;
    w.sprite.position.set(
      px + Math.sin(a) * w.radius,
      0.3 + Math.sin(t * 0.3 + w.phase) * 0.1,
      pz - Math.cos(a) * w.radius,
    );
  }
}

// ── Canvas painters ────────────────────────────────────────────────────────

function canvasTexture(
  size: number,
  fn: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) fn(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * One mist sheet: clumpy noise, clear near the centre (the player), densest in
 * the middle ring, fading to nothing at the rim.
 */
function paintSheet(size: number, seed: number): THREE.CanvasTexture {
  return canvasTexture(size, (ctx) => {
    const c = size / 2;
    let s = seed * 9301 + 49297;
    const rnd = (): number => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    for (let i = 0; i < 420; i++) {
      const a = rnd() * Math.PI * 2;
      const d = (0.12 + Math.sqrt(rnd()) * 0.86) * c;
      const x = c + Math.cos(a) * d;
      const y = c + Math.sin(a) * d;
      const r = size * (0.03 + rnd() * 0.09);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.32)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Radial mask: transparent at the player, full mid-ring, gone at the rim.
    const mask = ctx.createRadialGradient(c, c, 0, c, c, c);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.07, 'rgba(0,0,0,0.75)');
    mask.addColorStop(0.18, 'rgba(0,0,0,0)');
    mask.addColorStop(0.82, 'rgba(0,0,0,0)');
    mask.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, size, size);
  });
}

function paintWisp(size: number): THREE.CanvasTexture {
  return canvasTexture(size, (ctx) => {
    for (let i = 0; i < 12; i++) {
      const x = size * (0.2 + Math.random() * 0.6);
      const y = size * (0.45 + Math.random() * 0.1);
      const r = size * (0.12 + Math.random() * 0.18);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.3)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
  });
}
