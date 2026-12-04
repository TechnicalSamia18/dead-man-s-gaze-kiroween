/**
 * src/main.ts
 * Entry point — wires Senses (webcam, mic, keyboard) → EventBus → GameState → Renderer.
 */

import { eventBus } from './input/events';
import type { GameEvent } from './input/events';
import { initKeyboardFallback } from './input/keyboardFallback';
import { initialState, applyEvent, tickState, resumeAfterPause } from './game/stateMachine';
import type { GameState } from './game/stateMachine';
import { initScene, renderFrame } from './render/graveyardScene';
import { initHud, updateHud, showHeard } from './ui/hud';
import { initMenus, updateMenus } from './ui/menus';
import { initMonologue, updateMonologue } from './ui/monologue';
import { updateStateSounds } from './audio/stateSounds';
import { enterBoss } from './game/bossFight';
import { NO_INTENT } from './game/stateMachine';
import type { GhoulState } from './game/ghoulAI';
import { ALTAR_STAND } from './game/world';
import { initMovementKeys, readIntent, releaseMouse } from './ui/movementKeys';
import { posterState, posterCamera, showPosterTitle } from './dev/poster';
import { updateLineup, lineupState } from './dev/lineup';
import { initTitleScreen } from './ui/titleScreen';
import { initPauseScreens } from './ui/pauseScreens';
import { initBossEyes, updateBossEyes } from './ui/bossEyes';
import { isIntroDone, skipIntro } from './render/intro';
import { runCalibration } from './ui/calibrationScreen';
import { unlockAudio } from './audio/sfx';
import { startVision, stopVision } from './input/vision/visionAdapter';
import { onSpeechHeard, startVoice, stopVoice } from './input/voice/voiceController';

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
  const cleanupMonologue = initMonologue(document.body);
  const cleanupBossEyes = initBossEyes(document.body);

  // ── Senses: webcam (blinks, head turn) and mic (spells, volume) ──
  // The keyboard fallback is always on, so the game plays with or without them.
  const cleanupKeys = initKeyboardFallback();
  // Click to capture the mouse for looking: only while you walk or face the boss.
  const cleanupMovement = initMovementKeys(
    () => (state.phase === 'PLAY' || state.phase === 'BOSS') && !pause.isPaused(),
  );
  let cameraLost = false;
  let visionReady: Promise<boolean> | null = null;
  const onSensorLost = (e: GameEvent): void => {
    if (e.type === 'SENSOR_LOST' && e.sensor === 'camera') cameraLost = true;
  };
  eventBus.on('SENSOR_LOST', onSensorLost);
  /** Must run inside a click/key press: the mic (and audio) only start from one. */
  // Show what the mic hears, so a spoken word never vanishes silently.
  const offHeard = onSpeechHeard(showHeard);
  const startSenses = (): void => {
    if (visionReady !== null) return;
    void startVoice();
    visionReady = startVision().then(
      () => !cameraLost,
      () => false,
    );
  };

  // Title over the closed gate; its key press starts the senses and the gate.
  // Dev only: ?skip, ?altar, ?boss, ?poster, ?lineup jump straight in; senses start on the first key/click.
  const params = new URLSearchParams(location.search);
  const devSkip =
    import.meta.env.DEV && ['skip', 'altar', 'boss', 'poster', 'lineup'].some((p) => params.has(p));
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
  /** Dev photo sets (?poster, ?lineup): creatures held exactly where they were placed. */
  let frozenCast: readonly GhoulState[] | null = null;

  // Game state — single mutable reference, updated atomically
  let state: GameState = initialState();

  // H (how to play) and I (gemstones) pause the game while you walk.
  const pause = initPauseScreens(() => state);
  /** When the current pause began; 0 while playing. */
  let pausedSince = 0;

  // Wire event bus → state machine
  const handleEvent = (event: GameEvent): void => {
    // Paused: blinks, spells and head turns don't count. Opening your eyes
    // still does, so Grave Sight never sticks on.
    if (pause.isPaused() && !(event.type === 'LONG_CLOSE' && !event.active)) return;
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

    // Paused (guide or inventory open): the world holds still. On resume every
    // running timer is pushed on by the pause, so nothing ran out meanwhile.
    const paused = pause.isPaused();
    if (paused && pausedSince === 0) pausedSince = Date.now();
    if (!paused && pausedSince !== 0) {
      state = resumeAfterPause(state, Date.now() - pausedSince);
      pausedSince = 0;
    }

    // Tick continuous time-based state: walking, creatures, fear, the altar, the boss.
    // Game timestamps (blinks, spells, boss start) are all Date.now()-based.
    if (!paused) {
      state = tickState(state, delta, Date.now(), frozenCast === null ? readIntent() : NO_INTENT);
    }
    // The night is over: give the mouse back.
    if ((state.phase === 'WIN' || state.phase === 'DEFEAT') && document.pointerLockElement !== null) {
      releaseMouse();
    }
    if (frozenCast !== null) state = { ...state, ghouls: frozenCast }; // dev photo sets hold still

    // Render
    if (poster) posterCamera();
    if (lineup) updateLineup();
    renderFrame(state);
    updateHud(state);
    updateMenus(state);
    updateMonologue(state);
    updateBossEyes(state);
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
        // Dev only: ?altar starts on the last stretch of the way, ?boss at the fight.
        if (params.has('altar')) state = { ...state, player: { x: 4, z: -188, heading: 0.2 } };
        // Dev only: ?skip&at=x,z,heading drops you anywhere (e.g. at=-24,-80,-0.8).
        const spot = params.get('at')?.split(',').map(Number);
        if (spot !== undefined && spot.length >= 2 && spot.every(Number.isFinite)) {
          state = { ...state, player: { x: spot[0] ?? 0, z: spot[1] ?? 0, heading: spot[2] ?? 0 } };
        }
        if (params.has('boss')) {
          state = enterBoss({ ...state, player: { ...ALTAR_STAND, heading: 0 } }, Date.now());
        }
        // Dev only: ?poster stages the key-art shot, ?lineup the creature check.
        if (poster) state = posterState(state);
        if (lineup) state = lineupState(state);
        if (poster || lineup) frozenCast = state.ghouls;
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
      cleanupMonologue();
      cleanupBossEyes();
      cleanupTitle();
      pause.destroy();
      cleanupKeys();
      cleanupMovement();
      eventBus.off('BLINK', handleEvent);
      eventBus.off('DOUBLE_BLINK', handleEvent);
      eventBus.off('LONG_CLOSE', handleEvent);
      eventBus.off('HEAD_YAW', handleEvent);
      eventBus.off('SPELL_SPOKEN', handleEvent);
      eventBus.off('VOLUME', handleEvent);
      eventBus.off('CALIBRATION_DONE', handleEvent);
      eventBus.off('SENSOR_LOST', handleEvent);
      eventBus.off('SENSOR_LOST', onSensorLost);
      offHeard();
      stopVision();
      stopVoice();
    });
  }
}

main();
