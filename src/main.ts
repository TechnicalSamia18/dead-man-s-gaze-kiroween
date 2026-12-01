/**
 * src/main.ts
 * Entry point — wires Senses (webcam, mic, keyboard) → EventBus → GameState → Renderer.
 */

import { eventBus } from './input/events';
import type { GameEvent } from './input/events';
import { initKeyboardFallback } from './input/keyboardFallback';
import { initialState, applyEvent, tickState } from './game/stateMachine';
import type { GameState } from './game/stateMachine';
import { initScene, renderFrame } from './render/graveyardScene';
import { initHud, updateHud, showHeard } from './ui/hud';
import { setTranscriptListener } from './input/voice/speechAdapter';
import { initMenus, updateMenus } from './ui/menus';
import { updateStateSounds } from './audio/stateSounds';
import { spawnWave } from './game/ghoulAI';
import { enterBoss } from './game/bossFight';
import { posterState, posterCamera, showPosterTitle } from './dev/poster';
import { updateLineup, lineupState } from './dev/lineup';
import { initTitleScreen } from './ui/titleScreen';
import { isIntroDone, skipIntro } from './render/intro';
import { runCalibration } from './ui/calibrationScreen';
import { unlockAudio } from './audio/sfx';
import { startVision, stopVision } from './input/vision/visionAdapter';
import { startVoice, stopVoice } from './input/voice/voiceController';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

// ── Bootstrap ──────────────────────────────────────────────────────────────

function main(): void {
  const container = document.getElementById('canvas-container');
  if (container === null) throw new Error('Missing #canvas-container');

  // Init Three.js scene
  const cleanupScene = initScene(container);

  const hudEl = document.getElementById('hud');
  if (hudEl === null) throw new Error('Missing #hud');
  const hudRoot: HTMLElement = hudEl;
  const cleanupHud = initHud(hudRoot);
  // End screens sit outside #hud: the HUD hides itself when the night ends.
  const cleanupMenus = initMenus(document.body);

  // ── Senses: webcam (blinks, head turn) and mic (spells, volume) ──
  // The keyboard fallback is always on, so the game plays with or without them.
  const cleanupKeys = initKeyboardFallback();
  let cameraLost = false;
  let visionReady: Promise<boolean> | null = null;
  const onSensorLost = (e: GameEvent): void => {
    if (e.type === 'SENSOR_LOST' && e.sensor === 'camera') cameraLost = true;
  };
  eventBus.on('SENSOR_LOST', onSensorLost);
  /** Must run inside a click/key press: the mic (and audio) only start from one. */
  // Show what the mic hears, so a spoken word never vanishes silently.
  setTranscriptListener((heard) => {
    if (!heard.alreadyCast) showHeard(heard.transcript, heard.isFinal, heard.match !== null);
  });
  const startSenses = (): void => {
    if (visionReady !== null) return;
    void startVoice();
    visionReady = startVision().then(
      () => !cameraLost,
      () => false,
    );
  };

  // Title over the closed gate; its key press starts the senses and the gate.
  // Dev only: ?skip (or ?wave=N) jumps straight in; senses start on the first key/click.
  const params = new URLSearchParams(location.search);
  const devSkip =
    import.meta.env.DEV &&
    (params.has('skip') ||
      params.has('wave') ||
      params.has('boss') ||
      params.has('poster') ||
      params.has('lineup'));
  const poster = import.meta.env.DEV && params.has('poster');
  const lineup = import.meta.env.DEV && params.has('lineup');
  if (poster) showPosterTitle();
  const cleanupTitle = devSkip ? (): void => {} : initTitleScreen(hudRoot, startSenses);
  if (devSkip) {
    skipIntro();
    const firstGesture = (): void => {
      unlockAudio();
      startSenses();
    };
    window.addEventListener('keydown', firstGesture, { once: true });
    window.addEventListener('pointerdown', firstGesture, { once: true });
  }
  let calibrationStarted = false;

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
  /** The state as of the last cue check — events between frames are caught next frame. */
  let heard: GameState = state;

  function loop(): void {
    const now = performance.now();
    const delta = Math.min((now - lastNow) / 1000, 0.1); // cap at 100ms
    lastNow = now;

    // Tick continuous time-based state (fear decay, boss timer, fuel regen).
    // Game timestamps (blinks, spells, boss start) are all Date.now()-based.
    state = tickState(state, delta, Date.now());

    // Render
    if (poster) posterCamera();
    if (lineup) updateLineup();
    renderFrame(state);
    updateHud(state);
    updateMenus(state);
    updateStateSounds(heard, state);
    heard = state;

    // Once you are through the gate and it has slammed: calibrate, then the vigil begins.
    if (state.phase === 'TITLE' && isIntroDone()) {
      state = applyEvent(state, { type: 'DOUBLE_BLINK', timestamp: Date.now() });
    }
    if (state.phase === 'CALIBRATION' && isIntroDone() && !calibrationStarted) {
      calibrationStarted = true;
      if (devSkip) {
        state = applyEvent(state, {
          type: 'CALIBRATION_DONE',
          blinkThreshold: 0.5,
          noiseFloor: 0.25,
        });
        // Dev only: ?wave=3 starts on a later wave (e.g. to see Whisper-Hounds).
        const wave = Number(params.get('wave'));
        if (wave > 0) {
          state = { ...state, ghouls: spawnWave(wave), wardsSealed: Math.min(wave, 4) };
        }
        // Dev only: ?boss starts at the Warden's staring contest.
        if (params.has('boss')) state = enterBoss({ ...state, wardsSealed: 5 }, Date.now());
        // Dev only: ?poster stages the key-art shot.
        if (poster) state = posterState(state);
        if (lineup) state = lineupState(state);
      } else {
        // Give the camera a few seconds to come up (it was asked for at the title).
        const ready = visionReady ?? Promise.resolve(false);
        void Promise.race([ready, wait(6000).then(() => false)]).then((ok) =>
          runCalibration(hudRoot, ok && !cameraLost),
        );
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
      cleanupMenus();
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
      eventBus.off('SENSOR_LOST', onSensorLost);
      setTranscriptListener(null);
      stopVision();
      stopVoice();
    });
  }
}

main();
