/**
 * src/ui/pauseScreens.ts
 * While you walk the graveyard: H opens the how-to-play guide, I opens the
 * gemstone inventory. Either one pauses the game (main.ts stops ticking and
 * drops sensor events while `isPaused()`); closing it resumes.
 *
 * Both screens take every key press while open, so the key that closes one
 * never reaches this listener and reopens it.
 */

import type { GameState } from '../game/stateMachine';
import { canPause } from '../game/stateMachine';
import { createHowToPlay } from './howToPlay';
import { createInventory } from './inventory';
import { releaseMovementKeys } from './movementKeys';

export interface PauseScreens {
  isPaused(): boolean;
  destroy(): void;
}

export function initPauseScreens(getState: () => GameState): PauseScreens {
  const guide = createHowToPlay();
  const inventory = createInventory();

  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat || guide.isOpen() || inventory.isOpen()) return;
    if (e.code !== 'KeyH' && e.code !== 'KeyI') return;
    const state = getState();
    if (!canPause(state)) return;
    e.preventDefault();
    releaseMovementKeys(); // a key let go while paused must not stick
    if (e.code === 'KeyH') guide.open();
    else inventory.open(state);
  };
  window.addEventListener('keydown', onKey);

  return {
    isPaused: () => guide.isOpen() || inventory.isOpen(),
    destroy(): void {
      window.removeEventListener('keydown', onKey);
      guide.destroy();
      inventory.destroy();
    },
  };
}
