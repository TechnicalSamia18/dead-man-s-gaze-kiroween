# Requirements Document

## Introduction

The spell-feedback feature improves how the game shows what the player said. It does not add a second caption system. It reshapes the one that already exists.

### Current behaviour (read from the code before this spec was written)

**Where the heard words come from.**
- `src/input/voice/speechAdapter.ts` receives every Web Speech result, interim and final. For each one it calls `transcriptListener?.({ transcript, isFinal, match, alreadyCast })`.
- `match` is the `matchSpell()` result, or `null`. `alreadyCast` is `true` when that result index already cast a spell. In that case `match` is `null` and the result is not matched again.
- `transcriptListener` is a **single slot**, set by `setTranscriptListener(listener | null)`. The doc comment calls it "Dev tools only", but the game uses it too. A second caller silently replaces the first.
- Two callers exist. `src/main.ts` (lines 64–66) sets it for the game HUD, and `src/input/devPage.ts` (`sensors.html`) sets it for the "last heard" line. They never run on the same page.
- `main.ts` forwards a result to the HUD only when `!heard.alreadyCast`: `showHeard(heard.transcript, heard.isFinal, heard.match !== null)`. The rest of an utterance that already cast a spell is therefore never shown.
- With no mic, no permission or no `SpeechRecognition`, the listener is never called. The HUD simply shows nothing.

**The heard line (`src/ui/hud.ts`, `hud.css`).**
- `showHeard(transcript, isFinal, matched)` writes `“words”` in curly quotes, with the case the browser returned. A final result that matched nothing becomes `“words” — nothing stirs`.
- It sets the `show` class, plus `final` for final results. It hides itself after 1.6 s (interim) or 2.6 s (final) using a `window.setTimeout`. The latest call wins.
- `.hud-heard` sits at `bottom: 30px`, 14 px italic, grey at 0.45 alpha (0.7 when final), with a 0.4 s opacity transition.
- A matched result looks the same as an unmatched interim result. The line never takes the spell's colour.
- The element has `aria-live="polite"`, so every interim update is announced to a screen reader.

**The spell caption (`src/ui/hud.ts`, `hud.css`).**
- `.hud-caption` is driven by `GameState`, not by speech. When `activeSpellAt` changes, `updateHud()` writes `SPELLS[activeSpell].label` in the spell's colour with a glow (34 px, a 1.5 s `hud-caption` animation).
- When `spellFizzleAt` changes, the same element shows the reason from `FIZZLE_TEXT` (`COOLDOWN`, `NO_FUEL`, `NO_TARGET`) in grey, 17 px italic, via the `fizzle` class.
- It appears for voice and keyboard casts alike, one frame after the event reaches the state machine.
- It is a separate element from the heard line, and it is the **spell-effect** caption. This spec leaves its behaviour and its fizzle text unchanged.

**Spell words on screen.**
- None. The title screen lists keys ("1–5 speak a spell") but not the words. A new player has to know them from outside the game.

**Layout and visibility.**
- The HUD root `#hud` has `pointer-events: none`. Its direct children fade to `opacity: 0` in `TITLE`, `CALIBRATION`, `WIN` and `DEFEAT` through the rule `#hud.hud-hidden > :not(.title-screen)`. That rule has higher specificity than a class, so it beats class-based opacity but **loses to an inline `style.opacity`**. New elements must therefore be direct children of `#hud` and must not set opacity inline.
- Other bottom-area text: lantern fuel (bottom-left, 24 px), the fizzle/spell caption (bottom 64 px), the monologue (bottom 120 px), the calibration whisper (bottom 18%).

### What this feature changes

1. The heard line becomes a **whisper caption**: lowercase, wrapped in ellipses, faint, latest-only, fading after about 2 s of silence. When a spell is recognised, the heard words are tinted in that spell's colour and glow briefly. They do not turn into the spell's name. An unmatched final result fades quickly and dimly. The same element is reused and the existing `.hud-heard` class names are kept.
2. A faint list of the spell words, carved-stone style, is generated from `src/config/spells.ts` and shown during play.
3. The single-slot `setTranscriptListener` becomes a supported, multi-listener `onSpeechHeard(listener)` exported from `voiceController.ts`.
4. The caption decisions (normalisation, which caption shows, fade timing) move into a pure, tested module. The DOM code only applies its result.

The spell-effect caption (`.hud-caption`) and its fizzle reasons stay exactly as they are. It is the only place the spell's name and outcome appear. When a spell is heard, the whisper line tints what the player said in the spell's colour for a moment, and the larger `.hud-caption` then names the spell and confirms the effect (or the fizzle reason) once the game applies it. The two are different jobs: "I heard you" and "it did or did not work".

**Lanes.** New logic and the listener API are Senses lane (`src/input/voice/`, `tests/`). The display wiring touches World-lane files (`src/ui/hud.ts`, `src/ui/hud.css`) and the shared `src/main.ts`. Those changes are in tasks flagged ⚠ with exact edits, kept as small as possible. The event contract (`src/input/events.ts`), `src/config/spells.ts` and `src/config/constants.ts` are not modified.

---

## Glossary

| Term | Meaning |
|---|---|
| **whisper caption** | The single line of faint text near the bottom centre that shows what the mic heard (the existing `.hud-heard` element) |
| **heard result** | One `HeardTranscript` from the speech adapter: `{ transcript, isFinal, match, alreadyCast }` |
| **normalised text** | A transcript lowercased, with punctuation removed and whitespace collapsed (see REQ-02) |
| **Whisper_Caption** | The new pure module `src/input/voice/whisperCaption.ts` |
| **caption kind** | `heard` (interim or not yet decided), `matched` (a spell was recognised; the heard words are tinted in its colour), `unmatched` (a final result matched nothing) |
| **hold** | Milliseconds the caption stays fully shown after its last update |
| **fade** | Milliseconds the caption takes to fade out after the hold |
| **Spell_Hints** | The new pure module `src/input/voice/spellHints.ts` that lists spell words from a spell config |
| **Listener_Set** | The new pure module `src/input/voice/listenerSet.ts`: add, remove and emit for any number of listeners |
| **Voice_Controller** | `src/input/voice/voiceController.ts` |
| **spell effect caption** | The existing `.hud-caption` element (spell label or fizzle reason), driven by `GameState` |

---

## Requirements

### REQ-01 Pure caption logic

**User story:** As a developer, I want the caption decisions in a pure module, so that they can be tested without a browser.

1. `src/input/voice/whisperCaption.ts` shall export the normalisation, the caption reducer and the phase function. It shall import only `SPELLS` and `SpellConfig` from `src/config/spells.ts` and types from `../events`. It shall not import the DOM, `eventBus`, `speechAdapter` or Three.js.
2. The reducer shall be a pure function of `(previous caption, heard result, now)`. It shall not read the clock.
3. Timing and opacity values shall be exported as one named constant `WHISPER_TIMING` in that module. They stay there, and are not added to `src/config/constants.ts`, which is a shared read-only contract.

### REQ-02 Normalisation

**User story:** As a player, I want heard words to look like a whisper, not a transcript.

1. `normaliseHeard(raw, maxChars)` shall return the text lowercased, with every character that is not a Unicode letter, digit, apostrophe or space replaced by a space, runs of whitespace collapsed to one space, and leading and trailing whitespace removed.
2. If the result is longer than `maxChars`, whole words shall be dropped from the **start** until it fits, so the newest words stay. If a single word is still longer than `maxChars`, only its last `maxChars` characters shall be kept.
3. The function shall be idempotent: `normaliseHeard(normaliseHeard(x, n), n)` equals `normaliseHeard(x, n)`.
4. `formatWhisper(text)` shall return `…text…`, with the Unicode ellipsis character. An empty text shall give an empty string.

### REQ-03 One caption, newest wins

**User story:** As a player, I want to see only what I am saying now.

1. The reducer shall keep at most one caption. A new heard result with non-empty normalised text shall replace the previous caption, including interim updates of the same utterance.
2. A heard result whose normalised text is empty shall leave the caption unchanged.
3. A heard result with `alreadyCast: true` shall leave the caption unchanged, so the tail of an utterance does not overwrite the flare of the spell it just cast.
4. Each replacement shall give the caption a higher `seq` than the one before. An unchanged caption keeps its `seq`.

### REQ-04 Fade timing

**User story:** As a player, I want old words to disappear by themselves.

1. A `heard` caption shall hold for about 2000 ms after its last update, then fade over about 600 ms, at about 0.45 opacity.
2. `whisperPhase(caption, now)` shall return `'visible'` while `now < shownAt + holdMs`, `'fading'` while `now < shownAt + holdMs + fadeMs`, and `'gone'` after that. For a fixed caption the phase shall never go backwards as `now` increases.
3. `null` shall be treated as `'gone'`.

### REQ-05 Matched spell

**User story:** As a player, I want to see that the game understood my spell.

1. A heard result with `match !== null` and `alreadyCast: false` shall produce a `matched` caption. Its text shall be the normalised heard words (as for any other caption), wrapped by `formatWhisper`. Its colour shall be that spell's `color` from `SPELLS`. The spell's name shall not appear in the whisper caption.
2. A `matched` caption shall be brighter than a `heard` caption (opacity 1), shall hold for about 900 ms and fade over about 700 ms.
3. The colour shall come from `SPELLS` only. No spell word or colour shall be hard-coded in the module or in the UI.

### REQ-06 Unmatched result

**User story:** As a player, I want a missed word to fade quickly so it does not nag me.

1. A **final** heard result with `match === null` and `alreadyCast: false` shall produce an `unmatched` caption showing the normalised words. It shall be dimmer than `heard` (about 0.22 opacity) and shall hold for less time than a `heard` caption (about 400 ms) and fade faster (about 400 ms).
2. An **interim** result with no match shall produce a `heard` caption.
3. The "nothing stirs" suffix of the current line is removed. The grey reason text for fizzles lives only in the spell effect caption.

### REQ-07 Fizzles keep their reason text

**User story:** As a player, I still want to know why a spell did nothing.

1. The existing `FIZZLE_TEXT` reasons and the `.hud-caption` fizzle behaviour shall not change. This feature shall not read `spellFizzle` or write to `.hud-caption`.

### REQ-08 Spell hint list

**User story:** As a new player, I want to see which words I can speak.

1. `spellHintWords(spells)` in `src/input/voice/spellHints.ts` shall take a `Record<SpellId, SpellConfig>` and return one lowercase word per spell, taken from its `label`, ordered by `key`.
2. The HUD shall build the list from `SPELLS` when it initialises. Adding a spell to `src/config/spells.ts` shall make it appear with no other change.
3. The list shall be faint and styled like words carved in stone. It shall be visible whenever the rest of the HUD is visible, and hidden with it.
4. The list shall be shown whether or not a microphone is available.

### REQ-09 `onSpeechHeard` API

**User story:** As a developer, I want a supported way to listen to what was heard.

1. `voiceController.ts` shall export `onSpeechHeard(listener): () => void`. The listener receives each `HeardTranscript`. The returned function removes that listener, and calling it more than once is harmless.
2. Any number of listeners shall be supported. Each shall receive every result, in registration order.
3. Registering or removing a listener from inside a listener shall not skip or repeat another listener for the current result.
4. A listener that throws shall not stop the other listeners, and shall not stop speech recognition or the `SPELL_SPOKEN` emit. The error shall be logged with `console.error`.
5. `voiceController.ts` shall re-export the `HeardTranscript` type.
6. Listeners shall be called whether or not `startVoice()` has run. Before recognition starts, none are called.
7. `setTranscriptListener` shall be removed once every caller has moved to `onSpeechHeard`. `sensors.html` shall keep working and show the same "last heard" line.
8. The `eventBus` contract and the `SPELL_SPOKEN` payload shall not change.

### REQ-10 Silent without a microphone

**User story:** As a player without a mic, I want the HUD to behave normally.

1. With no mic, no permission or no `SpeechRecognition`, no heard result is produced. The whisper caption shall stay hidden, no error shall be logged by this feature, and the spell hint list shall still be shown.

### REQ-11 No per-frame work

**User story:** As a player on a slow laptop, I want this feature to cost nothing per frame.

1. Nothing in this feature shall run inside `requestAnimationFrame` or `updateHud()`.
2. The whisper caption shall be updated only when a heard result arrives. Its fade shall be a CSS transition started by one `setTimeout`, replaced on every update.
3. The spell hint elements shall be created once at HUD initialisation.

### REQ-12 Presentation and accessibility

**User story:** As a player, I want the captions to be readable but never in the way.

1. The whisper caption and the hint list shall have `pointer-events: none`.
2. The whisper caption shall be lowercase, italic, in the HUD serif font, near the bottom centre. A `matched` caption shall use the spell's colour with a glow, at the same size as other whisper text.
3. The visible whisper caption shall be `aria-live="off"`, because interim updates would be read out repeatedly. A separate visually hidden element (`.hud-sr`, `aria-live="polite"`, `aria-atomic="true"`, the usual visually-hidden CSS pattern, no layout impact) shall be updated **only for final results**, with the normalised heard text, plus `Spell: <name>.` when a spell was recognised in that utterance. Because a spell is usually recognised on an interim result and its final result then arrives with `alreadyCast: true`, the recognised spell shall be remembered (for at most `ANNOUNCE_PENDING_MS`, 5 s) until the final result. This logic shall be pure (`reduceAnnouncement` in `whisperCaption.ts`) and tested. Added at review, before task 6.
4. Opacity changes for the whisper caption shall come from CSS classes and custom properties, never an inline `opacity`, so the `#hud.hud-hidden` rule keeps working.
5. With `prefers-reduced-motion: reduce`, the caption shall not blur or move, and its fade shall be near-instant.
6. The hint list shall have an accessible name, for example `aria-label="Spells you can speak"`.

### REQ-13 Boundaries and documentation

**User story:** As a teammate, I want the other lane's files changed as little as possible.

1. Changes to `src/main.ts`, `src/ui/hud.ts` and `src/ui/hud.css` shall be limited to the edits listed in the tasks flagged ⚠.
2. No file in `src/game/`, `src/render/` or `src/audio/` shall change.
3. `docs/PROGRESS.md`, `docs/KIRO_LOG.md` and any spec text that mentions `setTranscriptListener` shall be updated in the last task.
