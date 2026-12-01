/**
 * src/ui/menus.ts
 * The two ways the night can end, and the way back in.
 *
 *  WIN     Dawn breaks (the scene brightens behind this). Quiet words, then
 *          an invitation to keep the vigil again.
 *  DEFEAT  The dark closes in. Black, then a pair of eyes opens in it.
 *
 * Either screen accepts a double-blink (Enter on keyboard) to restart, once
 * RESTART_DELAY_MS has passed — the state machine enforces the delay too.
 */

import type { GameState } from '../game/stateMachine';
import { RESTART_DELAY_MS } from '../game/stateMachine';

interface EndScreen {
  root: HTMLElement;
  title: HTMLElement;
  line: HTMLElement;
  prompt: HTMLElement;
  shown: '' | 'WIN' | 'DEFEAT';
  promptShown: boolean;
}

let _end: EndScreen | null = null;

export function initMenus(parent: HTMLElement): () => void {
  const root = document.createElement('div');
  root.className = 'end-screen';
  root.setAttribute('role', 'alert');
  root.innerHTML = `
    <div class="end-eyes" aria-hidden="true"><span></span><span></span></div>
    <h2 class="end-title"></h2>
    <p class="end-line"></p>
    <p class="end-prompt">Double-blink — or press Enter — to keep the vigil again</p>
  `;
  parent.appendChild(root);
  const pick = (sel: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(sel);
    if (el === null) throw new Error(`menus: missing ${sel}`);
    return el;
  };
  _end = {
    root,
    title: pick('.end-title'),
    line: pick('.end-line'),
    prompt: pick('.end-prompt'),
    shown: '',
    promptShown: false,
  };
  return () => {
    root.remove();
    _end = null;
  };
}

export function updateMenus(state: GameState): void {
  const e = _end;
  if (e === null) return;
  const phase = state.phase === 'WIN' || state.phase === 'DEFEAT' ? state.phase : '';

  if (phase !== e.shown) {
    e.shown = phase;
    e.promptShown = false;
    e.root.classList.remove('win', 'defeat', 'show', 'prompt');
    if (phase === '') return;

    const [title, line] = words(state);
    e.title.textContent = title;
    e.line.textContent = line;
    e.root.classList.add(phase === 'WIN' ? 'win' : 'defeat');
    void e.root.offsetWidth; // restart the fade
    e.root.classList.add('show');
  }

  if (phase !== '' && !e.promptShown && Date.now() - state.endedAt >= RESTART_DELAY_MS) {
    e.promptShown = true;
    e.root.classList.add('prompt');
  }
}

function words(state: GameState): [string, string] {
  if (state.phase === 'WIN') {
    return [
      'Dawn breaks over Hollow Creek.',
      `The Warden is ash on the wind. ${state.bossBlinkCount === 0 ? 'You never once looked away.' : 'You faltered once — and held.'}`,
    ];
  }
  if (state.defeatCause === 'WARDEN') {
    return ['The Warden takes you.', 'Your eyes closed. His never did.'];
  }
  return [
    'They reached the lantern.',
    `The flame goes out. ${state.wardsSealed} of 5 wards were sealed before the dark came in.`,
  ];
}
