/**
 * src/ui/bossEyes.ts
 * At the altar the thing's eyes fill the top of your screen: two huge burning
 * slits, close enough to feel. They open as it climbs out of the earth, never
 * blink, stare harder the closer it gets, flare when it lunges, and the pupils
 * widen while you look away. Gone at dawn.
 *
 * Reads GameState only; each frame writes a few CSS custom properties.
 */

import './bossEyes.css';
import type { GameState } from '../game/stateMachine';
import { BOSS_RISE_MS, BOSS_START_DISTANCE, bossInGaze } from '../game/bossFight';

let _root: HTMLElement | null = null;
let _shown = false;

export function initBossEyes(parent: HTMLElement): () => void {
  const root = document.createElement('div');
  root.className = 'boss-eyes';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="boss-eye left"><div class="boss-pupil"></div></div>
    <div class="boss-eye right"><div class="boss-pupil"></div></div>`;
  parent.appendChild(root);
  _root = root;
  _shown = false;
  return () => {
    root.remove();
    _root = null;
  };
}

export function updateBossEyes(state: GameState): void {
  const root = _root;
  if (root === null) return;
  const show = state.phase === 'BOSS';
  if (show !== _shown) {
    _shown = show;
    root.classList.toggle('show', show);
  }
  if (!show) return;

  const now = Date.now();
  // Opening as it rises out of the earth.
  const start = state.bossTimerStart ?? now;
  const open = Math.min(1, Math.max(0, 1 - (start - now) / BOSS_RISE_MS));
  // Closer = bigger, brighter.
  const near = Math.min(1, Math.max(0, 1 - state.bossDistance / BOSS_START_DISTANCE));
  const lunge = Math.max(0, 1 - (now - state.bossSurgeAt) / 700);
  const watched = bossInGaze(state);
  // A slow, hungry tremble.
  const t = now / 1000;
  const shake = (0.6 + near * 2.4 + lunge * 6) * Math.sin(t * 23) * Math.sin(t * 7.3);

  root.style.setProperty('--open', String(open));
  root.style.setProperty('--near', String(near));
  root.style.setProperty('--lunge', String(lunge));
  root.style.setProperty('--pupil', watched ? '0.28' : '0.6');
  root.style.setProperty('--shake', `${shake.toFixed(2)}px`);
}
