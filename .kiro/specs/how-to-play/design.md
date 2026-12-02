# How to Play — Design

**Files (new):** `src/ui/howToPlayContent.ts` (pure), `src/ui/howToPlayNav.ts` (pure), `src/ui/howToPlay.ts` (DOM overlay), `src/ui/howToPlay.css`, `tests/howToPlayContent.test.ts`, `tests/howToPlayKeys.test.ts`, `tests/howToPlayNav.test.ts`.
**Flagged edit (final code task):** `src/ui/titleScreen.ts`.
**Not edited:** `src/game/`, `src/render/`, `src/audio/`, `src/input/`, `src/config/`, `src/main.ts`, `hud.ts`, `hud.css`.

---

## Data flow

```
spells.ts ─┐
constants.ts ─┤                       ┌─ howToPlayNav.ts (pure: key → action, index)
src/game exports ─┼─ buildGuide() ─→ Section[] ─→ howToPlay.ts (DOM) ─→ <dialog-like overlay>
world.ts ZONES ─┘   (howToPlayContent.ts, pure)            ▲
                                                      titleScreen.ts: hint button + H key
```

`buildGuide()` runs once, when the guide first opens. Nothing runs per frame.

---

## howToPlayContent.ts

```typescript
export type SectionId = 'goal' | 'eyes' | 'moving' | 'voice' | 'dead' | 'keys' | 'privacy';

/** One line: plain text, or text with a coloured spell word in front. */
export interface GuideLine {
  readonly text: string;
  readonly word?: { readonly text: string; readonly color: string };
  /** Keyboard keys shown as <kbd>, in order. */
  readonly keys?: readonly string[];
}

export interface Section {
  readonly id: SectionId;
  readonly title: string;   // e.g. 'Your eyes'
  readonly lines: readonly GuideLine[];
}

export function buildGuide(spells?: Readonly<Record<SpellId, SpellConfig>>): readonly Section[];
export function spellLines(spells: Readonly<Record<SpellId, SpellConfig>>): readonly GuideLine[];
export const SPELL_GUIDE_TEXT: Partial<Record<SpellId, (n: Numbers) => string>>;
export const PRIVACY_LINES: readonly string[];        // the README bullets, verbatim
export const GUIDE_KEYS: readonly GuideKey[];         // every key the guide documents
export function seconds(ms: number): string;          // 15000 → '15 s', 1500 → '1.5 s'
export function degrees(rad: number): string;         // 0.698 → '40°'
export function metres(m: number): string;            // 2.4 → '2.4 m', 8 → '8 m'
```

- **Sections, in order:** Goal → Your eyes → Moving → Your voice → The guardians → The dead → Keys → Privacy. That is 8 sections of at most ~8 lines each. "The guardians" was added on 2 Dec 2026 for Samia's gems. It is built from `GEM_BEARERS`, `GEM_COLORS` and `SPAWNS`, and "The dead" from `WANDERERS`. `SILENCED_KINDS` and `UNMOVED_BY_BEGONE` are checked against the state machine.
- **Spells:** `spellLines(SPELLS)` sorts by `key` and makes one line per spell, using `label.toLowerCase()` for the word, `color` for the colour and `key` for the key. The effect text is `SPELL_GUIDE_TEXT[id]?.(numbers) ?? spell.effect`. The curated text is written from `stateMachine.ts` and uses `BEGONE_PUSH`, `IGNITE_RADIUS`, `IGNITE_STUN_MS`, `LANTERN_IGNITE_COST`, `FEAR_SILENCE_REDUCTION`, `SILENCE_DURATION_MS` and `SPELLS.reveal.durationMs`.
- **Keys:** `GUIDE_KEYS` lists `{ code, label, action }`. The codes are the `KeyboardEvent.code` values `Space`, `KeyC`, `Enter`, `Digit1…DigitN` (one per spell, N = number of spells), `ShiftLeft` (labelled Shift), `ArrowUp/Down/Left/Right`, `KeyA`, `KeyD`, `KeyH` and `Escape`. The Keys section is rendered from it.
- **Zones:** the six zones come from `ZONES.map(z => z.name)`.
- **Privacy:** `PRIVACY_LINES` is the README's four bullets as plain text, with the bold labels kept as text, e.g. `Camera: face tracking …`. A test keeps them in sync with the README.

The voice section says "Spoken spells work in Chrome and Edge". `buildGuide` takes no browser input, so the text is the same for everyone.

### Why curated spell text

`spells.ts` `effect` strings predate free roam. REST still says it "seals a ward", and IGNITE says 4 s where the code stuns for 3 s. `spells.ts` is a shared contract, so this spec doesn't edit it. The guide's own text is built from the constants the code uses. A spell id with no curated text falls back to `effect`, so a new spell still appears. The docs task proposes updating the `effect` strings so the fallback can become the only source.

---

## howToPlayNav.ts (pure)

```typescript
export type GuideAction = 'next' | 'prev' | 'first' | 'last' | 'close' | 'none';
export function guideAction(key: string): GuideAction;
//  ArrowRight, PageDown → next;  ArrowLeft, PageUp → prev;  Home → first;  End → last;
//  Escape, h, H → close;  everything else → none
export function nextIndex(index: number, action: GuideAction, count: number): number;
//  clamps to [0, count − 1]; 'close' / 'none' leave the index unchanged
```

---

## howToPlay.ts (DOM)

```typescript
export interface HowToPlay {
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}
export function createHowToPlay(parent: HTMLElement = document.body): HowToPlay;
```

### Markup (built once, on first `open()`)

```html
<div class="htp" role="dialog" aria-modal="true" aria-labelledby="htp-title" hidden>
  <div class="htp-panel">
    <h2 id="htp-title">How to play</h2>
    <div role="tablist" aria-label="Sections">
      <button role="tab" id="htp-tab-goal" aria-controls="htp-panel-goal" aria-selected="true" tabindex="0">Goal</button>
      … one per section (tabindex="-1" when not selected)
    </div>
    <section role="tabpanel" id="htp-panel-goal" aria-labelledby="htp-tab-goal">
      <h3>Goal</h3><ul><li>…</li></ul>
    </section>
    … (only the selected panel is visible)
    <p class="htp-foot">← → sections · Esc or H to close</p>
    <button class="htp-close">Close</button>
    <div class="htp-sr" aria-live="polite"></div>
  </div>
</div>
```

Text is set with `textContent` and `createElement` only, never `innerHTML` with content, even though the content is local. Spell words are `<span class="htp-word" style="color: …">`, using `style.color` from config. `<kbd>` is used for keys.

### Input isolation (REQ-09.3)

The title screen and the keyboard fallback listen on `window` in the bubble phase. While open, the guide adds **capture-phase** listeners on `window` for `keydown`, `keyup`, `pointerdown` and `click`:

```typescript
const swallow = (e: Event): void => { e.stopImmediatePropagation(); };
window.addEventListener('keydown', onKeyDown, { capture: true }); // handles guideAction(e.key), then stops
window.addEventListener('keyup', swallow, { capture: true });
window.addEventListener('pointerdown', onPointer, { capture: true }); // clicks inside the panel still work
```

- A window capture listener runs before any target or bubble listener, so `stopImmediatePropagation()` there keeps the event from the title's `begin`, `keyboardFallback` and `movementKeys`.
- Pointer events are stopped from propagating, and the default is not prevented. Buttons inside the guide still get focus and `click`, but `pointerdown` never reaches the title's `begin` on `window`.
- `keydown` calls `preventDefault()` for the guide's own navigation keys. Tab is handled for the focus trap.
- **Opening on H:** the title screen calls `guide.open()` from its own `keydown` handler and then returns without calling `begin`, so the H press never starts the game.
- **Closing:** the capture listeners stay in place until the next `keyup` after closing, with a 1 s safety timeout in case the keyup never comes (a click on Close, or lost focus). Key repeats (`e.repeat`) are ignored. A held H or Esc therefore can't close the guide and then start the game with its repeats. Verified in Playwright: a Space pressed while the closing H is still held is swallowed. (The first plan was to release on the next tick, which would have let the repeats through.)

### Focus

`open()` stores `document.activeElement`, shows the overlay and focuses the selected tab. Tab and Shift+Tab cycle within the tabs and the close button. `close()` hides the overlay and restores focus.

### CSS (howToPlay.css, imported by howToPlay.ts)

- `.htp`: `position: fixed; inset: 0; z-index: 20; background: rgba(5, 7, 10, 0.92)` (from `#05070a`), with the same serif font as the HUD.
- `.htp-panel`: `max-width: min(720px, 100vw - 32px)`, centred, with a faint `#1e1b4b` border and the lantern `#ff9d42` used for the heading.
- Selected tab: phosphor green `#6ee7b7` underline. `kbd`: dim border.
- `prefers-reduced-motion`: no fade.
- `pointer-events: auto` on the overlay. The title screen and HUD keep `none`.

---

## Title screen hook (flagged, final code task)

In `src/ui/titleScreen.ts`:
1. Import `createHowToPlay`.
2. Add a hint line to the template: `<button class="title-help" type="button">Press <kbd>H</kbd> — how to play</button>`.
3. In `begin`: if the guide is open, return. If `e` is a keydown with `e.code === 'KeyH'`, open the guide and return. A pointer event whose target is inside `.title-help` opens the guide and returns.
4. Cleanup also calls `guide.destroy()`.

The `.title-help` style lives in `howToPlay.css`, which needs `pointer-events: auto` because the title is `pointer-events: none`, so `hud.css` isn't touched. The exact edits are shown before that task is applied.

---

## Testing

- **howToPlayContent.test.ts**
  - Every spell in `SPELLS` appears, with its lowercase label, colour and key.
  - A synthetic spell record with an extra spell uses `effect` as the fallback.
  - The numbers in the text equal the constants: '8 m' from `BEGONE_PUSH`, '15 s' from `BOSS_HOLD_MS`, '40°' from the gaze cone, and others.
  - All six zone names appear.
  - The section order is fixed, and no section has more than 8 lines.
  - The privacy lines equal the README bullets, read from disk.
- **howToPlayKeys.test.ts**
  - The test stubs `globalThis.window` with an `EventTarget` and records `eventBus` emits. It calls `initKeyboardFallback()` and `initMovementKeys()`, then dispatches `keydown`, `keyup` and Shift variants for a list of candidate codes: A–Z, Digit0–9, arrows, Space, Enter, Escape, Tab and Backspace.
  - Every code that emits an event or changes `readIntent()` must be in `GUIDE_KEYS`.
  - KeyH and Escape must do nothing.
  - For each spell, `Digit<key>` must emit `SPELL_SPOKEN` with that spell id.
  - The C hold uses fake timers.
- **howToPlayNav.test.ts:** the property tests from REQ-11.
- **Playwright** (in the title-hook task, dev server, normal title with no `?skip`):
  - H opens the guide, and nothing starts: no `getUserMedia` call (counted via an init script), the phase stays TITLE and the gate stays closed.
  - Space, Enter, 1 and the arrows inside the guide emit no events.
  - ← and → change sections, and the live region announces them.
  - Esc closes the guide and the next key begins the game.
  - Clicking the hint opens the guide without starting the game.
  - Screenshots are taken. There are no console errors.
