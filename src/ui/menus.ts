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
import { ZONES } from '../game/world';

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
    e.prompt.textContent =
      phase === 'DEFEAT' && state.checkpoint !== null
        ? 'Double-blink — or press Enter — to rise where the last guardian fell'
        : 'Double-blink — or press Enter — to keep the vigil again';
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
      `You laid the thing beneath the altar to rest, and it burned away in the first light. ${
        state.bossBlinkCount === 0
          ? 'You never once blinked.'
          : 'You blinked once — and still you held.'
      }`,
    ];
  }
  if (state.defeatCause === 'BOSS') {
    return ['It takes you at the altar.', 'Your eyes closed. Its never did.'];
  }
  return ['They reached the lantern.', `The flame goes out in ${placeName(state)}.`];
}

function placeName(state: GameState): string {
  const name = ZONES.find((z) => z.id === state.zone)?.name;
  return name === undefined ? 'the dark between the graves' : name.replace(/^The /, 'the ');
}
