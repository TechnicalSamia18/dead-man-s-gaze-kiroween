# How to Play — Tasks

**New files only** in `src/ui/` and `tests/` for tasks 1–4. Task 5 is the single flagged edit to an existing World-lane file (`src/ui/titleScreen.ts`). The exact edits are shown and approved before it is applied.
**Do not edit:** `src/game/`, `src/render/`, `src/audio/`, `src/input/`, `src/config/`, `src/main.ts`, `src/ui/hud.ts`, `src/ui/hud.css`.
**Every task ends with `npm run typecheck` and `npm test` both passing.**
**Edit with the file tools, not PowerShell `Set-Content`/`WriteAllText` defaults. Files are UTF-8 without BOM.**

---

- [x] 1. Guide content module + tests
  **Files to create:** `src/ui/howToPlayContent.ts`, `tests/howToPlayContent.test.ts`

  **Implementation** (as in `design.md`):
  - Export the `Section` and `GuideLine` types, plus `buildGuide`, `spellLines`, `SPELL_GUIDE_TEXT`, `PRIVACY_LINES`, `seconds`, `degrees` and `metres`.
  - Imports are allowed from `src/config/spells.ts`, `src/config/constants.ts`, and the pure exports of `src/game/` (`stateMachine.ts`, `ghoulAI.ts`, `bossFight.ts`, `player.ts`, `world.ts`). No DOM, `eventBus`, Three.js or side effects.
  - Seven sections in this order: Goal, Your eyes, Moving, Your voice, The dead, Keys, Privacy. Each has at most 8 lines. Write the content from the requirements' introduction, which lists every rule and its source.
  - Every number that exists in code comes from an import and is formatted by `seconds`, `metres` or `degrees`. No numeric literals in the text, apart from the ⅓/⅔ summon points, which come from `SUMMON_AT`.
  - Spells sort by `key`. The word is `label.toLowerCase()` and the colour is `color`. The effect is curated text from `SPELL_GUIDE_TEXT`, falling back to `effect`.
  - The voice section says a shout does **not** strengthen a spell.
  - `PRIVACY_LINES` holds the README Privacy bullets as plain text.
  - The Keys section is left as a placeholder line until task 2.

  **Unit tests:**
  - Each spell in `SPELLS` appears once in the voice section, with its lowercase label, colour and key, in `key` order.
  - A copied spell record with an extra spell (`banish`, key `6`) shows `banish` with its `effect` text.
  - These numbers match their constants: `BEGONE_PUSH` gives '8 m', `IGNITE_RADIUS` '12 m', `IGNITE_STUN_MS` '3 s', `LANTERN_IGNITE_COST` 30, `SILENCE_DURATION_MS` '8 s', `FEAR_SILENCE_REDUCTION` 25, `BOSS_HOLD_MS` '15 s', `LONG_CLOSE_THRESHOLD_MS` '2 s', `HEAD_YAW_MAX_RAD` '65°' and `GAZE_CONE_HALF_ANGLE_RAD` '40°'.
  - All `ZONES` names appear in the goal section, in order.
  - The voice section contains the "not stronger" statement and mentions the whisper captions and the spell list.
  - The dead section names all five kinds plus the boss, and says which can't kill.
  - **Privacy:** the test reads `README.md` with `fs`, takes the bullets under `### Privacy`, and strips the `**` and backticks. They must equal `PRIVACY_LINES` in order.
  - The formatters: `seconds(1500)` gives '1.5 s', `seconds(15000)` gives '15 s', `degrees(0.698)` gives '40°' and `metres(2.4)` gives '2.4 m'.

  **Property tests (fast-check):**
  - For any generated spell record (distinct keys, labels from `fc.string`), `spellLines` returns one line per spell, ordered by key, and each word equals its label in lowercase.
  - `seconds(ms)` for any whole number of ms ≥ 0 parses back to within 0.05 s.

  **Completion check:** `npm run typecheck && npm test` pass.

---

- [x] 2. Keyboard bindings by behaviour + Keys section
  **Files to create:** `tests/howToPlayKeys.test.ts`. **File to modify:** `src/ui/howToPlayContent.ts` (adds `GUIDE_KEYS` and the Keys section).

  **Implementation:**
  - `GUIDE_KEYS: readonly { code: string; label: string; action: string }[]` covers Space, KeyC (hold), Enter, `Digit<key>` for each spell (built from `SPELLS`), Shift + digit, the four arrows, KeyA, KeyD, KeyH and Escape.
  - The Keys section is rendered from `GUIDE_KEYS`, one line per action.

  **Tests:**
  - Stub `globalThis.window` with an `EventTarget` (restored afterwards) and record every `eventBus` emit. Call `initKeyboardFallback()` and `initMovementKeys()`.
  - For each candidate code (KeyA–KeyZ, Digit0–Digit9, the arrows, Space, Enter, Escape, Tab, Backspace, ShiftLeft), dispatch `keydown` with and without `shiftKey`, then `keyup`, using an `Event` with `code`, `key`, `shiftKey` and `preventDefault`.
    - A code is **bound** if it emitted an event or changed `readIntent()` while held.
    - Every bound code must be in `GUIDE_KEYS`.
    - KeyC needs `vi.useFakeTimers()` and a 2 s advance to emit `LONG_CLOSE`.
  - `KeyH` and `Escape` are not bound.
  - For each spell, `Digit<spell.key>` emits `SPELL_SPOKEN` with that spell's id, so the guide's key labels match what the keys do.
  - Shift + digit emits `VOLUME` with `isShouting: true`.
  - Every `GUIDE_KEYS` code appears in the Keys section text, by label.
  - Clean up listeners after each test.

  **Completion check:** `npm run typecheck && npm test` pass.

---

- [x] 3. Pure section navigation + property tests
  **Files to create:** `src/ui/howToPlayNav.ts`, `tests/howToPlayNav.test.ts`

  **Implementation:** `guideAction(key)` and `nextIndex(index, action, count)` as in `design.md`.

  **Tests:**
  - **Unit:** each key maps to its action, and any other key gives `'none'`.
  - **Property:** for any `count` in 1–20, any start index in range and any sequence of actions, the index always stays in `[0, count − 1]`.
  - **Property:** `next` then `prev` returns to the same index unless the first step was clamped at the end.
  - **Property:** `close` and `none` never change the index.
  - **Property:** `first` gives 0 and `last` gives `count − 1`.

  **Completion check:** `npm run typecheck && npm test` pass.

---

- [x] 4. Guide overlay (DOM) + styles
  **Files to create:** `src/ui/howToPlay.ts`, `src/ui/howToPlay.css`

  **Implementation:** `createHowToPlay(parent)` returns `{ open, close, isOpen, destroy }`, as in `design.md`.
  - The DOM is built on first `open()` from `buildGuide()`, with `textContent` and `createElement` only.
  - It is a dialog with a tab list, panels and a polite live region.
  - Capture-phase `window` listeners swallow every key and pointer event while open. Navigation goes through `guideAction` and `nextIndex`. Tab and Shift+Tab are trapped inside the guide. Closing restores focus.
  - The capture listeners are removed on the tick after `close()`.
  - No `eventBus`, camera, mic or audio imports.
  - Styling follows the horror-tone palette. It uses `z-index: 20`, honours `prefers-reduced-motion` and loads no web fonts.

  **Verification (Playwright, dev server, `?skip` so the title isn't involved yet):**
  - Import `/src/ui/howToPlay.ts` in the page, create the guide and open it.
  - Check: the dialog role and label, seven tabs, ← and → change the selected tab and the live text, Home and End work, the focus trap works, Esc closes and focus returns.
  - While open, Space, 1 and Enter emit no events. Count `eventBus` emits through the dev module URL.
  - Take one screenshot per section in `docs/screenshots/` and check that no console errors appear.

  **Completion check:** `npm run typecheck && npm test` pass.

---

- [x] 5. ⚠ WORLD LANE — `src/ui/titleScreen.ts`: open the guide from the title
  > **`titleScreen.ts` is Samia's file. Show the exact edits and wait for approval before applying. Change nothing else.**

  **Planned edits** (to be shown as exact diffs first):
  1. `import { createHowToPlay } from './howToPlay';`
  2. In the template, after `.title-prompt`, add `<button class="title-help" type="button">Press <kbd>H</kbd> — how to play</button>`.
  3. In `initTitleScreen`, create `const guide = createHowToPlay();`.
  4. In `begin(e)`:
     - if `guide.isOpen()`, return;
     - if `e` is a `KeyboardEvent` with `e.code === 'KeyH'`, call `guide.open()` and return;
     - if `e` is a pointer event whose target is inside `.title-help`, call `guide.open()` and return.

     `begin` now receives the event. Its listeners stay the same.
  5. Cleanup: add `guide.destroy()`.

  `.title-help` styles live in `howToPlay.css`, so `hud.css` is not touched.

  **Verification (Playwright, dev server, normal title with no `?skip`):**
  - An init script wraps `navigator.mediaDevices.getUserMedia` and counts calls.
  - Press H: the guide opens, `getUserMedia` is called 0 times, the title is still shown, and the intro hasn't started.
  - Inside the guide, press Space, Enter, 1, ↑ and A: no `eventBus` emits and no movement.
  - Press ← and →: the section changes and is announced.
  - Press Esc: the guide closes and the title is still shown. The next key starts the game: `getUserMedia` is called and the gate opens.
  - Reload and click the hint button: the guide opens and the game doesn't start.
  - Check the title screenshot with the hint, and that no console errors appear.

  **Completion check:** `npm run typecheck && npm test` pass.

---

- [x] 6. Docs, commit and push
  - `docs/PROGRESS.md`: add the how-to-play guide and the test count. Record the flagged edit to `titleScreen.ts` for Samia.
  - `docs/HANDOVER.md`: update the current state and the next task. Add a proposal for both teammates to update the stale `effect` strings in `src/config/spells.ts`: REST "seals a ward", IGNITE "4s", BEGONE "banishes". Once they're current, the guide's curated text can be removed.
  - `docs/KIRO_LOG.md`: add an entry covering how the spec derived rules from code, the disagreements table, the key-binding test that runs the real listeners, and the README-synced privacy test.
  - Run `npm run typecheck` and `npm test`. Check that `git status` shows only the files from tasks 1–6, all UTF-8 without BOM.
  - Commit with "feat(ui): how-to-play guide" and push `a/vision-input`. Don't include the separate head-yaw fix; it waits for its own live check and commit.

  **Completion check:** `npm run typecheck && npm test` pass and the push succeeds.
