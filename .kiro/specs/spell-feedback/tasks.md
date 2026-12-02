# Spell Feedback — Tasks

**Lane:** Senses (`src/input/voice/`, `src/input/devPage.ts`, `tests/`) for tasks 1–4 and 8. Tasks 5–7 touch World-lane or shared files and are marked ⚠. They list every edit and nothing else may change in those files.
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`. Do not edit them.
**Do not edit:** `src/game/`, `src/render/`, `src/audio/`.
**Every task ends with `npm run typecheck` and `npm test` both passing.**
**Edit files with the normal file tools, not PowerShell `Set-Content`/`WriteAllText` defaults (encoding damage). Files stay UTF-8 without BOM.**

---

- [x] 1. Pure whisper caption module + property tests
  Creates the pure functions that decide what the whisper caption says and how long it lives.

  **Files to create:**
  - `src/input/voice/whisperCaption.ts`
  - `tests/whisperCaption.test.ts`

  **Implementation:** as in `design.md` (`WhisperCaption`, `WhisperInput`, `WHISPER_MAX_CHARS`, `WHISPER_TIMING`, `normaliseHeard`, `formatWhisper`, `reduceWhisper`, `whisperPhase`).
  - Imports allowed: `SPELLS` from `../../config/spells`, `SpellId` type from `../events`. No DOM, `eventBus`, `speechAdapter` or Three.js.
  - No spell word or colour literals. The colour comes from `SPELLS[spellId]`.
  - Export `WHISPER_TIMING` with the values in `design.md`. Add a comment saying why they live here (`constants.ts` is a shared contract) and that they stay here.
  - `reduceWhisper` returns the **same object** (`===`) when the caption is unchanged.

  **Unit tests:**
  - `normaliseHeard('Be GONE!', 48)` → `'be gone'`; `'  hello,   world  '` → `'hello world'`; `"don't"` keeps the apostrophe; a curly `’` becomes `'`.
  - Over-long text keeps the newest words: a 100-character sentence returns a suffix of at most 48 characters that starts at a word boundary.
  - One 80-character word returns its last 48 characters.
  - `formatWhisper('be gone')` → `'…be gone…'`; `formatWhisper('')` → `''`.
  - Interim unmatched → `kind: 'heard'`, text `…words…`, opacity 0.45.
  - Final unmatched → `kind: 'unmatched'`, opacity 0.22.
  - A match on `begone` with transcript `'Be gone!'` → `kind: 'matched'`, text `…be gone…` (the heard words, **not** the spell name), colour `SPELLS.begone.color`, opacity 1.
  - Every spell id in `SPELLS` produces its own colour (loop over `Object.keys(SPELLS)`), and the text never contains the spell's label unless the player said it.
  - `alreadyCast: true` returns the previous caption unchanged, including when the previous one is `matched`.
  - Empty, whitespace-only or punctuation-only transcripts return the previous caption (`===`).
  - `whisperPhase`: `null` → `'gone'`; exactly at `holdMs` → `'fading'`; exactly at `holdMs + fadeMs` → `'gone'`.

  **Property-based tests (fast-check):**
  - **Normalised text is clean.** For any string and any `maxChars` in 1–80: the result is lowercase, has no leading, trailing or double spaces, contains only letters, digits, apostrophes and single spaces, and `length <= maxChars`.
  - **Normalisation is idempotent.** `normaliseHeard(normaliseHeard(s, n), n) === normaliseHeard(s, n)`.
  - **Newest words survive.** When the text is not truncated by a single over-long word, the result is a suffix of the untruncated normalised text.
  - **Latest wins.** For any sequence of heard results, the final caption is derived from the last result that was neither `alreadyCast` nor empty, and its `shownAt` is that result's `now`.
  - **`alreadyCast` never changes the caption.** For any previous caption and any `alreadyCast: true` input, the output is `===` the previous caption.
  - **Matched caption tints the heard words.** For any `SpellId` and any transcript with non-empty normalised text, the matched caption's text equals `formatWhisper(normaliseHeard(transcript, WHISPER_MAX_CHARS))` (the same text an unmatched result would show) and its colour equals `SPELLS[id].color`.
  - **`seq` strictly increases** on every replaced caption and stays the same otherwise.
  - **Unmatched is quicker and dimmer than heard.** `unmatched.holdMs + fadeMs < heard.holdMs + fadeMs` and `unmatched.opacity < heard.opacity` (checked on the constants and on generated results).
  - **Phase is monotone.** For any caption and times `t1 <= t2`, the phase order `visible < fading < gone` never decreases.
  - **Phase covers the timeline.** `visible` for `now < shownAt + holdMs`, `gone` for `now >= shownAt + holdMs + fadeMs`, for any generated `shownAt`, `now`.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 2. Spell hints + tests
  **Files to create:**
  - `src/input/voice/spellHints.ts`
  - `tests/spellHints.test.ts`

  **Implementation:** `spellHintWords(spells: Readonly<Record<SpellId, SpellConfig>>): readonly string[]`. Lowercase `label`, ordered by `key`. Imports: types only from `../../config/spells` and `../events`.

  **Unit tests:**
  - With the real `SPELLS`: `['begone', 'ignite', 'silence', 'reveal', 'rest']`.
  - Adding a sixth spell to a copied record (a test-only extra key cast through the record type) appears in the output at the position its `key` gives, with no change to the function.

  **Property-based tests:**
  - For generated configs (labels from `fc.string`, distinct keys): output length equals the number of spells, every word equals its label lowercased, and the order is non-decreasing by `key`.
  - Shuffling the record's insertion order does not change the output.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 3. Listener set + tests
  A small pure registry so more than one place can listen to heard results.

  **Files to create:**
  - `src/input/voice/listenerSet.ts`
  - `tests/listenerSet.test.ts`

  **Implementation:** `createListenerSet<T>(onError?)` as in `design.md`. `emit` iterates a snapshot. Each call is wrapped in `try/catch`. The default `onError` is `console.error('[voice] heard listener failed:', err)`. `add` returns an idempotent remove function. Expose `size`.

  **Unit tests:**
  - Listeners are called in registration order, each with the value.
  - Removing one stops its calls only; calling remove twice is harmless.
  - A listener that throws does not stop the next one, and `onError` receives the error.
  - A listener that removes itself during `emit` does not skip the next listener.
  - A listener that adds a new listener during `emit` does not call it for the current value, but does for the next.
  - Adding the same function twice gives two independent registrations.

  **Property-based tests:**
  - For any list of generated add and remove operations and emitted values, each listener receives exactly the values emitted while it was registered, in order (compare against a simple model).
  - For any set of throwing and non-throwing listeners, every non-throwing listener receives every value.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 4. `onSpeechHeard` in the voice controller; move `sensors.html`
  **Files to modify (Senses lane):**
  - `src/input/voice/speechAdapter.ts`
  - `src/input/voice/voiceController.ts`
  - `src/input/devPage.ts`
  **Files to create:**
  - `tests/voiceController.test.ts`

  **Exact changes:**
  - `speechAdapter.ts`: add a module-level `heardListeners = createListenerSet<HeardTranscript>()`. In `onresult`, replace the two `transcriptListener?.(…)` calls with `heardListeners.emit(…)`, keeping the same payloads. Export `onHeard(listener)` returning the remover. Keep `setTranscriptListener` as a **deprecated** wrapper (`@deprecated Use onSpeechHeard from voiceController`) that removes the listener it registered before and adds the new one, so `main.ts` still compiles. Update the "Dev-only transcript tap" comment: the tap is now a supported API.
  - `voiceController.ts`: `export type { HeardTranscript } from './speechAdapter';` and `export function onSpeechHeard(listener: (heard: HeardTranscript) => void): () => void` that calls `onHeard`. Add a doc comment: any number of listeners, safe to call before `startVoice()`, listener errors are logged and isolated.
  - `devPage.ts`: import `onSpeechHeard` from `./voice/voiceController` and the type from there too; replace `setTranscriptListener(showHeard)` with `onSpeechHeard(showHeard)`. Nothing else in the page changes.
  - Do not change `SPELL_SPOKEN` emission, deduplication, retry logic or any payload.

  **Tests — `tests/voiceController.test.ts`** (Vitest `node` environment; the adapters touch browser APIs only inside functions, so the module must import cleanly):
  - `onSpeechHeard(fn)` returns a function. Calling it twice does not throw.
  - Two listeners both receive a result published through the adapter's listener set (export a narrow `publishHeardForTest` only if the set cannot be reached otherwise; otherwise cover delivery in `listenerSet.test.ts` and keep this file to the API shape).

  **Verification:** `npm run dev`, open `/sensors.html`, press Start and speak "begone": the "Last heard" line still updates.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 5. ⚠ WORLD LANE — `src/ui/hud.css`: whisper line and spell hints
  > **`hud.css` is Samia's file. Make exactly the edits below and no others. Tell her before merging.** This task changes only CSS, so typecheck and tests are unaffected.

  **Exact changes:**
  1. Replace the three rules `.hud-heard`, `.hud-heard.show` and `.hud-heard.final` (section "What the microphone heard") with:
     - `.hud-heard`: keep `position: absolute; bottom: 30px; left: 50%; transform: translateX(-50%); max-width: min(640px, calc(100vw - 32px)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;`. Set `font-size: 15px; font-style: italic; text-transform: lowercase; letter-spacing: 0.1em; color: var(--whisper-color, rgba(201, 211, 221, 0.9)); opacity: 0; pointer-events: none;`. Put the fade in a separate rule `#hud > .hud-heard { transition: opacity var(--whisper-fade, 600ms) ease; }`: the existing `#hud > * { transition: opacity 1.2s ease }` rule has id-level specificity and would override a plain class rule (found while verifying task 5).
     - `.hud-heard.show { opacity: var(--whisper-opacity, 0.45); }`
     - `.hud-heard.matched { text-shadow: 0 0 14px var(--whisper-color); }` (same size and spacing as other whisper text; only the colour and glow change)
  2. Add, after those rules:
     - `.hud-spells`: `position: absolute; bottom: 24px; right: 24px; margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; align-items: flex-end; font-size: 11px; letter-spacing: 0.32em; text-transform: uppercase; color: rgba(150, 160, 170, 0.4); text-shadow: 0 1px 0 rgba(255, 255, 255, 0.07), 0 -1px 0 rgba(0, 0, 0, 0.8); pointer-events: none;`
  3. In the existing `@media (prefers-reduced-motion: reduce)` block add `#hud > .hud-heard { transition-duration: 0.01s; }`. Matched text has no animation, so nothing else is needed.
  4. Do not use `style="opacity"` anywhere: the `#hud.hud-hidden > :not(.title-screen)` rule must keep hiding both elements.

  **Verification:** `git diff src/ui/hud.css` shows only the rules above. The old `.hud-heard.final` rule is gone (nothing in `hud.ts` uses it after task 6).

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 6. ⚠ WORLD LANE + SHARED — `src/ui/hud.ts` and `src/main.ts`: use the whisper caption
  > **`hud.ts` is Samia's and `main.ts` is shared. Make exactly the edits below and no others. Tell her before merging.** The two files change together because `showHeard` changes its signature.

  **Exact changes in `src/ui/hud.ts`:**
  1. Add imports: `import { reduceWhisper } from '../input/voice/whisperCaption';`, `import type { WhisperCaption } from '../input/voice/whisperCaption';`, `import { spellHintWords } from '../input/voice/spellHints';`, `import type { HeardTranscript } from '../input/voice/voiceController';`.
  2. In the `initHud` template: change `<div class="hud-heard" aria-live="polite"></div>` to `<div class="hud-heard" aria-live="off"></div>` and add `<ul class="hud-spells" aria-label="Spells you can speak"></ul>` on the next line.
  3. In `initHud`, after `_hud = {…}`, fill the list once: one `<li>` per word from `spellHintWords(SPELLS)`, created with `document.createElement('li')` and `textContent`.
  4. Replace the whole `showHeard(transcript, isFinal, matched)` function and the `_heardTimer` declaration with: a module-level `let _whisper: WhisperCaption | null = null;` and `let _heardTimer = 0;`, and `export function showHeard(heard: HeardTranscript): void` that:
     - returns if `_hud === null`;
     - calls `const next = reduceWhisper(_whisper, heard, Date.now())` and returns if `next === _whisper`;
     - sets `_whisper = next`; if `next === null` returns;
     - sets `el.textContent = next.text`; toggles the class `matched` on `next.kind === 'matched'`; sets `--whisper-opacity` (`String(next.opacity)`), `--whisper-fade` (`${next.fadeMs}ms`) and `--whisper-color` (`next.color ?? ''`, removing the property when null) with `style.setProperty`/`removeProperty`;
     - removes then re-adds `show` (force a reflow with `void el.offsetWidth` only if the element was already shown); clears the previous timer and sets `_heardTimer = window.setTimeout(() => el.classList.remove('show'), next.holdMs)`.
  5. In the cleanup function returned by `initHud`: add `window.clearTimeout(_heardTimer); _whisper = null;`.
  6. No change to `updateHud`, `updateBoss`, the `last` cache, `FIZZLE_TEXT` or any `.hud-caption` code.

  **Added at review (before applying):**
  - Confirm `hud.ts` imports `SPELLS` from `../config/spells` (it already did).
  - Accessibility: add `<div class="hud-sr" aria-live="polite" aria-atomic="true"></div>` next to `.hud-heard`, a visually hidden `.hud-sr` rule in `hud.css`, and in `showHeard` update it from the pure `reduceAnnouncement` (final results only; heard words plus `Spell: <name>.`). Tests in `tests/whisperCaption.test.ts`.

  **Exact changes in `src/main.ts`:**
  1. Replace `import { setTranscriptListener } from './input/voice/speechAdapter';` with `import { onSpeechHeard } from './input/voice/voiceController';` (merge with the existing `startVoice, stopVoice` import from that module).
  2. Replace the block
     ```typescript
     setTranscriptListener((heard) => {
       if (!heard.alreadyCast) showHeard(heard.transcript, heard.isFinal, heard.match !== null);
     });
     ```
     with `const offHeard = onSpeechHeard(showHeard);`. The `alreadyCast` filter now lives in the pure reducer.
  3. In the HMR dispose block, replace `setTranscriptListener(null);` with `offHeard();`.
  4. Nothing else in `main.ts` changes (no change to the loop, the phases, the title or the calibration).

  **Completion check:** `npm run typecheck && npm test` both pass. `grep` shows `setTranscriptListener` is now used only inside `speechAdapter.ts`.

---

- [x] 7. Remove the deprecated `setTranscriptListener`; verify in the browser
  **Files to modify (Senses lane):** `src/input/voice/speechAdapter.ts`.

  **Changes:**
  - Delete the deprecated `setTranscriptListener` wrapper and its comment. `grep -r setTranscriptListener src tests *.html` finds nothing.

  **Browser verification with Playwright** (`npm run dev`, open `/?skip`, then evaluate in the page):
  - Import `/src/ui/hud.ts` and call `showHeard` with synthetic results:
    - an interim `{ transcript: 'Be gone', isFinal: false, match: null, alreadyCast: false }` shows `…be gone…`, faint, lowercase;
    - a second interim replaces it;
    - a matched `{ …, match: { spellId: 'ignite', confidence: 1 } }` shows `…ignite…` tinted `#ff9d42` with a glow (the heard words, not the spell name);
    - a final unmatched result is dim and gone within about 1 s;
    - an `alreadyCast: true` result right after a match leaves the flare untouched;
    - after about 2.6 s of silence the interim caption has faded (computed `opacity` is `0`).
  - Check computed `pointer-events` is `none` for `.hud-heard` and `.hud-spells`, `.hud-spells li` count equals `Object.keys(SPELLS).length`, and `aria-live` of `.hud-heard` is `off`.
  - Confirm no network request to anything new and no console errors.
  - Take screenshots of: idle HUD with the hint list, interim whisper, matched flare.
  - Start the game with `?skip`, deny the mic: the hint list shows, no whisper, no console errors from this feature.
  - Open `/sensors.html`: the "Last heard" line still works (needs the real mic; if no mic is available, note it).

  **No live-mic run in this task.** The developer's machine can't run the game reliably right now. A live check of the captions is recorded in `docs/HANDOVER.md` as needed on Samia's machine (task 8): speak each spell, then a nonsense phrase; each spell tints its words, `.hud-caption` confirms it, the nonsense phrase is dim and quick.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 8. Docs, commit and push
  **Files to modify:**
  - `docs/PROGRESS.md`: under "Senses lane (Abdullah)", add whisper captions and spell hints with the final test count. Under Stage 3 or in a new short Stage note for Samia, record the three flagged edits (`hud.ts`, `hud.css`, `main.ts`).
  - `docs/KIRO_LOG.md`: add an entry (surface, spec-driven development, what the spec caught, test count, and that the live-mic check is still outstanding). Mention that the spec read the existing HUD code first and reused its elements.
  - `docs/HANDOVER.md`: update "Last updated", "Current state", and the "Exact next task".
  - `.kiro/specs/voice-input/` (design, tasks, requirements): where `setTranscriptListener` or the "dev-only transcript tap" is described, point to `onSpeechHeard` (search with `grep -rn setTranscriptListener .kiro docs`).
  - `.kiro/steering/event-contract.md`: add one line that `onSpeechHeard` is the supported way to read heard speech and is not part of the event contract.
  - `docs/HANDOVER.md`: under "What's broken or risky", add that a **live check of the captions is needed on Samia's machine**: speak each spell and a nonsense phrase; the whisper line tints in the spell's colour, `.hud-caption` confirms, the nonsense is dim and fades fast; also check the `sensors.html` "Last heard" line. Playwright checked the DOM with synthetic results only.

  **Commit and push:**
  - Run `npm run typecheck` and `npm test`.
  - `git status` shows only the files named in tasks 1–8 (no `src/game/`, `src/render/`, `src/audio/`, `events.ts`, `spells.ts`, `constants.ts`).
  - Check files are UTF-8 without BOM.
  - `git commit -m "feat(voice): whisper captions and spell hints"` and `git push origin a/vision-input`.

  **Completion check:** `npm run typecheck && npm test` both pass; the push succeeds.
