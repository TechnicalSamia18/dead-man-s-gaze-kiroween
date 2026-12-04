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
import { RESTART_DELAY_MS, WIN_RESTART_DELAY_MS } from '../game/stateMachine';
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

/**
 * The ending, told once you win. The screen waits a few seconds first so the
 * sunrise can be seen; then these lines fade in one by one (hud.css).
 */
const ENDING_STORY: readonly string[] = [
  'The first light touches the altar. The thing beneath it burns away into embers, and the ground closes over the place where it slept.',
  'The five stones go dark in my hands. Whatever they were holding is free now.',
  'Behind me, the gate of Hollow Creek creaks open on its own.',
  'By the broken chapel an old gravekeeper lifts his lantern to me. Then he is gone. Elias Vance can rest at last: his vigil is over.',
  "I walk out into the morning. I don't look back. And I don't blink until I'm through the gate.",
];
/** The ending story starts after the sunrise (hud.css delays) and runs this long. */
const WIN_PROMPT_MS = WIN_RESTART_DELAY_MS;

export function initMenus(parent: HTMLElement): () => void {
  const root = document.createElement('div');
  root.className = 'end-screen';
  root.setAttribute('role', 'alert');
  root.innerHTML = `
    <div class="end-eyes" aria-hidden="true"><span></span><span></span></div>
    <h2 class="end-title"></h2>
    <p class="end-line"></p>
    <div class="end-story">${ENDING_STORY.map((l) => `<p>${l}</p>`).join('')}</div>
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

  // After a win, the way back in is offered only once the story has been told.
  const promptAfter = phase === 'WIN' ? WIN_PROMPT_MS : RESTART_DELAY_MS;
  if (phase !== '' && !e.promptShown && Date.now() - state.endedAt >= promptAfter) {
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
