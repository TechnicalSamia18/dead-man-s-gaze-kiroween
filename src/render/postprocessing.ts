/**
 * src/render/postprocessing.ts
 * Full post-processing pipeline using the `postprocessing` library.
 * Everything here reads GameState — it never changes it.
 */

import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  VignetteEffect,
  NoiseEffect,
  ChromaticAberrationEffect,
  OutlineEffect,
  HueSaturationEffect,
  ToneMappingEffect,
  ToneMappingMode,
  BlendFunction,
  KernelSize,
} from 'postprocessing';
import { vignetteFromFear, grainFromFear } from '../game/fearSystem';
import { BOSS_STARE_DURATION_MS } from '../config/constants';
import type { GameState } from '../game/stateMachine';

const THREAT_OUTLINE = 0xf43f5e;

const _caOffset = new THREE.Vector2(0, 0);

interface Pipeline {
  composer: EffectComposer;
  bloom: BloomEffect;
  vignette: VignetteEffect;
  noise: NoiseEffect;
  ca: ChromaticAberrationEffect;
  outline: OutlineEffect;
  hueSat: HueSaturationEffect;
}

let _pipeline: Pipeline | null = null;

// ── Init ───────────────────────────────────────────────────────────────────

export function initPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): EffectComposer {
  // Half-float buffers keep emissive values above 1.0, so bloom can pick out
  // only the eyes, runes and lantern instead of the whole moonlit scene.
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new BloomEffect({
    intensity: 1.6,
    luminanceThreshold: 0.85,
    luminanceSmoothing: 0.3,
    mipmapBlur: true,
  });

  // Crimson threat outlines — shown only in Grave Sight or while REVEAL is active.
  const outline = new OutlineEffect(scene, camera, {
    edgeStrength: 4,
    visibleEdgeColor: THREAT_OUTLINE,
    hiddenEdgeColor: THREAT_OUTLINE,
    kernelSize: KernelSize.SMALL,
    blur: true,
    xRay: true,
  });
  outline.blendMode.opacity.value = 0;

  // Grave Sight drains colour from the world.
  const hueSat = new HueSaturationEffect({ saturation: 0 });

  const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.6 });

  const noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true });
  noise.blendMode.opacity.value = 0.06;

  const ca = new ChromaticAberrationEffect();
  _caOffset.set(0, 0);
  ca.offset = _caOffset;

  // Filmic tone mapping: HDR moonlight and lamp glow roll off instead of clipping.
  const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.AGX });

  composer.addPass(new EffectPass(camera, outline, bloom));
  composer.addPass(new EffectPass(camera, toneMapping, hueSat, vignette, noise, ca));

  _pipeline = { composer, bloom, vignette, noise, ca, outline, hueSat };
  return composer;
}

// ── Outline selection (ghoulVisuals adds meshes of true threats) ───────────

export function addToOutline(root: THREE.Object3D): void {
  if (_pipeline === null) return;
  const selection = _pipeline.outline.selection;
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) selection.add(child);
  });
}

export function removeFromOutline(root: THREE.Object3D): void {
  if (_pipeline === null) return;
  const selection = _pipeline.outline.selection;
  root.traverse((child) => {
    selection.delete(child);
  });
}

// ── Per-frame update ───────────────────────────────────────────────────────

export function updatePostProcessing(state: GameState, elapsed: number): void {
  if (_pipeline === null) return;
  const { vignette, noise, bloom, outline, hueSat } = _pipeline;
  const bossProgress =
    state.phase === 'BOSS' ? 1 - state.bossTimerRemaining / BOSS_STARE_DURATION_MS : 0;

  // Vignette driven by fear
  const vig = vignetteFromFear(state.fearLevel);
  vignette.offset = 0.32 - vig * 0.12;
  vignette.darkness = 0.55 + vig * 0.4;

  // Threat outlines: Grave Sight or REVEAL
  const showOutline = state.graveSightActive || state.revealUntil > Date.now();
  outline.blendMode.opacity.value = showOutline ? 0.85 + Math.sin(elapsed * 4) * 0.15 : 0;

  // Grave Sight desaturation
  hueSat.saturation = state.graveSightActive ? -0.65 : 0;

  // Grain
  if (state.graveSightActive) {
    noise.blendMode.opacity.value = 0.14;
  } else if (state.phase === 'BOSS') {
    noise.blendMode.opacity.value = 0.12 + bossProgress * 0.25;
  } else {
    noise.blendMode.opacity.value = grainFromFear(state.fearLevel);
  }

  // Bloom
  if (state.graveSightActive) {
    bloom.intensity = 2.2 + Math.sin(elapsed * 3) * 0.3;
  } else if (state.phase === 'BOSS') {
    bloom.intensity = 1.6 + bossProgress * 1.5 + Math.sin(elapsed * 10) * 0.4;
  } else {
    bloom.intensity = 1.6 + Math.sin(elapsed * 2) * 0.12;
  }

  // Chromatic aberration — boss only, spikes after the first blink
  if (state.phase === 'BOSS') {
    const v = bossProgress * 0.005 + state.bossBlinkCount * 0.005 + Math.sin(elapsed * 9) * 0.001;
    _caOffset.set(v, v * 0.6);
  } else {
    _caOffset.set(0, 0);
  }
}

export function resizeComposer(width: number, height: number): void {
  _pipeline?.composer.setSize(width, height);
}

export function renderComposer(delta: number): void {
  _pipeline?.composer.render(delta);
}

export function disposePostProcessing(): void {
  _pipeline?.composer.dispose();
  _pipeline = null;
}
