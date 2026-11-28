/**
 * main.ts — Entry point
 * Wires: KeyboardFallback → EventBus → GameStateMachine → Renderer + Audio
 * Person A will replace KeyboardFallback with live sensor feeds on integration day.
 */

import { initKeyboardFallback } from './input/keyboardFallback';

// Stubs — will be replaced as each module is built
// import { initGame } from './game/stateMachine';
// import { initScene } from './render/graveyardScene';
// import { initAudio } from './audio/audioEngine';
// import { initHUD } from './ui/hud';

function main(): void {
  const cleanup = initKeyboardFallback();

  console.log(
    '%c[Dead Man\'s Gaze] Keyboard fallback active. Sensors will connect on integration day.',
    'color: #6ee7b7; font-weight: bold;'
  );

  // Graceful cleanup on HMR reload (Vite dev mode)
  if (import.meta.hot) {
    import.meta.hot.dispose(cleanup);
  }
}

main();
