# Spell Feedback — Design

**Lanes:** Senses (`src/input/voice/`, `src/input/devPage.ts`, `tests/`) for the logic and the API. World (`src/ui/hud.ts`, `src/ui/hud.css`) and shared (`src/main.ts`) for the wiring, in flagged tasks only.
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`.

---

## Data flow

```
Web Speech result
  speechAdapter.onresult
    matchSpell(transcript)  → SPELL_SPOKEN on eventBus (unchanged)
    heardListeners.emit({ transcript, isFinal, match, alreadyCast })      ← was a single slot
        │
        ├─ voiceController.onSpeechHeard(l) ─ main.ts → hud.showHeard(heard)   (game)
        └─ voiceController.onSpeechHeard(l) ─ devPage.ts "last heard" line     (sensors.html)

hud.showHeard(heard)
  next = reduceWhisper(current, heard, Date.now())      pure, whisperCaption.ts
  if next !== current: apply to DOM (text, --whisper-color/-opacity/-fade, .show), restart one timer
  timer(holdMs): remove .show → CSS fades over fadeMs
```

Nothing runs per frame. `updateHud()` is not touched. The only timer is one `setTimeout` that is replaced on each update.

---

## Module map

```
src/input/voice/
  listenerSet.ts      Pure. createListenerSet<T>(): { add(l) → remove, emit(value) }
  whisperCaption.ts   Pure. normaliseHeard, formatWhisper, reduceWhisper, whisperPhase, WHISPER_TIMING
  spellHints.ts       Pure. spellHintWords(spells)
  speechAdapter.ts    Uses a listener set instead of one slot; exports HeardTranscript
  voiceController.ts  New: onSpeechHeard(listener) → unsubscribe; re-exports HeardTranscript

src/input/devPage.ts  (sensors.html) moves from setTranscriptListener to onSpeechHeard

src/ui/hud.ts         ⚠ World lane: showHeard(heard), spell hint list built in initHud
src/ui/hud.css        ⚠ World lane: .hud-heard restyle, .hud-spells
src/main.ts           ⚠ shared: onSpeechHeard replaces setTranscriptListener
```

`whisperCaption.ts` lives in the Senses lane because it only turns voice results into caption decisions and has no DOM. The HUD imports it, as it already imports other lane modules such as `config/spells`.

---

## whisperCaption.ts

```typescript
import { SPELLS } from '../../config/spells';
import type { SpellId } from '../events';

export type WhisperKind = 'heard' | 'matched' | 'unmatched';

export interface WhisperCaption {
  readonly seq: number;          // increases on every replacement
  readonly kind: WhisperKind;
  readonly text: string;         // already formatted: "…be gone…"
  readonly color: string | null; // spell colour for 'matched', otherwise null
  readonly opacity: number;      // 0–1, level while visible
  readonly holdMs: number;
  readonly fadeMs: number;
  readonly shownAt: number;      // the `now` passed to the reducer
}

/** Structural subset of HeardTranscript, so this module does not import the adapter. */
export interface WhisperInput {
  readonly transcript: string;
  readonly isFinal: boolean;
  readonly match: { readonly spellId: SpellId } | null;
  readonly alreadyCast: boolean;
}

export const WHISPER_MAX_CHARS = 48;

export const WHISPER_TIMING = {
  heard:     { opacity: 0.45, holdMs: 2000, fadeMs: 600 },
  matched:   { opacity: 1,    holdMs: 900,  fadeMs: 700 },
  unmatched: { opacity: 0.22, holdMs: 400,  fadeMs: 400 },
} as const;

export function normaliseHeard(raw: string, maxChars: number): string;
export function formatWhisper(text: string): string;
export function reduceWhisper(
  prev: WhisperCaption | null,
  heard: WhisperInput,
  now: number,
): WhisperCaption | null;
export type WhisperPhase = 'visible' | 'fading' | 'gone';
export function whisperPhase(caption: WhisperCaption | null, now: number): WhisperPhase;
```

### Which caption shows

```
reduceWhisper(prev, heard, now):
  if heard.alreadyCast                      → prev          (tail of a cast utterance)
  text = normaliseHeard(heard.transcript, WHISPER_MAX_CHARS)
  if text === ''                            → prev
  if heard.match !== null:
      kind = 'matched'; color = SPELLS[heard.match.spellId].color   (text stays the heard words)
  else
      kind = heard.isFinal ? 'unmatched' : 'heard'; color = null
  return { seq: (prev?.seq ?? 0) + 1, kind, text: formatWhisper(text), color,
           ...WHISPER_TIMING[kind], shownAt: now }
```

A matched result keeps the heard words, so the player sees what the microphone made of their voice, tinted in the spell's colour. The spell's name is not shown here: `.hud-caption` names it, so the name appears once. An empty normalised text returns `prev` for every kind. `alreadyCast` is checked first so the tinted flare is not overwritten by the interim and final results of the same utterance.

The caption therefore shows whatever the browser transcribed ("begun", "be gone"). That is a feature: a mistranscription that still matched is visible, which helps the player and the developer.

### Normalisation

`raw.toLowerCase()`, then replace `[^\p{L}\p{N}' ]` with a space (Unicode flag), collapse `\s+` to a single space, trim. Straight and curly apostrophes are both kept, with the curly one mapped to a straight one so the result is stable. If longer than `maxChars`, split on spaces and drop words from the front until it fits. If one word remains and is still too long, `slice(-maxChars)` and trim.

### Phase

```
elapsed = now - caption.shownAt
elapsed < holdMs            → 'visible'
elapsed < holdMs + fadeMs   → 'fading'
else                        → 'gone'
```

The DOM layer does not call this per frame. It uses `holdMs` and `fadeMs` for its timer and CSS. `whisperPhase` exists so the timing rule is a tested property and so a future caller can ask "is it still visible?" without duplicating the arithmetic.

### Why the numbers live here

The project rule says tuning numbers come from `src/config/constants.ts`, which is a shared read-only contract. Adding keys needs both teammates' approval. The numbers stay in one exported constant, `WHISPER_TIMING`, in `whisperCaption.ts`, the same way `DEFAULT_CLOSE_THRESHOLD` lives in `blinkReducer.ts`. This is a decision, not a placeholder: they are not proposed for `constants.ts`.

---

## spellHints.ts

```typescript
export function spellHintWords(
  spells: Readonly<Record<SpellId, SpellConfig>>,
): readonly string[];
// label.toLowerCase(), sorted by `key` (string compare on "1".."5"), one entry per spell.
```

Taking the record as a parameter keeps the function testable with generated configs. The HUD calls `spellHintWords(SPELLS)` once in `initHud`.

---

## listenerSet.ts and onSpeechHeard

```typescript
export interface ListenerSet<T> {
  add(listener: (value: T) => void): () => void;   // returns remove; remove is idempotent
  emit(value: T): void;
  readonly size: number;
}
export function createListenerSet<T>(onError?: (err: unknown) => void): ListenerSet<T>;
```

- `emit` iterates a snapshot of the listeners, so adding or removing from inside a listener does not skip or repeat one for the current value. A listener removed during `emit` is still called for that value if it was in the snapshot; this is documented and tested.
- Each call is wrapped in `try/catch`. Errors go to `onError`, which defaults to `console.error`. One failing listener never stops the others.
- Registration allocates once per `add`, `emit` allocates a snapshot per heard result. That is a few times per second at most and never per frame.

`speechAdapter.ts` creates one `ListenerSet<HeardTranscript>` at module level and calls `emit` in the two places it currently calls `transcriptListener?.(…)`. It exports `onHeard = (l) => heardListeners.add(l)`. `voiceController.ts` exports:

```typescript
export type { HeardTranscript } from './speechAdapter';
export function onSpeechHeard(listener: (heard: HeardTranscript) => void): () => void;
```

`setTranscriptListener(listener | null)` is kept for one task as a deprecated wrapper (removes its previous listener, adds the new one) so `main.ts` and `devPage.ts` keep compiling while they move. The last code task deletes it.

---

## HUD changes (World lane, flagged)

### hud.ts

1. Imports: `reduceWhisper`, `WhisperCaption` from `../input/voice/whisperCaption`; `spellHintWords` from `../input/voice/spellHints`; the `HeardTranscript` type from `../input/voice/voiceController`.
2. Template: add `<ul class="hud-spells" aria-label="Spells you can speak"></ul>` as a direct child of `#hud`. Change `<div class="hud-heard" aria-live="polite">` to `<div class="hud-heard" aria-live="off">`.
3. `initHud`: fill `.hud-spells` once with one `<li>` per word from `spellHintWords(SPELLS)`.
4. Replace the body of `showHeard(transcript, isFinal, matched)` with `showHeard(heard: HeardTranscript)`: call `reduceWhisper`, and if the result is a new caption, set `textContent`, the custom properties `--whisper-color`, `--whisper-opacity`, `--whisper-fade`, add `show`, and restart one `setTimeout(holdMs)` that removes `show`.
5. No change to `updateHud()`, to the `last` cache or to the `.hud-caption` code.

### hud.css

1. `.hud-heard`: replace the grey colour, fixed opacity and `.final` rule with `opacity: 0`, `.show { opacity: var(--whisper-opacity, 0.45) }`, `transition: opacity var(--whisper-fade, 0.6s)`, lowercase italic serif, `color: var(--whisper-color, rgba(201, 211, 221, 0.9))` and a glow when `--whisper-color` is set (`.hud-heard.matched`). Add `pointer-events: none`.
2. New `.hud-spells`: bottom-right, a vertical list, small uppercase letter-spaced text, low alpha, with a carved look made from two `text-shadow` values (a pale 1 px highlight below and a dark 1 px shadow above). `pointer-events: none`, no list bullets.
3. `prefers-reduced-motion`: the transition becomes near-instant and the matched flare has no blur or letter-spacing animation.

Placement: the hint list is bottom-right, so it does not meet the lantern bar (bottom-left), the whisper line (bottom centre, 30 px) or the fear meter (top-right).

### main.ts

Replace the `setTranscriptListener(...)` block and its cleanup with:

```typescript
const offHeard = onSpeechHeard((heard) => showHeard(heard));
// … in the HMR dispose block: offHeard();
```

The `!heard.alreadyCast` filter moves into the pure reducer, which ignores those results itself.

---

## Interaction with the existing caption

| Moment | Whisper line | `.hud-caption` (unchanged) |
|---|---|---|
| Player says "be gone" (interim) | `…be gone…` faint | – |
| Matcher recognises it | `…be gone…` tinted crimson with a glow, 900 ms | – |
| Next frame, game applies the spell | fading | `BEGONE` big, crimson, 1.5 s |
| Spell is on cooldown | `…be gone…` tinted crimson | grey "the words catch in your throat" |
| Player mutters nonsense, final result | `…mumbling…` dim, gone in 800 ms | – |
| Keyboard cast, no speech | – | `BEGONE` big |

---

## Edge cases

- **Hidden phases.** The whisper and hints are direct children of `#hud`, so `#hud.hud-hidden` fades them. Opacity is a class and a custom property, never inline, so that rule still wins.
- **Two utterances back to back.** The second replaces the first, even if the first is still in its hold.
- **Very long transcripts.** Only the newest words (up to 48 characters) are shown.
- **No `SpeechRecognition`.** No results, no caption, no error from this feature.
- **Mic lost mid-game.** The caption fades out by itself. Hints stay.
- **HMR.** `initHud` rebuilds the DOM, `offHeard()` removes the listener, and the module-level timer is cleared in the HUD cleanup function.

---

## Testing

- `tests/whisperCaption.test.ts`: unit tests plus fast-check properties (listed in the tasks).
- `tests/spellHints.test.ts`: unit tests and generated spell configs.
- `tests/listenerSet.test.ts`: order, unsubscribe, re-entrancy, error isolation, with properties.
- `tests/voiceController.test.ts`: `onSpeechHeard` returns an unsubscribe function and is importable in Vitest's node environment (the adapters touch browser APIs only inside functions).
- Browser check with Playwright against `npm run dev` (`?skip`): call `showHeard` with synthetic results, screenshot the line, check the computed `pointer-events` and the hint list. Real speech cannot be automated, so one manual check with a mic is listed in the last task.
