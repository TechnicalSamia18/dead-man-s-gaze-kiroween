/**
 * src/ui/titleScreen.ts
 * The title over the closed gate. The first key press or click begins the
 * vigil: it unlocks audio (browsers require a gesture) and opens the gate.
 */

import { unlockAudio } from '../audio/sfx';
import { startIntro } from '../render/intro';

export function initTitleScreen(root: HTMLElement, onBegin: () => void): () => void {
  const el = document.createElement('div');
  el.className = 'title-screen';
  el.innerHTML = `
    <h1>Dead Man's Gaze</h1>
    <p class="title-tag">They only move when you blink.</p>
    <p class="title-prompt">Press any key to enter the graveyard</p>
    <p class="title-keys">Space blink · hold C Grave Sight · A / D look · 1–5 speak a spell · Shift shout</p>
  `;
  root.appendChild(el);

  const begin = (): void => {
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
    el.remove();
  };
}
