/**
 * src/ui/inventory.ts
 * The gemstones you carry. I opens it while you walk the graveyard (the game
 * pauses); I or Esc closes it. One slot per guardian, in its gem's colour:
 * carried, lying where it fell, or still out there.
 *
 * While open it takes every key press (capture phase on window), so nothing
 * reaches the spells, the blink key or the movement keys.
 */

import './inventory.css';
import type { GameState } from '../game/stateMachine';
import { GEM_BEARERS, GEM_COLORS } from '../game/gems';
import { GEMS_TO_OPEN_ALTAR } from '../game/world';
import { CREATURE_NAMES } from './howToPlayContent';

export interface Inventory {
  open(state: GameState): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createInventory(parent: HTMLElement = document.body): Inventory {
  const root = document.createElement('div');
  root.className = 'inv';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Gemstones');
  parent.appendChild(root);
  let open = false;

  const onKey = (e: KeyboardEvent): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'KeyI' || e.code === 'Escape') api.close();
  };

  const render = (state: GameState): void => {
    const slots = GEM_BEARERS.map((kind) => {
      const carried = state.gems.includes(kind);
      const lying = !carried && state.looseGems.some((g) => g.kind === kind);
      const status = carried ? 'Carried' : lying ? 'Lying where it fell' : 'Not found';
      const cls = carried ? 'carried' : lying ? 'lying' : 'missing';
      return `
        <li class="inv-slot ${cls}" style="--gem:${GEM_COLORS[kind] ?? '#888'}">
          <span class="inv-gem" aria-hidden="true">◆</span>
          <span class="inv-name">${CREATURE_NAMES[kind]}</span>
          <span class="inv-status">${status}</span>
        </li>`;
    }).join('');
    const have = state.gems.length;
    const note =
      have >= GEMS_TO_OPEN_ALTAR
        ? 'The altar will let you in.'
        : `The altar opens for ${GEMS_TO_OPEN_ALTAR}. Each guardian carries one.`;
    root.innerHTML = `
      <div class="inv-panel">
        <h2 class="inv-title">Gemstones <span>${have} / ${GEMS_TO_OPEN_ALTAR}</span></h2>
        <ul class="inv-slots">${slots}</ul>
        <p class="inv-note">${note}</p>
        <p class="inv-close">Press <kbd>I</kbd> or <kbd>Esc</kbd> to close</p>
      </div>`;
  };

  const api: Inventory = {
    open(state: GameState): void {
      if (open) return;
      render(state);
      open = true;
      root.hidden = false;
      window.addEventListener('keydown', onKey, { capture: true });
    },
    close(): void {
      if (!open) return;
      open = false;
      root.hidden = true;
      window.removeEventListener('keydown', onKey, { capture: true });
    },
    isOpen: () => open,
    destroy(): void {
      api.close();
      root.remove();
    },
  };
  return api;
}
