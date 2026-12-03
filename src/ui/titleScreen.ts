/**
 * src/ui/titleScreen.ts
 * The title over the closed gate. Enter (or a click) begins the vigil: it
 * unlocks audio (browsers require a gesture) and opens the gate.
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
    <p class="title-prompt">Press Enter to enter the graveyard</p>
    <button class="title-help" type="button">Press <kbd>H</kbd> — how to play</button>
    <p class="title-keys">W S walk · A D step · ← → or mouse turn · Shift run · Space blink · hold C Grave Sight · 1–5 speak a spell · Shift + 1–5 shout · H how to play · I gemstones</p>
  `;
  root.appendChild(el);
  const guide = createHowToPlay();

  let begun = false;
  const begin = (e: Event): void => {
    if (begun) return;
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
    begun = true;
    guide.destroy();
    unlockAudio();
    onBegin(); // inside the gesture: the mic and camera may only start from one
    startIntro();
    el.classList.add('gone');
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', begin);
    window.setTimeout(() => el.remove(), 2500);
  };
  // Enter begins; H opens the guide. Other keys do nothing on the title.
  const onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyH') begin(e);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointerdown', begin);

  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', begin);
    guide.destroy();
    el.remove();
  };
}
