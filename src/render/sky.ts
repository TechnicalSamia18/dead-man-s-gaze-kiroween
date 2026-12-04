/**
 * src/render/sky.ts
 * Night sky: a gradient dome, faint stars, a cratered moon with a cold halo,
 * and torn clouds drifting across it. All textures are painted on canvases
 * at startup — nothing to download. Nothing here is fogged.
 */

import * as THREE from 'three';

const SKY_RADIUS = 85;
/** Direction to the moon from the player; the moonlight shines from here too. */
export const MOON_DIR = new THREE.Vector3(-0.42, 0.33, -0.85).normalize();
const MOON_SIZE = 9;
const CLOUD_COUNT = 9;

interface Cloud {
  readonly sprite: THREE.Sprite;
  readonly speed: number;
  readonly baseX: number;
}

interface Sky {
  group: THREE.Group;
  dome: THREE.Mesh;
  domeMat: THREE.MeshBasicMaterial;
  moon: THREE.Sprite;
  halo: THREE.Sprite;
  clouds: Cloud[];
  stars: THREE.Points;
  sun: THREE.Sprite;
  sunGlow: THREE.Sprite;
}

let _sky: Sky | null = null;

export function initSky(scene: THREE.Scene): void {
  // Everything in the sky travels with the camera, so it is always at "infinity".
  const group = new THREE.Group();

  // Gradient dome: faint cold blue at the horizon, black overhead.
  const domeMat = new THREE.MeshBasicMaterial({
    map: paint(16, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#000000');
      g.addColorStop(0.42, '#03050a');
      g.addColorStop(0.5, '#0d1420');
      g.addColorStop(0.53, '#111824');
      g.addColorStop(1, '#05070a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }),
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 32, 16), domeMat);
  dome.renderOrder = -10;
  group.add(dome);

  const stars = makeStars();
  group.add(stars);

  const moonPos = MOON_DIR.clone().multiplyScalar(SKY_RADIUS * 0.9);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: paint(256, 256, (ctx, w) => {
        const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(190,205,230,0.55)');
        g.addColorStop(0.18, 'rgba(150,170,205,0.25)');
        g.addColorStop(0.5, 'rgba(90,110,150,0.07)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, w);
      }),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  halo.position.copy(moonPos);
  halo.scale.setScalar(MOON_SIZE * 6);
  halo.renderOrder = -9;
  group.add(halo);

  const moon = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: paintMoon(512),
      color: 0xd9dccf, // pale bone, a touch sickly; kept below bloom blow-out
      depthWrite: false,
      fog: false,
    }),
  );
  moon.position.copy(moonPos);
  moon.scale.setScalar(MOON_SIZE);
  moon.renderOrder = -8;
  group.add(moon);

  // Torn clouds that drift across the moon
  const cloudTex = paintClouds(512, 256);
  const clouds: Cloud[] = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex,
        color: CLOUD_NIGHT,
        transparent: true,
        opacity: 0.55 + Math.random() * 0.3,
        depthWrite: false,
        fog: false,
      }),
    );
    const w = 22 + Math.random() * 26;
    sprite.scale.set(w, w * 0.32, 1);
    sprite.renderOrder = -7;
    const baseX = moonPos.x + (Math.random() - 0.5) * 120;
    sprite.position.set(
      baseX,
      moonPos.y + (Math.random() - 0.5) * 14,
      moonPos.z + 4 + Math.random() * 3,
    );
    group.add(sprite);
    clouds.push({ sprite, speed: 0.6 + Math.random() * 0.9, baseX });
  }

  // The sun: hidden below the horizon all night; it rises when you win.
  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: paint(256, 256, (ctx, w) => {
        const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(255,214,150,0.9)');
        g.addColorStop(0.2, 'rgba(255,170,100,0.45)');
        g.addColorStop(0.55, 'rgba(255,130,80,0.12)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, w);
      }),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    }),
  );
  sunGlow.scale.setScalar(SUN_SIZE * 7);
  sunGlow.renderOrder = -9;
  sunGlow.visible = false;
  group.add(sunGlow);
  const sun = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: paint(256, 256, (ctx, w) => {
        const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(255,252,235,1)');
        g.addColorStop(0.7, 'rgba(255,230,170,1)');
        g.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, w);
      }),
      color: new THREE.Color(0xfff0d0).multiplyScalar(1.6), // bright enough to bloom
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    }),
  );
  sun.scale.setScalar(SUN_SIZE);
  sun.renderOrder = -8;
  sun.visible = false;
  group.add(sun);

  scene.add(group);
  _sky = { group, dome, domeMat, moon, halo, clouds, stars, sun, sunGlow };
}

/** The sun comes up ahead of you, beyond the altar (you face north at the fight). */
const SUN_DIR_XZ = new THREE.Vector2(0.18, -1).normalize();
const SUN_SIZE = 11;

function placeSun(s: Sky, dawn: number): void {
  const show = dawn > 0;
  s.sun.visible = show;
  s.sunGlow.visible = show;
  if (!show) return;
  // From below the horizon up to a low morning sun, eased so it lifts slowly.
  const k = 1 - (1 - dawn) ** 2;
  const elevation = THREE.MathUtils.lerp(-0.12, 0.2, k);
  const r = SKY_RADIUS * 0.88;
  const flat = Math.cos(elevation) * r;
  s.sun.position.set(SUN_DIR_XZ.x * flat, Math.sin(elevation) * r, SUN_DIR_XZ.y * flat);
  s.sunGlow.position.copy(s.sun.position);
  (s.sun.material as THREE.SpriteMaterial).opacity = Math.min(1, dawn * 2);
  (s.sunGlow.material as THREE.SpriteMaterial).opacity = Math.min(1, dawn * 1.6);
}

/** `dawn` 0–1: the night lifts after the Warden falls. */
export function updateSky(graveSight: boolean, t: number, eye: THREE.Vector3, dawn = 0): void {
  if (_sky === null) return;
  _sky.group.position.copy(eye);
  placeSun(_sky, dawn);
  // Clouds crawl left to right and wrap around; at dawn they catch the light.
  for (const c of _sky.clouds) {
    const x = ((c.baseX + t * c.speed + 80) % 160) - 80;
    c.sprite.position.x = x;
    (c.sprite.material as THREE.SpriteMaterial).color.setHex(CLOUD_NIGHT).lerp(_cloudDawn, dawn);
  }
  // Grave Sight: the moon turns bruised violet. Dawn: it pales and sinks into the light.
  const moonMat = _sky.moon.material as THREE.SpriteMaterial;
  moonMat.color.setHex(graveSight ? 0xb7a8ff : 0xd9dccf);
  moonMat.opacity = 1 - dawn * 0.8;
  moonMat.transparent = dawn > 0;
  (_sky.halo.material as THREE.SpriteMaterial).opacity = 1 - dawn;
  (_sky.stars.material as THREE.PointsMaterial).opacity = 0.55 * (1 - dawn);
  if (graveSight) _sky.domeMat.color.setHex(0x6a5fd0);
  // The dome texture is near-black, so dawn multiplies it well above 1.
  else _sky.domeMat.color.setRGB(1 + dawn * 7, 1 + dawn * 5, 1 + dawn * 4.2);
}

const CLOUD_NIGHT = 0x1a2130;
const _cloudDawn = new THREE.Color(0x8c6f72);

// ── Canvas painters ────────────────────────────────────────────────────────

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

function paint(w: number, h: number, fn: Painter): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) fn(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Moon disc: limb darkening, dark maria, scattered craters, soft edge. */
function paintMoon(size: number): THREE.CanvasTexture {
  return paint(size, size, (ctx, w) => {
    const c = w / 2;
    const r = w * 0.46;
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.clip();

    const base = ctx.createRadialGradient(c - r * 0.25, c - r * 0.25, r * 0.1, c, c, r);
    base.addColorStop(0, '#f4f1e4');
    base.addColorStop(0.7, '#d8d4c4');
    base.addColorStop(1, '#8f8b80');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, w);

    // Maria — the dark "seas"
    const maria: Array<[number, number, number]> = [
      [-0.25, -0.2, 0.32],
      [0.15, -0.3, 0.22],
      [0.25, 0.05, 0.26],
      [-0.1, 0.25, 0.2],
      [-0.4, 0.15, 0.18],
      [0.05, 0.42, 0.12],
    ];
    for (const [dx, dy, rr] of maria) {
      const g = ctx.createRadialGradient(c + dx * r, c + dy * r, 0, c + dx * r, c + dy * r, rr * r);
      g.addColorStop(0, 'rgba(95,95,92,0.55)');
      g.addColorStop(0.7, 'rgba(110,108,100,0.3)');
      g.addColorStop(1, 'rgba(120,118,110,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, w);
    }

    // Craters: dark floor, bright rim on the lit side
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r * 0.92;
      const x = c + Math.cos(a) * d;
      const y = c + Math.sin(a) * d;
      const cr = Math.random() ** 2.5 * r * 0.11 + 2;
      ctx.fillStyle = 'rgba(80,78,72,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,252,240,0.35)';
      ctx.lineWidth = Math.max(1, cr * 0.18);
      ctx.beginPath();
      ctx.arc(x, y, cr, Math.PI * 0.9, Math.PI * 1.7);
      ctx.stroke();
    }

    // Terminator shadow — a slightly gibbous, unsettling moon
    const shade = ctx.createLinearGradient(c + r * 0.2, 0, c + r, 0);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,8,0.75)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, w);
    ctx.restore();

    // Soft edge
    const edge = ctx.createRadialGradient(c, c, r * 0.96, c, c, r * 1.04);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, w);
  });
}

/** Wispy cloud band: many overlapping soft blobs, ragged edges. */
function paintClouds(w: number, h: number): THREE.CanvasTexture {
  return paint(w, h, (ctx) => {
    for (let i = 0; i < 60; i++) {
      const x = w * (0.1 + Math.random() * 0.8);
      const y = h * (0.35 + (Math.random() - 0.5) * 0.35);
      const r = h * (0.08 + Math.random() * 0.22);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  });
}

function makeStars(): THREE.Points {
  const count = 700;
  const pos = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    // Upper hemisphere only, thinning toward the horizon haze
    do {
      v.set(Math.random() * 2 - 1, Math.random(), Math.random() * 2 - 1);
    } while (v.lengthSq() > 1 || v.y < 0.12);
    v.normalize().multiplyScalar(SKY_RADIUS * 0.95);
    pos.set([v.x, v.y, v.z], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      color: 0x9aa6bd,
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.55,
      fog: false,
      depthWrite: false,
    }),
  );
  stars.renderOrder = -9;
  return stars;
}
