/**
 * src/render/postprocessing.ts
 * Full post-processing pipeline using the `postprocessing` library.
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
} from 'postprocessing';
import { vignetteFromFear, grainFromFear } from '../game/fearSystem';
import type { GameState } from '../game/stateMachine';

const _caOffset = new THREE.Vector2(0, 0);

interface Pipeline {
  composer: EffectComposer;
  bloom: BloomEffect;
  vignette: VignetteEffect;
  noise: NoiseEffect;
  ca: ChromaticAberrationEffect;
}

let _pipeline: Pipeline | null = null;

// ── Init ───────────────────────────────────────────────────────────────────

export function initPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): EffectComposer {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  // Bloom — lantern and ghoul eyes glow into the fog
  const bloom = new BloomEffect({
    intensity: 2.0,
    luminanceThreshold: 0.2,
    luminanceSmoothing: 0.5,
    mipmapBlur: true,
  });

  // Vignette — darkness closing in from edges
  const vignette = new VignetteEffect({
    offset: 0.3,
    darkness: 0.6,
  });

  // Film grain
  const noise = new NoiseEffect({ premultiply: true });
  noise.blendMode.opacity.value = 0.06;

  // Chromatic aberration — boss only
  const ca = new ChromaticAberrationEffect();
  _caOffset.set(0.0, 0.0);
  ca.offset = _caOffset;

  composer.addPass(new EffectPass(camera, bloom));
  composer.addPass(new EffectPass(camera, vignette, noise, ca));

  _pipeline = { composer, bloom, vignette, noise, ca };
  return composer;
}

// ── Per-frame update ───────────────────────────────────────────────────────

export function updatePostProcessing(state: GameState, elapsed: number): void {
  if (_pipeline === null) return;
  const { vignette, noise, ca, bloom } = _pipeline;

  // Vignette driven by fear
  const vig = vignetteFromFear(state.fearLevel);
  vignette.uniforms.get('offset')!.value = 0.32 - vig * 0.12;
  vignette.uniforms.get('darkness')!.value = 0.55 + vig * 0.4;

  // Grain
  if (state.graveSightActive) {
    noise.blendMode.opacity.value = 0.14;
  } else if (state.phase === 'BOSS') {
    const p = 1 - state.bossTimerRemaining / 12000;
    noise.blendMode.opacity.value = 0.12 + p * 0.25;
  } else {
    noise.blendMode.opacity.value = grainFromFear(state.fearLevel);
  }

  // Bloom
  if (state.graveSightActive) {
    bloom.intensity = 2.6 + Math.sin(elapsed * 3) * 0.3;
  } else if (state.phase === 'BOSS') {
    const p = 1 - state.bossTimerRemaining / 12000;
    bloom.intensity = 2.0 + p * 1.5 + Math.sin(elapsed * 10) * 0.4;
  } else {
    bloom.intensity = 2.0 + Math.sin(elapsed * 2) * 0.15;
  }

  // Chromatic aberration — boss only
  if (state.phase === 'BOSS') {
    const p = 1 - state.bossTimerRemaining / 12000;
    const blink = state.bossBlinkCount * 0.005;
    const v = p * 0.005 + blink + Math.sin(elapsed * 9) * 0.001;
    _caOffset.set(v, v * 0.6);
  } else {
    _caOffset.set(0, 0);
  }
}

export function resizeComposer(width: number, height: number): void {
  _pipeline?.composer.setSize(width, height);
}

export function getComposer(): EffectComposer | null {
  return _pipeline?.composer ?? null;
}
