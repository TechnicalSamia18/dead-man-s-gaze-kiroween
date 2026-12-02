/**
 * src/ui/howToPlay.ts
 * The how-to-play guide: a dialog over the title screen, one short section at
 * a time. The words come from howToPlayContent.ts and section navigation from
 * howToPlayNav.ts (both pure, both tested).
 *
 * While the guide is open it handles every key and pointer press itself, in
 * the capture phase on `window`, so nothing reaches the title screen (which
 * starts the game on any key or click), the keyboard fallback or the movement
 * keys. It never touches the camera, the mic or audio.
 */
import './howToPlay.css';
import { buildGuide } from './howToPlayContent';
import type { GuideLine, Section } from './howToPlayContent';
import { guideAction, nextIndex } from './howToPlayNav';

export interface HowToPlay {
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

/** After closing, give input back to the game after this long even without a keyup. */
const RELEASE_AFTER_MS = 1000;

interface Built {
  readonly root: HTMLElement;
  readonly tabs: readonly HTMLButtonElement[];
  readonly panels: readonly HTMLElement[];
  readonly closeButton: HTMLButtonElement;
  readonly live: HTMLElement;
  readonly sections: readonly Section[];
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderLine(line: GuideLine): HTMLLIElement {
  const li = el('li', 'htp-line');
  if (line.lead !== undefined) {
    const lead = el('strong', 'htp-lead', line.lead.text);
    if (line.lead.color !== undefined) {
      lead.classList.add('htp-word');
      lead.style.color = line.lead.color;
    }
    li.appendChild(lead);
  }
  if (line.keys !== undefined && line.keys.length > 0) {
    const keys = el('span', 'htp-keys');
    for (const k of line.keys) keys.appendChild(el('kbd', undefined, k));
    li.appendChild(keys);
  }
  li.appendChild(el('span', 'htp-text', line.text));
  return li;
}

function build(parent: HTMLElement): Built {
  const sections = buildGuide();
  const root = el('div', 'htp');
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'htp-title');

  const panel = el('div', 'htp-panel');
  const title = el('h2', 'htp-title', 'How to play');
  title.id = 'htp-title';
  panel.appendChild(title);

  const tablist = el('div', 'htp-tabs');
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'Sections');
  panel.appendChild(tablist);

  const tabs: HTMLButtonElement[] = [];
  const panels: HTMLElement[] = [];
  sections.forEach((section) => {
    const tab = el('button', 'htp-tab', section.title);
    tab.type = 'button';
    tab.id = `htp-tab-${section.id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `htp-panel-${section.id}`);
    tablist.appendChild(tab);
    tabs.push(tab);

    const body = el('section', 'htp-section');
    body.id = `htp-panel-${section.id}`;
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('aria-labelledby', tab.id);
    body.appendChild(el('h3', 'htp-heading', section.title));
    const list = el('ul', 'htp-lines');
    for (const line of section.lines) list.appendChild(renderLine(line));
    body.appendChild(list);
    panel.appendChild(body);
    panels.push(body);
  });

  const foot = el('div', 'htp-foot');
  foot.appendChild(el('span', 'htp-hint', '← → sections · Esc or H to close'));
  const closeButton = el('button', 'htp-close', 'Close');
  closeButton.type = 'button';
  foot.appendChild(closeButton);
  panel.appendChild(foot);

  const live = el('div', 'htp-sr');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  panel.appendChild(live);

  root.appendChild(panel);
  parent.appendChild(root);
  return { root, tabs, panels, closeButton, live, sections };
}

export function createHowToPlay(parent: HTMLElement = document.body): HowToPlay {
  let built: Built | null = null;
  let index = 0;
  let open = false;
  let listening = false;
  let releaseTimer = 0;
  let returnFocus: Element | null = null;

  const select = (next: number, announce: boolean): void => {
    if (built === null) return;
    index = nextIndex(next, 'none', built.sections.length);
    built.tabs.forEach((tab, i) => {
      const on = i === index;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    built.panels.forEach((p, i) => {
      p.hidden = i !== index;
    });
    if (announce) {
      const section = built.sections[index];
      built.live.textContent = `Section ${index + 1} of ${built.sections.length}: ${section?.title ?? ''}`;
    }
  };

  const focusables = (): HTMLElement[] => {
    if (built === null) return [];
    const tab = built.tabs[index];
    return tab === undefined ? [built.closeButton] : [tab, built.closeButton];
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    // A held key repeats: never let a repeat close the guide (and the next
    // repeat start the game).
    if (!open || built === null || e.repeat) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      const items = focusables();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const step = e.shiftKey ? -1 : 1;
      const target = items[(at + step + items.length) % items.length];
      target?.focus();
      return;
    }
    const action = guideAction(e.key);
    if (action === 'none') return; // Enter/Space still activate the focused button
    e.preventDefault();
    if (action === 'close') {
      api.close();
      return;
    }
    select(nextIndex(index, action, built.sections.length), true);
    built.tabs[index]?.focus();
  };

  const swallow = (e: Event): void => {
    e.stopImmediatePropagation();
    // A click on the backdrop or on text must not move focus out of the dialog;
    // buttons still take focus and their click as usual.
    if (open && !(e.target instanceof Element && e.target.closest('.htp button') !== null)) {
      e.preventDefault();
    }
  };

  /** After closing, the key that closed it is released here, then input goes back to the game. */
  const onKeyUp = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    if (!open) unlisten();
  };

  const listen = (): void => {
    window.clearTimeout(releaseTimer);
    if (listening) return;
    listening = true;
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('pointerdown', swallow, { capture: true });
  };

  const unlisten = (): void => {
    window.clearTimeout(releaseTimer);
    if (!listening) return;
    listening = false;
    window.removeEventListener('keydown', onKeyDown, { capture: true });
    window.removeEventListener('keyup', onKeyUp, { capture: true });
    window.removeEventListener('pointerdown', swallow, { capture: true });
  };

  const api: HowToPlay = {
    open(): void {
      if (open) return;
      if (built === null) {
        built = build(parent);
        built.tabs.forEach((tab, i) => {
          tab.addEventListener('click', () => {
            select(i, true);
            tab.focus();
          });
        });
        built.closeButton.addEventListener('click', () => api.close());
      }
      open = true;
      returnFocus = document.activeElement;
      listen();
      built.root.hidden = false;
      select(index, true);
      built.tabs[index]?.focus();
    },
    close(): void {
      if (!open || built === null) return;
      open = false;
      built.root.hidden = true;
      built.live.textContent = '';
      if (returnFocus instanceof HTMLElement) returnFocus.focus();
      returnFocus = null;
      // Keep swallowing until the key that closed the guide is released (its
      // repeats included), so it never reaches the title screen. Closed by a
      // click, or if the keyup never comes (focus lost): release shortly anyway.
      window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(unlisten, RELEASE_AFTER_MS);
    },
    isOpen(): boolean {
      return open;
    },
    destroy(): void {
      window.clearTimeout(releaseTimer);
      unlisten();
      open = false;
      built?.root.remove();
      built = null;
    },
  };
  return api;
}
