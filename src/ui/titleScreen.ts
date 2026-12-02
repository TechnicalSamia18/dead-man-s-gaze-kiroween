/**
 * src/ui/titleScreen.ts
 * The title over the closed gate. The first key press or click begins the
 * vigil: it unlocks audio (browsers require a gesture) and opens the gate.
 */

import { unlockAudio } from '../audio/sfx';
import { startIntro } from '../render/intro';
import { createHowToPlay } from './howToPlay';

export function initTitleScreen(root: HTMLElement, onBegin: () => void): () => void {
  const el = document.createElement('div');
  el.className = 'title-screen';
  el.innerHTML = `
    <h1>Dead Man's Gaze</h1>
    <p class="title-tag">They only move when you blink.</p>
    <p class="title-prompt">Press any key to enter the graveyard</p>
    <button class="title-help" type="button">Press <kbd>H</kbd> — how to play</button>
    <p class="title-keys">↑ ↓ walk · ← → step · A / D turn · Space blink · hold C Grave Sight · Enter double blink · 1–5 speak a spell · Shift shout</p>
  `;
  root.appendChild(el);
  const guide = createHowToPlay();

  const begin = (e: Event): void => {
    // The guide handles its own keys while open; H or the hint opens it without starting.
    if (guide.isOpen()) return;
    if (e instanceof KeyboardEvent && e.code === 'KeyH') {
      e.preventDefault();
      if (!e.repeat) guide.open();
      return;
    }
    if (e.target instanceof Element && e.target.closest('.title-help') !== null) {
      e.preventDefault(); // keep focus in the guide, not on the hint
      guide.open();
      return;
    }
    guide.destroy();
    unlockAudio();
    onBegin(); // inside the gesture: the mic and camera may only start from one
    startIntro();
    el.classList.add('gone');
    window.removeEventListener('keydown', begin);
    window.removeEventListener('pointerdown', begin);
    window.setTimeout(() => el.remove(), 2500);
  };
  window.addEventListener('keydown', begin);
  window.addEventListener('pointerdown', begin);

  return () => {
    window.removeEventListener('keydown', begin);
    window.removeEventListener('pointerdown', begin);
    guide.destroy();
    el.remove();
  };
}
