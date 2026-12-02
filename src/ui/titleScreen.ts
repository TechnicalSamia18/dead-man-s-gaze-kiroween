/**
 * src/ui/titleScreen.ts
 * The title over the closed gate. Enter (or a click) begins the vigil: it
 * unlocks audio (browsers require a gesture) and opens the gate.
 */

import { unlockAudio } from '../audio/sfx';
import { startIntro } from '../render/intro';

export function initTitleScreen(root: HTMLElement, onBegin: () => void): () => void {
  const el = document.createElement('div');
  el.className = 'title-screen';
  el.innerHTML = `
    <h1>Dead Man's Gaze</h1>
    <p class="title-tag">They only move when you blink.</p>
    <p class="title-prompt">Press Enter to enter the graveyard</p>
    <p class="title-keys">↑ ↓ walk · ← → step · A / D turn · Shift run · Space blink · hold C Grave Sight · 1–5 speak a spell · Shift + 1–5 shout</p>
  `;
  root.appendChild(el);

  let begun = false;
  const begin = (): void => {
    if (begun) return;
    begun = true;
    unlockAudio();
    onBegin(); // inside the gesture: the mic and camera may only start from one
    startIntro();
    el.classList.add('gone');
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', begin);
    window.setTimeout(() => el.remove(), 2500);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') begin();
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointerdown', begin);

  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', begin);
    el.remove();
  };
}
