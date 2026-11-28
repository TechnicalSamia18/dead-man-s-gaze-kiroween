/**
 * src/render/graveyardScene.ts — Stage 2 horror scene
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GameState } from '../game/stateMachine';
import { ZONE_MID_RADIUS } from '../config/constants';

const FOG_COLOR     = 0x05070a;
const LANTERN_COLOR = 0xff9d42;

const _vec   = new THREE.Vector3();
const _mat4  = new THREE.Matrix4();
const _quat  = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);

interface S {
  renderer : THREE.WebGLRenderer;
  scene    : THREE.Scene;
  camera   : THREE.PerspectiveCamera;
  clock    : THREE.Clock;
  lantern  : THREE.PointLight;
  ghouls   : Map<string, THREE.Group>;
  ghoulTpl : THREE.Group;
  elapsed  : number;
}

let _s: S | null = null;

export function initScene(container: HTMLElement): () => void {
  const W = container.clientWidth  || window.innerWidth;
  const H = container.clientHeight || window.innerHeight;

  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene  = new THREE.Scene();
  scene.background = new THREE.Color(0x0d1520); // deep blue-grey night sky
  scene.fog = new THREE.FogExp2(0x1a2535, 0.025); // lighter blue-grey fog, less dense

  const camera = new THREE.PerspectiveCamera(75, W / H, 0.1, 60);
  camera.position.set(0, 1.7, 0);
  camera.rotation.order = 'YXZ';

  // Ambient — cool blue night, enough to see everything dimly
  scene.add(new THREE.AmbientLight(0x1a2d4a, 3.5));

  // MOON — primary light source, cold blue-white from above
  // This is what makes tombstones visible like in the references
  const moonLight = new THREE.DirectionalLight(0x8ab4d4, 2.8);
  moonLight.position.set(-8, 25, -15);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.near = 0.5;
  moonLight.shadow.camera.far = 80;
  moonLight.shadow.camera.left = -30;
  moonLight.shadow.camera.right = 30;
  moonLight.shadow.camera.top = 30;
  moonLight.shadow.camera.bottom = -30;
  scene.add(moonLight);

  // Moon disc in the sky
  const moonGeo = new THREE.SphereGeometry(1.8, 16, 16);
  const moonMat = new THREE.MeshStandardMaterial({
    color: 0xd4e8ff,
    emissive: new THREE.Color(0xd4e8ff),
    emissiveIntensity: 1.5,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.set(-18, 28, -35);
  scene.add(moonMesh);

  // Lantern — warm amber, secondary accent only
  const lantern = new THREE.PointLight(LANTERN_COLOR, 6, 12, 2.0);
  lantern.position.set(0, 1.4, 0);
  lantern.castShadow = false; // moon handles shadows
  scene.add(lantern);

  // Ground fog light — very subtle blue glow at ground level
  const groundFog = new THREE.PointLight(0x1a3050, 2.5, 20, 1.5);
  groundFog.position.set(0, 0.2, -8);
  scene.add(groundFog);

  // Ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: 0x080a0d, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  buildFence(scene);
  buildCrypt(scene);
  placeFallbackStones(scene);
  placeFallbackTrees(scene);

  const ghoulTpl = buildGhoulTemplate();

  _s = {
    renderer, scene, camera,
    clock: new THREE.Clock(),
    lantern, ghouls: new Map(),
    ghoulTpl, elapsed: 0,
  };

  loadModels(scene);

  const onResize = (): void => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  };
  window.addEventListener('resize', onResize);

  return () => {
    window.removeEventListener('resize', onResize);
    renderer.dispose();
    if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    _s = null;
  };
}

export function renderFrame(state: GameState): number {
  if (_s === null) return 0;

  const delta = _s.clock.getDelta();
  _s.elapsed += delta;
  const t = _s.elapsed;

  // Camera yaw
  _s.camera.rotation.y = THREE.MathUtils.lerp(_s.camera.rotation.y, -state.headYaw, 0.1);

  // Lantern flicker
  _s.lantern.intensity = 18 * (0.82 + Math.sin(t*7.3)*0.09 + Math.sin(t*13.7)*0.06);
  _s.lantern.position.set(Math.sin(t*3.7)*0.05, 1.4+Math.sin(t*5.9)*0.03, Math.sin(t*4.3)*0.05);

  // Grave sight
  const fogHex = state.graveSightActive ? 0x1e1b4b : FOG_COLOR;
  (_s.scene.fog as THREE.FogExp2).color.setHex(fogHex);
  (_s.scene.background as THREE.Color).setHex(fogHex);
  _s.lantern.color.setHex(state.graveSightActive ? 0x9d8fff : LANTERN_COLOR);

  // Boss shake
  if (state.phase === 'BOSS' && state.bossTimerStart !== null) {
    const p   = 1 - state.bossTimerRemaining / 12000;
    const amp = p * 0.015 + state.bossBlinkCount * 0.012;
    _s.camera.position.x = Math.sin(t * 24) * amp;
    _s.camera.position.z = Math.sin(t * 18) * amp * 0.6;
  } else {
    _s.camera.position.x = THREE.MathUtils.lerp(_s.camera.position.x, 0, 0.1);
    _s.camera.position.z = THREE.MathUtils.lerp(_s.camera.position.z, 0, 0.1);
  }

  syncGhouls(state, t);

  // Direct render — no postprocessing for now
  _s.renderer.render(_s.scene, _s.camera);

  return delta;
}

function syncGhouls(state: GameState, t: number): void {
  if (_s === null) return;
  const now = Date.now();

  for (const [id, grp] of _s.ghouls) {
    if (!state.ghouls.find(g => g.id === id)) {
      _s.scene.remove(grp);
      _s.ghouls.delete(id);
    }
  }

  for (const gh of state.ghouls) {
    let grp = _s.ghouls.get(gh.id);
    if (!grp) {
      grp = _s.ghoulTpl.clone(true);
      _s.scene.add(grp);
      _s.ghouls.set(gh.id, grp);
    }

    grp.position.set(
      Math.sin(gh.angleFromPlayer) * gh.distance,
      0,
      -Math.cos(gh.angleFromPlayer) * gh.distance,
    );
    grp.lookAt(0, 0, 0);

    const phase = parseInt(gh.id.replace('ghoul_', ''), 10) * 1.3;
    grp.traverse(c => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!mat.emissive) return;
      if (mat.emissiveIntensity < 0.3) return;

      if (state.graveSightActive) {
        if (gh.archetype === 'HOLLOW_DECOY') {
          mat.emissiveIntensity = 0.0;
        } else if (gh.archetype === 'WEEPING_STONE') {
          mat.emissive.setHex(0xf43f5e);
          mat.emissiveIntensity = 3.0 + Math.sin(t * 4) * 0.5;
        } else {
          mat.emissive.setHex(0xfde68a);
          mat.emissiveIntensity = 2.5;
        }
      } else {
        const col = gh.archetype === 'WHISPER_HOUND' ? 0xfde68a : 0x6ee7b7;
        mat.emissive.setHex(gh.stunnedUntil > now ? 0xff6a00 : col);
        mat.emissiveIntensity = 2.0 + Math.sin(t * 2.1 + phase) * 0.5;
      }

      if (gh.isSignalBearer && state.activeSpell === 'reveal') {
        mat.emissive.setHex(0xf43f5e);
        mat.emissiveIntensity = 3.5 + Math.sin(t * 8);
      }
    });
  }
}

function loadModels(scene: THREE.Scene): void {
  const loader  = new GLTFLoader();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x1e1c24, roughness: 0.95 });
  const woodMat  = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 1.0  });

  function strip(root: THREE.Object3D, mat: THREE.Material): void {
    root.traverse(c => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      // Dispose broken texture references and replace
      if (Array.isArray(m.material)) {
        (m.material as THREE.Material[]).forEach(old => old.dispose());
      } else {
        (m.material as THREE.Material).dispose();
      }
      m.material = mat;
      m.castShadow = true;
      m.receiveShadow = true;
    });
  }

  const models: Array<[string, THREE.Material, Array<[number,number]>, number, number]> = [
    ['/assets/GraveStoneLP.glb',          stoneMat, gravePosns(),  0.8, 1.2],
    ['/assets/GraveMissingHalfCircle.glb', stoneMat, brokenPosns(), 0.7, 1.0],
    ['/assets/Cross.glb',                  stoneMat, crossPosns(),  0.6, 0.9],
    ['/assets/Tree.glb',                   woodMat,  treePosns(),   0.8, 1.4],
  ];

  for (const [url, mat, posns, minS, maxS] of models) {
    loader.load(url,
      gltf => {
        strip(gltf.scene, mat);
        posns.forEach(([x, z], i) => {
          const clone = gltf.scene.clone(true);
          clone.position.set(x, 0, z);
          clone.rotation.y = (i * 1.3) % (Math.PI * 2);
          clone.scale.setScalar(minS + Math.random() * (maxS - minS));
          scene.add(clone);
        });
      },
      undefined,
      () => { /* fallbacks already in scene */ },
    );
  }
}

function gravePosns (): Array<[number,number]> {
  return [[-3.5,-5],[3.2,-4.8],[-5,-7],[4.8,-6.5],[-2,-8],[6,-4],
          [-7,-5],[1.5,-9],[-4,-10],[7,-7],[-8,-8],[5,-10],
          [-6,-3],[2.5,-6],[-3,-12],[8,-9],[-5,4],[6,3],[-7,5],[3,7]];
}
function brokenPosns(): Array<[number,number]> {
  return [[-4,-6],[5,-5],[-9,-4],[8,-11],[-3,6],[4,8]];
}
function crossPosns (): Array<[number,number]> {
  return [[-2,-6],[4,-5],[-6,-9],[7,-8],[-3,5],[5,6],[-8,4]];
}
function treePosns  (): Array<[number,number]> {
  return [[-7,-6],[8,-5],[-10,3],[9,4],[-5,-10],
          [6,-11],[-11,-3],[10,-9],[-8,7],[7,8],[-12,1],[11,2]];
}

function placeFallbackStones(scene: THREE.Scene): void {
  const geo = new THREE.BoxGeometry(0.3, 0.75, 0.1);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2835, roughness: 0.95 });
  const mesh = new THREE.InstancedMesh(geo, mat, 28);
  mesh.castShadow = true;
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2 + (Math.random()-0.5)*0.5;
    const r = 3.5 + Math.random() * 7.5;
    _vec.set(Math.sin(angle)*r, 0.375, -Math.cos(angle)*r);
    _quat.setFromEuler(new THREE.Euler((Math.random()-0.5)*0.2, angle, 0));
    _mat4.compose(_vec, _quat, _scale);
    mesh.setMatrixAt(i, _mat4);
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
}

function placeFallbackTrees(scene: THREE.Scene): void {
  const geo = new THREE.CylinderGeometry(0.07, 0.13, 3.5, 5);
  const mat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 1 });
  treePosns().forEach(([x,z]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, 1.75, z);
    m.castShadow = true;
    scene.add(m);
  });
}

function buildGhoulTemplate(): THREE.Group {
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d0d12, roughness: 0.9 });
  const eyes = new THREE.MeshStandardMaterial({
    color: 0x6ee7b7, emissive: new THREE.Color(0x6ee7b7),
    emissiveIntensity: 2.5, roughness: 0,
  });
  const g = new THREE.Group();
  const shroud = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 7), dark);
  shroud.position.y = 0.45; g.add(shroud);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.1, 6), dark);
  body.position.y = 1.05; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), dark);
  head.position.y = 1.75; g.add(head);
  const eyeGeo = new THREE.SphereGeometry(0.05, 6, 6);
  const eL = new THREE.Mesh(eyeGeo, eyes); eL.position.set(-0.09,1.78,0.19); g.add(eL);
  const eR = new THREE.Mesh(eyeGeo, eyes); eR.position.set( 0.09,1.78,0.19); g.add(eR);
  const armGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.9, 5);
  const aL = new THREE.Mesh(armGeo, dark); aL.position.set(-0.28,1,0); aL.rotation.z= 0.35; g.add(aL);
  const aR = new THREE.Mesh(armGeo, dark); aR.position.set( 0.28,1,0); aR.rotation.z=-0.35; g.add(aR);
  return g;
}

function buildFence(scene: THREE.Scene): void {
  const postGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.4, 4);
  const railGeo = new THREE.BoxGeometry(1.1, 0.025, 0.025);
  const mat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6, metalness: 0.8 });
  const count = 44; const r = ZONE_MID_RADIUS;
  for (let i = 0; i < count; i++) {
    const a  = (i/(count))*Math.PI*2;
    const na = ((i+1)/count)*Math.PI*2;
    const x=Math.sin(a)*r,  z=-Math.cos(a)*r;
    const nx=Math.sin(na)*r, nz=-Math.cos(na)*r;
    const post = new THREE.Mesh(postGeo, mat);
    post.position.set(x, 0.7, z); scene.add(post);
    const rail = new THREE.Mesh(railGeo, mat);
    rail.position.set((x+nx)/2, 1.1, (z+nz)/2); rail.lookAt(nx,1.1,nz); scene.add(rail);
    const rail2 = new THREE.Mesh(railGeo, mat);
    rail2.position.set((x+nx)/2, 0.5, (z+nz)/2); rail2.lookAt(nx,0.5,nz); scene.add(rail2);
  }
}

function buildCrypt(scene: THREE.Scene): void {
  const mat  = new THREE.MeshStandardMaterial({ color: 0x151520, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x000000 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(6,4.5,5), mat);
  body.position.set(0,2.25,-22); body.castShadow=true; scene.add(body);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.1,4.5,2,4), mat);
  roof.position.set(0,5.5,-22); roof.rotation.y=Math.PI/4; scene.add(roof);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(1.6,4,1.6), mat);
  tower.position.set(0,6.5,-22); scene.add(tower);
  const tRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.05,1.2,1.5,4), mat);
  tRoof.position.set(0,9.25,-22); tRoof.rotation.y=Math.PI/4; scene.add(tRoof);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.2,2.2,0.3), dark);
  door.position.set(0,1.1,-19.6); scene.add(door);
  const red = new THREE.PointLight(0x3d0000, 2, 7, 2);
  red.position.set(0,1.5,-20.5); scene.add(red);
}

export function getCamera()  : THREE.PerspectiveCamera | null { return _s?.camera   ?? null; }
export function getRenderer(): THREE.WebGLRenderer    | null { return _s?.renderer ?? null; }
export function getScene()   : THREE.Scene            | null { return _s?.scene    ?? null; }
