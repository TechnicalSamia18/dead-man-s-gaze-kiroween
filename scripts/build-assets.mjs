/**
 * scripts/build-assets.mjs — npm run assets:build
 *
 * Turns the raw art in stuff/ into compact, textured GLBs in public/assets/models/.
 *
 *  1. Kits (OBJ / FBX) are parsed with three.js loaders, each object is baked into its
 *     own prop node (feet on y=0, centred), and PBR textures from stuff/ are attached
 *     by material name.
 *  2. Sketchfab GLBs are simplified (meshoptimizer) to a game-sized triangle budget.
 *  3. Everything gets WebP textures and meshopt geometry compression.
 *
 * Usage: npm run assets:build            (all)
 *        npm run assets:build -- golem   (only outputs whose name contains "golem")
 */

import { readFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  weld,
  prune,
  compactPrimitive,
  textureCompress,
  meshopt,
  getBounds,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

// FBXLoader asks a DOM for texture images; we attach textures ourselves, so stub it.
globalThis.document ??= {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
};
sharp.cache(false);

const SRC = 'stuff';
const OUT = 'public/assets/models';
const only = process.argv[2] ?? '';

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

mkdirSync(OUT, { recursive: true });

// ── Texture helpers ─────────────────────────────────────────────────────────

const texCache = new Map();

/** Resized texture as PNG (keeps alpha) or JPEG. */
async function loadTex(file, size, { alpha = false } = {}) {
  const key = `${file}|${size}|${alpha}`;
  if (texCache.has(key)) return texCache.get(key);
  const img = sharp(path.join(SRC, file), { limitInputPixels: false }).resize(size, size, {
    fit: 'fill',
  });
  const buf = alpha
    ? await img.png().toBuffer()
    : await img.removeAlpha().jpeg({ quality: 88 }).toBuffer();
  const out = { buf, mime: alpha ? 'image/png' : 'image/jpeg' };
  texCache.set(key, out);
  return out;
}

/** glTF metallicRoughness texture: G = roughness, B = metalness. */
async function packMetalRough(roughFile, metalFile, size) {
  const read = async (f) =>
    f
      ? sharp(path.join(SRC, f), { limitInputPixels: false })
          .resize(size, size, { fit: 'fill' })
          .greyscale()
          .raw()
          .toBuffer()
      : null;
  const [r, m] = await Promise.all([read(roughFile), read(metalFile)]);
  const px = size * size;
  const rgb = Buffer.alloc(px * 3);
  for (let i = 0; i < px; i++) {
    rgb[i * 3] = 255;
    rgb[i * 3 + 1] = r ? r[i] : 255;
    rgb[i * 3 + 2] = m ? m[i] : 0;
  }
  const buf = await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
  return { buf, mime: 'image/jpeg' };
}

async function addTexture(doc, name, tex) {
  return doc.createTexture(name).setImage(new Uint8Array(tex.buf)).setMimeType(tex.mime);
}

/**
 * spec: { color, normal, rough, metal, emissive, alpha, roughness, metalness,
 *         emissiveFactor, doubleSided, size }
 */
async function buildMaterial(doc, name, spec) {
  const size = spec.size ?? 1024;
  const mat = doc
    .createMaterial(name)
    .setRoughnessFactor(spec.roughness ?? 1)
    .setMetallicFactor(spec.metalness ?? (spec.metal ? 1 : 0))
    .setDoubleSided(spec.doubleSided ?? false);
  if (spec.tint) mat.setBaseColorFactor(spec.tint);
  if (spec.color) {
    mat.setBaseColorTexture(
      await addTexture(
        doc,
        `${name}_color`,
        await loadTex(spec.color, size, { alpha: spec.alpha }),
      ),
    );
  }
  if (spec.alpha) mat.setAlphaMode('MASK').setAlphaCutoff(0.5);
  if (spec.normal) {
    mat.setNormalTexture(await addTexture(doc, `${name}_normal`, await loadTex(spec.normal, size)));
  }
  if (spec.rough || spec.metal) {
    mat.setMetallicRoughnessTexture(
      await addTexture(doc, `${name}_mr`, await packMetalRough(spec.rough, spec.metal, size)),
    );
  }
  if (spec.emissive) {
    mat
      .setEmissiveTexture(await addTexture(doc, `${name}_emit`, await loadTex(spec.emissive, size)))
      .setEmissiveFactor(spec.emissiveFactor ?? [1, 1, 1]);
  }
  return mat;
}

// ── Kit conversion (three.js scene → glTF-Transform document) ───────────────

function parseObj(file) {
  return new OBJLoader().parse(readFileSync(path.join(SRC, file), 'utf8'));
}

function parseFbx(file) {
  const b = readFileSync(path.join(SRC, file));
  const warn = console.warn;
  console.warn = () => {}; // FBXLoader complains about the missing textures we replace
  try {
    return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  } finally {
    console.warn = warn;
  }
}

function meshesOf(root) {
  root.updateMatrixWorld(true);
  const list = [];
  root.traverse((o) => {
    if (o.isMesh) list.push(o);
  });
  return list;
}

/** Bake meshes into world space × scale, then shift so the group sits on y=0, centred. */
function bakeProp(meshes, scale) {
  const scaleM = new THREE.Matrix4().makeScale(scale, scale, scale);
  const baked = meshes.map((m) => {
    const g = m.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(scaleM, m.matrixWorld));
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    return { geometry: g, materialNames: mats.map((x) => x?.name ?? '') };
  });
  const box = new THREE.Box3();
  for (const b of baked) {
    b.geometry.computeBoundingBox();
    box.union(b.geometry.boundingBox);
  }
  const c = new THREE.Vector3();
  box.getCenter(c);
  for (const b of baked) b.geometry.translate(-c.x, -box.min.y, -c.z);
  return baked;
}

function accessor(doc, buffer, array, type) {
  return doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);
}

/** One glTF primitive for a [start, start+count) range of a geometry. */
function makePrimitive(doc, buffer, geometry, start, count, material) {
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  const prim = doc.createPrimitive().setMaterial(material);

  if (geometry.index) {
    // Indexed: share the full vertex arrays, slice the index range (prune drops unused data).
    prim.setAttribute('POSITION', accessor(doc, buffer, new Float32Array(pos.array), 'VEC3'));
    if (nor)
      prim.setAttribute('NORMAL', accessor(doc, buffer, new Float32Array(nor.array), 'VEC3'));
    if (uv) prim.setAttribute('TEXCOORD_0', accessor(doc, buffer, flipV(uv.array), 'VEC2'));
    const idx = geometry.index.array.slice(start, start + count);
    prim.setIndices(accessor(doc, buffer, new Uint32Array(idx), 'SCALAR'));
  } else {
    prim.setAttribute(
      'POSITION',
      accessor(doc, buffer, pos.array.slice(start * 3, (start + count) * 3), 'VEC3'),
    );
    if (nor)
      prim.setAttribute(
        'NORMAL',
        accessor(doc, buffer, nor.array.slice(start * 3, (start + count) * 3), 'VEC3'),
      );
    if (uv)
      prim.setAttribute(
        'TEXCOORD_0',
        accessor(doc, buffer, flipV(uv.array.slice(start * 2, (start + count) * 2)), 'VEC2'),
      );
  }
  return prim;
}

/** three.js UVs have v up; glTF has v down. */
function flipV(arr) {
  const out = new Float32Array(arr);
  for (let i = 1; i < out.length; i += 2) out[i] = 1 - out[i];
  return out;
}

/**
 * props: [{ name, meshes }]
 * materials: { [materialName]: spec } — use '*' as a fallback for any name
 */
async function buildKit(outName, props, materials, scale) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(outName);
  const matCache = new Map();
  const getMat = async (name) => {
    const key = materials[name] ? name : '*';
    if (!matCache.has(key)) {
      const spec = materials[key];
      if (!spec) throw new Error(`${outName}: no material spec for "${name}"`);
      matCache.set(key, await buildMaterial(doc, key, spec));
    }
    return matCache.get(key);
  };

  for (const prop of props) {
    const mesh = doc.createMesh(prop.name);
    for (const { geometry, materialNames } of bakeProp(prop.meshes, scale)) {
      const total = geometry.index ? geometry.index.count : geometry.attributes.position.count;
      const groups =
        geometry.groups.length > 0
          ? geometry.groups
          : [{ start: 0, count: total, materialIndex: 0 }];
      for (const g of groups) {
        const count = Math.min(g.count, total - g.start);
        if (count <= 0) continue;
        const mat = await getMat(materialNames[g.materialIndex ?? 0] ?? materialNames[0]);
        mesh.addPrimitive(makePrimitive(doc, buffer, geometry, g.start, count, mat));
      }
    }
    scene.addChild(doc.createNode(prop.name).setMesh(mesh));
  }

  await doc.transform(dedup(), weld(), prune());
  await finish(doc, outName, 1024);
}

// ── Shared output step ──────────────────────────────────────────────────────

async function finish(doc, outName, texSize) {
  await doc.transform(
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [texSize, texSize],
      quality: 82,
    }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const file = path.join(OUT, `${outName}.glb`);
  await io.write(file, doc);
  let tris = 0;
  for (const m of doc.getRoot().listMeshes())
    for (const p of m.listPrimitives())
      tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  console.log(
    `  ✓ ${file}  ${(statSync(file).size / 1048576).toFixed(1)} MB  ${Math.round(tris)} tris`,
  );
}

/**
 * Drops every triangle whose centre (in scene space) lies outside
 * crop = { min: [x, y, z], max: [x, y, z] }. Indexed primitives only.
 */
function cropTriangles(doc, crop) {
  const v = [0, 0, 0];
  const c = [0, 0, 0];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (!pos || !idx) continue;
      const src = idx.getArray();
      const kept = [];
      for (let t = 0; t < src.length; t += 3) {
        c[0] = c[1] = c[2] = 0;
        for (let k = 0; k < 3; k++) {
          pos.getElement(src[t + k], v);
          c[0] += (m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]) / 3;
          c[1] += (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]) / 3;
          c[2] += (m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]) / 3;
        }
        let inside = true;
        for (let a = 0; a < 3; a++) if (c[a] < crop.min[a] || c[a] > crop.max[a]) inside = false;
        if (inside) kept.push(src[t], src[t + 1], src[t + 2]);
      }
      if (kept.length === 0) {
        prim.dispose();
        continue;
      }
      const Ctor = pos.getCount() > 65535 ? Uint32Array : Uint16Array;
      idx.setArray(new Ctor(kept));
    }
  }
}

async function optimizeGlb(
  srcFile,
  outName,
  { ratio = null, texSize = 1024, maxError = 0.02, lit = false, crop = null, opaque = false } = {},
) {
  const doc = await io.read(path.join(SRC, srcFile));
  // Action figures come on a diorama base: keep only the figure itself.
  if (crop !== null) cropTriangles(doc, crop);
  const steps = [dedup(), weld()];
  // Some Sketchfab exports are "unlit" (flat colour). `lit` turns them back into
  // ordinary PBR materials so the moon and lantern shade them like everything else.
  if (lit) {
    steps.push((d) => {
      for (const m of d.getRoot().listMaterials()) m.setExtension('KHR_materials_unlit', null);
    });
  }
  // A see-through (BLEND) creature all but vanishes into the ground fog. Cut it
  // out instead (MASK): solid where the texture is solid, wisps stay ragged.
  if (opaque) {
    steps.push((d) => {
      for (const m of d.getRoot().listMaterials()) m.setAlphaMode('MASK').setAlphaCutoff(0.35);
    });
  }
  if (ratio !== null) steps.push(seamlessSimplify(ratio, maxError));
  await doc.transform(...steps);
  await finish(doc, outName, texSize);
}

/**
 * Photogrammetry/AI-generated Sketchfab meshes have UV seams on nearly every
 * edge, so the standard simplifier stalls. 'Permissive' lets meshoptimizer
 * collapse across those seams. Unused tangents and extra UV sets are dropped.
 */
/**
 * Pull named nodes out of a big diorama GLB into a kit: each pick becomes a
 * top-level prop (world transform baked, feet on y=0, centred, × scale).
 * Everything else — UI, colliders, sky, animations, skins — is dropped.
 *
 * picks: { [propName]: nodeNameInSource }
 */
async function extractKit(
  srcFile,
  outName,
  picks,
  scale,
  { ratio = null, maxError = 0.02, exclude = [] } = {},
) {
  const doc = await io.read(path.join(SRC, srcFile));
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  // Drop unwanted sub-parts (sky domes, UI, rigged bits) before anything else.
  for (const n of root.listNodes()) if (exclude.includes(n.getName())) n.dispose();
  const byName = new Map();
  for (const n of root.listNodes()) if (!byName.has(n.getName())) byName.set(n.getName(), n);

  const keep = [];
  for (const [prop, nodeName] of Object.entries(picks)) {
    const n = byName.get(nodeName);
    if (!n) throw new Error(`${outName}: node "${nodeName}" not found`);
    keep.push({ prop, n, world: n.getWorldMatrix() });
  }
  for (const c of scene.listChildren()) scene.removeChild(c);
  for (const a of root.listAnimations()) a.dispose();

  for (const { prop, n, world } of keep) {
    n.getParentNode()?.removeChild(n);
    n.setMatrix(world);
    const wrap = doc.createNode(prop);
    wrap.addChild(n);
    scene.addChild(wrap);
    const b = getBounds(wrap);
    const cx = (b.min[0] + b.max[0]) / 2;
    const cz = (b.min[2] + b.max[2]) / 2;
    wrap
      .setScale([scale, scale, scale])
      .setTranslation([-cx * scale, -b.min[1] * scale, -cz * scale]);
  }

  const steps = [prune(), dedup(), weld()];
  if (ratio !== null) steps.push(seamlessSimplify(ratio, maxError));
  await doc.transform(...steps);
  await finish(doc, outName, 1024);
}

function seamlessSimplify(ratio, error) {
  return (doc) => {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        for (const s of ['TANGENT', 'TEXCOORD_1', 'TEXCOORD_2', 'COLOR_0']) {
          if (prim.getAttribute(s)) prim.setAttribute(s, null);
        }
        const idx = prim.getIndices();
        if (!idx || prim.getAttribute('JOINTS_0')) continue; // keep skinned meshes intact
        const indices = new Uint32Array(idx.getArray());
        const positions = new Float32Array(prim.getAttribute('POSITION').getArray());
        const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
        const [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, error, [
          'Permissive',
        ]);
        prim.setIndices(
          doc
            .createAccessor()
            .setArray(new Uint32Array(out))
            .setType('SCALAR')
            .setBuffer(idx.getBuffer()),
        );
        compactPrimitive(prim);
      }
    }
  };
}

// ── Asset definitions ───────────────────────────────────────────────────────

const T = 'Textures/';
const cemeteryMat = (base, { metal = false, rough = true } = {}) => ({
  color: `${T}${base}_Color.jpg`,
  normal: `${T}${base}_Normal.jpg`,
  rough: rough ? `${T}${base}_Roughness.jpg` : undefined,
  metal: metal ? `${T}${base}_Metalness.jpg` : undefined,
});

const UNITY = 'Graveyard/Graveyard/';
const unityProps = [
  ['grave_stone', 'GraveStone/GraveStoneLP.fbx', 'GraveStone/GraveStoneLP_None'],
  [
    'grave_half_circle',
    'GraveStoneHalfCircle/GraveStoneHalfCircle.fbx',
    'GraveStoneHalfCircle/GraveStoneHalfCircle_None',
  ],
  [
    'grave_broken',
    'GraveMissingHalfCircle/GraveMissingHalfCircle.fbx',
    'GraveMissingHalfCircle/GraveMissingHalfCircle_None',
  ],
  ['grave_pyramid', 'GravePyramid/GravePyramid.fbx', 'GravePyramid/GravePyramid_None.003'],
  ['grave_top', 'GraveTop/GraveTop.fbx', 'GraveTop/GraveTop_None.004'],
  ['grave_mound', 'Grave/Gravel.fbx', 'Grave/Gravel_None.005'],
  ['cross', 'Cross/Cross.fbx', 'Cross/Cross_None', 'Cross/Cross_None_Normal - Copy.png'],
  ['rock', 'Stone/Rock.fbx', 'Stone/Rock_None.003'],
  ['skull', 'Skull/SkullLP.fbx', 'Skull/SkullLP_Material.003'],
  ['brick', 'Brick/Brick.fbx', 'Brick/BrickLP_None'],
  ['stone_wall', 'StoneWall/Wall.fbx', 'StoneWall/StoneWall&Paving_Material.001'],
  ['paving', 'Paving/Paving.fbx', 'StoneWall/StoneWall&Paving_Material.001'],
];

const DR = 'asset-graveyard-the-darkest-red/textures/';
const drMat = (prefix, normalFile) => ({
  color: `${DR}${prefix}_BaseColor.png`,
  normal: `${DR}${normalFile ?? `${prefix}_Normal.png`}`,
  rough: `${DR}${prefix}_Roughness.png`,
  metal: `${DR}${prefix}_Metallic.png`,
});

const jobs = [
  {
    name: 'cemetery_kit',
    run: async () => {
      const root = parseObj('Cemetery.obj');
      const props = root.children
        .filter((o) => o.isMesh)
        .map((o) => ({ name: o.name, meshes: [o] }));
      root.updateMatrixWorld(true);
      await buildKit(
        'cemetery_kit',
        props,
        {
          Black_Marble: cemeteryMat('Black Marble'),
          Concrete: cemeteryMat('Concrete'),
          Destroyed_Concrete: cemeteryMat('Destroyed Concrete'),
          Golden_Cross: cemeteryMat('Golden Cross', { metal: true }),
          Ground: cemeteryMat('Grave Ground'),
          New_Brick: cemeteryMat('New Cemetery Gate'),
          New_Fence_Metal: cemeteryMat('New Fence Metal', { metal: true }),
          Old_Brick: cemeteryMat('Old Cemetery Gate'),
          Rust: cemeteryMat('Rust', { metal: true }),
          Rusty_Metal_Old_Fence: {
            ...cemeteryMat('Old Fence', { metal: true }),
            doubleSided: true,
          },
          White_Marble: cemeteryMat('White Marble'),
          Wood: cemeteryMat('Wooden Coffin', { rough: false }),
          Wood_Cross_: cemeteryMat('Wood Cross'),
        },
        0.25,
      );
    },
  },
  {
    name: 'graveyard_props',
    run: async () => {
      const props = [];
      const materials = {};
      for (const [name, fbx, texBase, normalOverride] of unityProps) {
        const meshes = meshesOf(parseFbx(UNITY + fbx));
        for (const m of meshes) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((x) => (x.name = name));
        }
        materials[name] = {
          color: `${UNITY}${texBase}_AlbedoTransparency.png`,
          normal: normalOverride ? UNITY + normalOverride : `${UNITY}${texBase}_Normal.png`,
          roughness: 0.85,
          size: 512,
        };
        props.push({ name, meshes });
      }
      const skel = meshesOf(parseFbx(UNITY + 'CowSkeleton/Skeleton.fbx'));
      skel.forEach((m) =>
        (Array.isArray(m.material) ? m.material : [m.material]).forEach(
          (x) => (x.name = 'skeleton'),
        ),
      );
      materials.skeleton = {
        color: `${UNITY}CowSkeleton/DefaultMaterial_Base_Color.png`,
        normal: `${UNITY}CowSkeleton/DefaultMaterial_Normal_OpenGL.png`,
        roughness: 0.7,
        size: 512,
      };
      props.push({ name: 'cow_skeleton', meshes: skel });
      await buildKit('graveyard_props', props, materials, 0.008);
    },
  },
  {
    name: 'darkest_kit',
    run: async () => {
      const meshes = meshesOf(
        parseFbx('asset-graveyard-the-darkest-red/source/Asset_graveyard.fbx'),
      );
      await buildKit(
        'darkest_kit',
        meshes.map((m) => ({ name: m.name, meshes: [m] })),
        {
          Fence_LP: {
            ...drMat('Fence_tip_A_LP_Fance_tip_A', 'Fence_tip_A_LP_Fance_tip_A_Normal.jpg'),
            doubleSided: true,
          },
          fence_small: {
            ...drMat('2_fence_small', '2_fence_small_Normal_2.png'),
            doubleSided: true,
          },
          stone_bar: drMat('stone_bar_stone_bar'),
          Mogila_tipA_LP: drMat('Mogila_tip_A_Mogila_Tip_A'),
          Mogila_tipB: drMat('Mogila_tibB_low_DefaultMaterial'),
          LP_tip_c: drMat('LP_tipC_DefaultMaterial'),
          Grave_Tip_D_LP: drMat('tip_D_LP_DefaultMaterial'),
          Graund_grave: drMat('334_ground_grave'),
          sarcophagus_tip_A: drMat('13_DefaultMaterial'),
          sarcophagus_tip_B: drMat('343_Sarcofag_B', '343_Sarcofag_B_Normal.jpg'),
        },
        0.01,
      );
    },
  },
  {
    name: 'dead_tree',
    run: async () => {
      const meshes = meshesOf(parseFbx('cgtrader_optimized_Tree.fbx'));
      await buildKit(
        'dead_tree',
        [{ name: 'tree', meshes }],
        {
          '*': {
            color: 'Textures/Textures/tree_Base_color.png',
            normal: 'Textures/Textures/tree_Normal_OpenGL.png',
            rough: 'Textures/Textures/tree_Roughness.png',
            doubleSided: true,
          },
        },
        8,
      );
    },
  },
  {
    name: 'street_lamp',
    run: async () => {
      const meshes = meshesOf(parseFbx('Street_Lamp_FBX/Street_Lamp.fbx'));
      await buildKit(
        'street_lamp',
        [{ name: 'street_lamp', meshes }],
        {
          '*': {
            color: '1k/1k/BaseColor.png',
            normal: '1k/1k/Normal(OpenGL).png',
            rough: '1k/1k/Roughness.png',
            metal: '1k/1k/Metallic.png',
            emissive: '1k/1k/Emission.png',
            emissiveFactor: [1, 0.62, 0.26],
          },
        },
        0.01,
      );
    },
  },

  // Sketchfab creatures & set pieces (CC-BY-4.0 — see public/assets/CREDITS.md)
  {
    name: 'gravestone_golem',
    run: () =>
      optimizeGlb('gravestone_golem_-_cemetery_guardian.glb', 'gravestone_golem', {
        ratio: 0.03,
        maxError: 0.08,
      }),
  },
  {
    name: 'gravekeeper',
    run: () =>
      optimizeGlb('dark_fantasy_gravekeeper_with_lantern.glb', 'gravekeeper', {
        ratio: 0.03,
        maxError: 0.08,
      }),
  },
  {
    name: 'chapel_ruin',
    run: () =>
      optimizeGlb('collapsed_gothic_chapel_ruin.glb', 'chapel_ruin', {
        ratio: 0.04,
        maxError: 0.05,
      }),
  },
  {
    name: 'ghost',
    run: () =>
      optimizeGlb('horror_ghost_character_-_blood_stained_spirit.glb', 'ghost', { ratio: 0.15 }),
  },
  { name: 'monster_spider', run: () => optimizeGlb('monster_spider.glb', 'monster_spider') },
  {
    name: 'shadow_stalker',
    run: () => optimizeGlb('shadow_stalker__horror_creature_3d_model.glb', 'shadow_stalker'),
  },
  {
    name: 'graveyard_entrance',
    run: () => optimizeGlb('graveyard_entrance.glb', 'graveyard_entrance'),
  },
  {
    name: 'sacrificial_altar',
    run: () => optimizeGlb('free+sacrificial+altar.glb', 'sacrificial_altar'),
  },
  {
    name: 'cemetery_statue',
    run: () =>
      optimizeGlb('cemetery_statuary_-_burton.glb', 'cemetery_statue', {
        ratio: 0.1,
        maxError: 0.05,
      }),
  },
  {
    name: 'halloween_pumpkin',
    run: () => optimizeGlb('halloween_pumpkin.glb', 'halloween_pumpkin', { ratio: 0.35 }),
  },
  // More creatures, from stuff/new (licences in public/assets/CREDITS.md)
  // Its material is a see-through "GHOST" blend: made solid so it reads in the fog.
  {
    name: 'howler',
    run: () => optimizeGlb('new/nightmare_creature_3.glb', 'howler', { opaque: true }),
  },
  { name: 'mourner', run: () => optimizeGlb('new/terrifying_hooded_horror_woman.glb', 'mourner') },
  {
    name: 'pocong',
    run: () =>
      // The figure stands on a round base with a stump and a headstone: keep only him.
      optimizeGlb('new/pocong_horror_action_figure.glb', 'pocong', {
        ratio: 0.04,
        maxError: 0.08,
        crop: { min: [-0.05, -0.36, -0.17], max: [0.27, 1, 0.12] },
      }),
  },
  {
    name: 'shade',
    run: () =>
      optimizeGlb('new/nightmarish_shadow_horror.glb', 'shade', { ratio: 0.03, maxError: 0.08 }),
  },
  { name: 'brute', run: () => optimizeGlb('new/monster_ignan.glb', 'brute', { lit: true }) },
  // The five gemstones the guardians leave behind (stuff/new/gemstones, CC-BY-4.0)
  {
    name: 'gem_crystal_01',
    run: () => optimizeGlb('new/gemstones/enchanted_crystal.glb', 'gem_crystal_01', { texSize: 512 }),
  },
  {
    name: 'gem_crystal_03',
    run: () => optimizeGlb('new/gemstones/enchanted_crystal_03.glb', 'gem_crystal_03', { texSize: 512 }),
  },
  {
    name: 'gem_crystal_05',
    run: () => optimizeGlb('new/gemstones/enchanted_crystal_05.glb', 'gem_crystal_05', { texSize: 512 }),
  },
  {
    name: 'gem_crystal_07',
    run: () => optimizeGlb('new/gemstones/enchanted_crystal_07.glb', 'gem_crystal_07', { texSize: 512 }),
  },
  {
    name: 'gem_fiery',
    run: () =>
      optimizeGlb('new/gemstones/fiery_magic_crystal_gem.glb', 'gem_fiery', {
        ratio: 0.06,
        maxError: 0.05,
        texSize: 512,
      }),
  },
  {
    // Set pieces lifted out of the "Devil's Roulette - Graveyard" diorama (source units ≈ 1 cm)
    name: 'roulette_kit',
    run: () =>
      extractKit(
        'devils_roulette_-_graveyard.glb',
        'roulette_kit',
        {
          devil_statue: 'st09_devil_statue',
          spider: 'spider_01',
          big_pumpkin: 'pumpkin_04',
          candles: 'candle',
          open_coffin: 'st09_cofin_02',
          dracula_coffin: 'st09_tomb_02_break',
          broken_tombs_a: 'st09_tomb_01_break',
          broken_tombs_b: 'st09_tomb_04_break',
          broken_tomb_c: 'st09_tomb_06_break',
          broken_tomb_d: 'st09_tomb_05_break',
        },
        100,
      ),
  },
  {
    // The whole Devil's Roulette stage as one set piece, minus its own sky/moon/UI
    name: 'roulette_arena',
    run: () =>
      extractKit(
        'devils_roulette_-_graveyard.glb',
        'roulette_arena',
        { arena: 'st09_Halloween_base' },
        100,
        { exclude: ['st09_sky', 'st09_moon', 'st09_timer', 'zombie_hand'] },
      ),
  },
];

for (const job of jobs) {
  if (only && !job.name.includes(only)) continue;
  console.log(`→ ${job.name}`);
  const t0 = Date.now();
  try {
    await job.run();
  } catch (e) {
    console.error(`  ✗ ${job.name}: ${e.stack ?? e}`);
    process.exitCode = 1;
  }
  console.log(`    ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (!existsSync(OUT)) process.exitCode = 1;
