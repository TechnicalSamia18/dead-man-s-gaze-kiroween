/**
 * src/main.ts
 * Entry point — wires EventBus → GameState → Renderer.
 * Person A will add live sensor feeds here on integration day.
 */

import { eventBus } from './input/events';
import type { GameEvent } from './input/events';
import { initKeyboardFallback } from './input/keyboardFallback';
import { initialState, applyEvent, tickState } from './game/stateMachine';
import type { GameState } from './game/stateMachine';
import { initScene, renderFrame } from './render/graveyardScene';
import { initHud, updateHud } from './ui/hud';
import { spawnWave } from './game/ghoulAI';
import { initTitleScreen } from './ui/titleScreen';
import { isIntroDone, skipIntro } from './render/intro';

// ── Bootstrap ──────────────────────────────────────────────────────────────

function main(): void {
  const container = document.getElementById('canvas-container');
  if (container === null) throw new Error('Missing #canvas-container');

  // Init Three.js scene
  const cleanupScene = initScene(container);

  const hudRoot = document.getElementById('hud');
  if (hudRoot === null) throw new Error('Missing #hud');
  const cleanupHud = initHud(hudRoot);

  // Title over the closed gate. Dev only: ?skip (or ?wave=N) jumps straight in.
  const params = new URLSearchParams(location.search);
  const devSkip = import.meta.env.DEV && (params.has('skip') || params.has('wave'));
  const cleanupTitle = devSkip ? (): void => {} : initTitleScreen(hudRoot);
  if (devSkip) skipIntro();

  // Init keyboard fallback (Person A replaces this with live sensors)
  const cleanupKeys = initKeyboardFallback();

  // Game state — single mutable reference, updated atomically
  let state: GameState = initialState();

  // Wire event bus → state machine
  const handleEvent = (event: GameEvent): void => {
    state = applyEvent(state, event);
  };

  eventBus.on('BLINK', handleEvent);
  eventBus.on('DOUBLE_BLINK', handleEvent);
  eventBus.on('LONG_CLOSE', handleEvent);
  eventBus.on('HEAD_YAW', handleEvent);
  eventBus.on('SPELL_SPOKEN', handleEvent);
  eventBus.on('VOLUME', handleEvent);
  eventBus.on('CALIBRATION_DONE', handleEvent);
  eventBus.on('SENSOR_LOST', handleEvent);

  // ── Game loop ──
  let lastNow = performance.now();

  function loop(): void {
    const now = performance.now();
    const delta = Math.min((now - lastNow) / 1000, 0.1); // cap at 100ms
    lastNow = now;

    // Tick continuous time-based state (fear decay, boss timer, fuel regen).
    // Game timestamps (blinks, spells, boss start) are all Date.now()-based.
    state = tickState(state, delta, Date.now());

    // Render
    renderFrame(state);
    updateHud(state);

    // Once you are through the gate and it has slammed, the vigil begins.
    // Calibration is still faked here.
    // TODO: replace with the real calibration screen (startCalibration) in Stage 3
    if (state.phase === 'TITLE' && isIntroDone()) {
      state = applyEvent(state, { type: 'DOUBLE_BLINK', timestamp: Date.now() });
    }
    if (state.phase === 'CALIBRATION' && isIntroDone()) {
      state = applyEvent(state, { type: 'CALIBRATION_DONE', blinkThreshold: 0.4, noiseFloor: 0.1 });
      // Dev only: ?wave=3 starts on a later wave (e.g. to see Whisper-Hounds).
      const wave = Number(params.get('wave'));
      if (import.meta.env.DEV && wave > 0) {
        state = { ...state, ghouls: spawnWave(wave), wardsSealed: Math.min(wave, 4) };
      }
    }

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

  // Cleanup on HMR
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      cleanupScene();
      cleanupHud();
      cleanupTitle();
      cleanupKeys();
      eventBus.off('BLINK', handleEvent);
      eventBus.off('DOUBLE_BLINK', handleEvent);
      eventBus.off('LONG_CLOSE', handleEvent);
      eventBus.off('HEAD_YAW', handleEvent);
      eventBus.off('SPELL_SPOKEN', handleEvent);
      eventBus.off('VOLUME', handleEvent);
      eventBus.off('CALIBRATION_DONE', handleEvent);
      eventBus.off('SENSOR_LOST', handleEvent);
    });
  }
}

main();
