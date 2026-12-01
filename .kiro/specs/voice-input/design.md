# Voice Input — Design

**Lane:** Senses (`src/input/voice/`, `tests/`)
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`

---

## Overview

The voice-input system turns spoken spells and vocal loudness into typed `GameEvent` payloads on `eventBus`. It is composed of two pure-function cores (spell matching and volume classification) and two thin browser-API adapters (Web Speech and Web Audio), all coordinated by a single lifecycle controller.

The hard boundary: nothing in `src/input/voice/` may import Three.js, game state, or any World-lane module. The two pure modules have no browser-API imports at all, so they are testable with fast-check without a microphone.

- RMS loudness is computed entirely in the browser (no upload).
- The Web Speech API sends audio to the browser vendor's speech recognition servers; it does not run on-device.

---

## Architecture

### Component Diagram

```
┌──────────────────────────────────────────────────────────────────┐
│  BROWSER APIs                                                    │
│                                                                  │
│  SpeechRecognition ──────► speechAdapter.ts ──► spellMatcher.ts │
│  (continuous mode)         (interim + final    (pure fn: string  │
│                             results)            → match | null)  │
│                                   │                              │
│                                   ▼                              │
│                            eventBus.emit(SPELL_SPOKEN)           │
│                                                                  │
│  getUserMedia ──► AudioContext ──► micAdapter.ts ──► volumeClassifier.ts │
│  (audio stream)   AnalyserNode    (≤10 Hz poll)    (pure fn: Float32Array │
│                                        │             → {rms, isShouting}) │
│                                        ▼                         │
│                            eventBus.emit(VOLUME)                 │
│                                                                  │
│  voiceController.ts ── startVoice() / stopVoice()                │
│  (coordinates both adapters, handles SENSOR_LOST gracefully)     │
│                                                                  │
│  eventBus ◄──────────────────── SENSOR_LOST on any failure       │
└──────────────────────────────────────────────────────────────────┘

   ▲                              ▲
   │                              │
src/input/events.ts        src/config/spells.ts
src/config/constants.ts    (read-only contracts)
```

### Module Map

```
src/input/voice/
  spellMatcher.ts       Pure — known-variants map + Levenshtein + filler strip
  volumeClassifier.ts   Pure — RMS computation + shout threshold
  rmsHistory.ts         Pure — fixed-size ring buffer of (time, rms) + peak over a window
  speechAdapter.ts      Browser adapter — SpeechRecognition ownership
  micAdapter.ts         Browser adapter — getUserMedia + AnalyserNode ownership
  voiceController.ts    Lifecycle entry point — startVoice() / stopVoice()
```

### Data Flow Summary

```
[Mic hardware]
     │
     ▼
micAdapter  ──(Float32Array)──► volumeClassifier ──► VOLUME event
     │                                                     │
     └──(getPeakRms(1500 ms) via voiceController)────► speechAdapter
                                                            │
[Speech Recognition API]                                   │
     │                                                     │
     ▼                                                     │
speechAdapter ──(transcript string)──► spellMatcher ──► SPELL_SPOKEN event
                                                   (attaches peak rms over the utterance as volume;
                                                    results arrive after the speaker stops, so latest rms is ~0)
```

---

## Components and Interfaces

### 1. `spellMatcher.ts` — Pure Spell Matching

**Responsibilities:** Accept a raw transcript string and return the best-matching spell or `null`.

**Exports:**

```typescript
import type { SpellId } from '../events';

export interface SpellMatch {
  spellId: SpellId;
  confidence: number; // [0, 1]
}

export const MATCH_THRESHOLD: number;    // 0.75 — comparison is strict (>)
export const KNOWN_VARIANTS: Readonly<Record<string, string>>;

/** Returns the best spell match strictly above MATCH_THRESHOLD, or null. */
export function matchSpell(transcript: string): SpellMatch | null;
```

**Allowed imports:**
```typescript
import type { SpellId } from '../events';
import { SPELLS } from '../../config/spells';
// No browser APIs. No DOM. No eventBus.
```

**Fuzzy Match Pipeline (called in this order):**

```
transcript
  │
  ▼
1. normalise(transcript)
   - toLowerCase()
   - trim()
   - collapse multiple spaces to single space

  │
  ▼
2. Apply KNOWN_VARIANTS to each token
   - split on whitespace → rawTokens[]
   - replace any token that appears as a key in KNOWN_VARIANTS with its value
   - e.g. 'begun' → 'begone', 'ignight' → 'ignite'

  │
  ▼
3. stripFiller(tokens)
   - remove tokens that appear in FILLER_WORDS set
   - FILLER_WORDS = ['um', 'uh', 'ah', 'er', 'please', 'cast', 'say', 'the', 'a', 'an', 'oh', 'hey']

  │
  ▼
4. Build candidate set
   - individual tokens (after variant substitution + filler strip)
   - adjacent-pair concatenations: for each pair of neighbouring tokens,
     concatenate without a space and add to candidates
     e.g. ['be', 'gone'] → adds 'begone'; ['cast', 'silence'] → adds 'castsilence'

  │
  ▼
5. For each candidate and each SpellId:
     a. exactScore = candidate === label.toLowerCase() ? 1.0 : 0
     b. editScore  = levenshteinScore(candidate, label.toLowerCase())
                   = max(0, 1 − editDist / max(candidate.length, label.length))
     c. candidateConf = max(exactScore, editScore)

  │
  ▼
6. Pick the (spellId, confidence) pair with the highest candidateConf across
   all candidates × all spells.

  │
  ▼
7. If bestConf > MATCH_THRESHOLD (strict greater-than), return { spellId, confidence }
   Else return null
```

**Why strict greater-than (`>`) instead of `>=`:**

Single-edit mishearings of 4-letter words produce a score of exactly 0.75.
For example `'rust'` vs `'rest'`: editDist=1, max(4,4)=4, score = 1−1/4 = **0.75**.
Using `>=` would match `'rust'` → `rest`, `'best'` → `rest`, and other false positives.
Using strict `>` blocks scores exactly at the threshold while still passing genuine
close matches like `'begonne'` (score ≈0.857), `'wrest'` (score = 0.800 — blocked by
variant map anyway), `'reveil'` (score ≈0.833), and `'silent'` (via KNOWN_VARIANTS).

**Levenshtein distance — iterative DP (O(m·n) time, O(n) space):**

```typescript
function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1]);
    }
    prev.splice(0, prev.length, ...curr);
  }
  return prev[b.length];
}
```

**Known phonetic variants (`KNOWN_VARIANTS`):**

| Heard token | Canonical label | Mechanism |
|-------------|-----------------|-----------|
| `'begun'` | `'begone'` | variant map |
| `'ignight'` | `'ignite'` | variant map |
| `'silent'` | `'silence'` | variant map |
| `'silents'` | `'silence'` | variant map |
| `'reveil'` | `'reveal'` | variant map |
| `'wrest'` | `'rest'` | variant map |
| `'be gone'` | `'begone'` | adjacent-pair concatenation |

The design originally listed Soundex as an additional scoring path. Soundex was
removed because its codes for the explicitly-prohibited false-positive words
(`'rust'` R230≡`'rest'`, `'rival'` R140≡`'reveal'`, `'best'`, `'raised'`,
`'roost'`) all coincide with real spell labels, and no Levenshtein gate can
distinguish them from genuine mishearings at any single threshold value.
Soundex helpers remain exported (`soundex`, `soundexMatch`) but are not called
by `matchSpell`.

**Constants exported from `spellMatcher.ts`:**

```typescript
// Strict > comparison explained above.
export const MATCH_THRESHOLD = 0.75;

// Keys are lowercase mis-heard tokens; values are canonical lowercase labels.
export const KNOWN_VARIANTS: Readonly<Record<string, string>> = { ... };
```

---

### 2. `volumeClassifier.ts` — Pure Volume Classification

**Responsibilities:** Compute normalised RMS from a raw audio buffer and classify shouting.

**Exports:**

```typescript
import { SHOUT_RMS_THRESHOLD } from '../../config/constants';

export interface VolumeResult {
  rms: number;         // [0, 1], clamped
  isShouting: boolean; // rms >= SHOUT_RMS_THRESHOLD
}

/** Pure function — no browser APIs, no eventBus. */
export function classifyVolume(samples: Float32Array): VolumeResult;
```

**Algorithm:**

```
1. If samples.length === 0, return { rms: 0, isShouting: false }.

2. Sanitise: for each sample, if it is NaN or non-finite (Infinity, -Infinity), treat it as 0.

3. sumOfSquares = Σ (sanitised[i] * sanitised[i]) for i in [0, length)

4. rawRms = Math.sqrt(sumOfSquares / samples.length)

5. rms = Math.max(0, Math.min(1, rawRms))   // clamp to [0, 1]

6. isShouting = rms >= SHOUT_RMS_THRESHOLD  // from src/config/constants.ts

7. return { rms, isShouting }
```

**Allowed imports:** Only `SHOUT_RMS_THRESHOLD` from `src/config/constants.ts`. No DOM, no Web Audio nodes, no `eventBus`.

---

### 3. `speechAdapter.ts` — Web Speech API Adapter

**Responsibilities:** Own the `SpeechRecognition` lifecycle, feed transcripts to `spellMatcher`, emit `SPELL_SPOKEN` and `SENSOR_LOST`.

**Exports:**

```typescript
export function startSpeech(getSpellVolume: () => number): void;
export function stopSpeech(): void;
```

**Internal state:**

```typescript
let recognition: SpeechRecognition | null = null;
let stopping = false; // set by stopSpeech() to suppress auto-restart
const emittedIndices = new Set<number>(); // tracks result indices already emitted
```

**Start-up sequence:**

```typescript
function startSpeech(getSpellVolume: () => number): void {
  const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  if (!Ctor) {
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'mic',
                    reason: 'SpeechRecognition not supported' });
    return;
  }
  recognition = new Ctor();
  recognition.continuous     = true;
  recognition.interimResults = true;
  recognition.lang           = 'en-US';

  recognition.onresult = (event) => {
    if (emittedIndices.has(event.resultIndex)) return;
    const result = event.results[event.resultIndex];
    const transcript = result[0].transcript;
    const match = matchSpell(transcript);
    if (match !== null) {
      emittedIndices.add(event.resultIndex);
      eventBus.emit({
        type: 'SPELL_SPOKEN',
        spell: match.spellId,
        confidence: match.confidence,
        volume: getSpellVolume(), // peak rms over ~1.5 s, not the silence after
      });
    }
  };

  recognition.onerror = (event) => {
    const kind = classifySpeechError(event.error); // routine | transient | fatal
    // Routine codes ('no-speech', 'aborted') just let onend restart.
    // 'network' adds one; 'no-speech' (service reachable) resets to 0; onresult also resets
    transientFailures = updateTransientFailures(transientFailures, event.error);
    if (kind === 'routine') return;
    if (kind === 'transient') {                     // 'network'
      const d = decideTransientRetry(transientFailures);
      if (d.action === 'retry') { pendingRetryMs = d.delayMs; return; } // 1 s, 2 s
      // 3rd consecutive network failure: fall through and give up
    }
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'mic', reason: event.error });
    stopping = true; // real failure: no auto-restart; startVoice() can recover it
    state = 'failed';
  };

  recognition.onend = () => {
    if (stopping || recognition !== instance) return; // ignore stale instances
    const restart = () => {
      emittedIndices.clear(); // a restarted session numbers results from 0 again
      instance.start();
    };
    if (pendingRetryMs !== null) { retryTimer = setTimeout(restart, pendingRetryMs); pendingRetryMs = null; }
    else restart();
  };

  recognition.start();
}
```

**Stop sequence:**

```typescript
function stopSpeech(): void {
  stopping = true;
  emittedIndices.clear();
  recognition?.stop();
  recognition = null;
}
```

---

### 4. `micAdapter.ts` — Web Audio Volume Adapter

**Responsibilities:** Own the `getUserMedia` stream and `AnalyserNode`, poll at ≤10 Hz, emit `VOLUME`, keep a fixed-size ring buffer of recent rms (`rmsHistory.ts`, no allocation per sample), expose `getLatestRms()` and `getPeakRms(windowMs)`; the peak is used for `SPELL_SPOKEN.volume`.

**Exports:**

```typescript
export async function startMic(): Promise<void>;
export function stopMic(): void;
export function getLatestRms(): number;
export function getPeakRms(windowMs: number): number; // highest rms in the last windowMs, [0, 1]
```

**Start-up sequence:**

```typescript
async function startMic(): Promise<void> {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } catch (err) {
    eventBus.emit({
      type: 'SENSOR_LOST', sensor: 'mic',
      reason: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  audioContext = new AudioContext();
  analyser     = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  audioContext.createMediaStreamSource(stream).connect(analyser);

  const buffer = new Float32Array(analyser.fftSize);
  intervalId = setInterval(() => {
    analyser!.getFloatTimeDomainData(buffer);
    const { rms, isShouting } = classifyVolume(buffer);
    latestRms = rms;
    eventBus.emit({ type: 'VOLUME', rms, isShouting });
  }, 100);
}
```

**Stop sequence:**

```typescript
function stopMic(): void {
  if (intervalId !== null) { clearInterval(intervalId); intervalId = null; }
  analyser?.disconnect();
  analyser = null;
  audioContext?.close();
  audioContext = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  latestRms = 0;
}
```

---

### 5. `voiceController.ts` — Lifecycle Controller

**Exports:**

```typescript
export async function startVoice(): Promise<void>;
export function stopVoice(): void;
```

**Implementation sketch:**

```typescript
let started = false;

export async function startVoice(): Promise<void> {
  // Pure decision: first call starts both; later calls restart only adapters a
  // real failure stopped (getMicState() === 'failed' / getSpeechState() === 'failed')
  // and resume a suspended mic (getMicState() === 'suspended').
  const plan = planVoiceStart(started, getMicState(), getSpeechState());
  started = true;
  if (plan.startMic) await startMic();           // mic first — rms history is filling from here
  else if (plan.resumeMic) await resumeMic();    // resume() then SENSOR_LOST 'AudioContext <state>' if still not running
  if (plan.startSpeech) startSpeech(() => getPeakRms(SPELL_VOLUME_WINDOW_MS)); // 1500 ms peak as spell volume
}

export function stopVoice(): void {
  if (!started) return;
  stopSpeech();
  stopMic();
  started = false;
}
```

---

## Data Models

### `SpellMatch` (exported from `spellMatcher.ts`)

```typescript
interface SpellMatch {
  spellId: SpellId;   // one of 'begone' | 'ignite' | 'silence' | 'reveal' | 'rest'
  confidence: number; // number in (MATCH_THRESHOLD, 1]
}
```

### `VolumeResult` (internal to `volumeClassifier.ts`)

```typescript
interface VolumeResult {
  rms: number;         // number in [0, 1], clamped
  isShouting: boolean;
}
```

### Events emitted (from `src/input/events.ts`, read-only)

| Event | Emitter | When |
|-------|---------|------|
| `SPELL_SPOKEN { spell, confidence, volume }` | `speechAdapter` | A spell is matched above threshold |
| `VOLUME { rms, isShouting }` | `micAdapter` | Each 100 ms poll cycle |
| `SENSOR_LOST { sensor: 'mic', reason }` | `speechAdapter` or `micAdapter` | API unavailable or error |

---

## Correctness Properties

### Property 1: Every spell label matches itself with full confidence

For any spell id in `SpellId`, passing `SPELLS[id].label` as the transcript to `matchSpell` SHALL return a result where `result.spellId === id` and `result.confidence === 1.0`.

**Validates: Requirements 6.1**

### Property 2: Strings far from every spell label never match

For any random lowercase string of length ≥ 12, `matchSpell` SHALL return `null`. A random lowercase string of 12+ characters has no entry in `KNOWN_VARIANTS`, cannot survive filler stripping to form a close match, and its edit-distance score against every 4–7 character spell label falls at or below `MATCH_THRESHOLD`.

**Validates: Requirements 6.2**

### Property 3: Filler and casing do not prevent a correct match

For any spell id and any combination of filler words drawn from the known filler set prepended or appended around the spell label (with any mix of upper/lower case on the label characters), `matchSpell` SHALL return a result where `result.spellId === id`.

**Validates: Requirements 6.3**

### Property 4: `isShouting` is the exact threshold comparison

For any float value `v` in `[0, 1]`, constructing a `Float32Array` where every sample equals `v` and passing it to `classifyVolume` SHALL yield `isShouting === (v >= SHOUT_RMS_THRESHOLD)`.

**Validates: Requirements 6.4**

### Property 5: RMS is always in `[0, 1]`

For any `Float32Array` of arbitrary float values (including values outside `[-1, 1]`, `Infinity`, `-Infinity`, `NaN`, and empty arrays), `classifyVolume` SHALL return `rms` satisfying `0 <= rms <= 1`.

**Validates: Requirements 6.5**

---

## Error Handling

| Failure | Where detected | Response |
|---------|---------------|----------|
| `SpeechRecognition` absent | `speechAdapter.startSpeech()` | Emit `SENSOR_LOST { sensor: 'mic', reason: 'SpeechRecognition not supported' }`; return; keyboard fallback remains active |
| `SpeechRecognition.onerror` fires with a real failure (`not-allowed`, `service-not-allowed`, `audio-capture`, `language-not-supported`) | `recognition.onerror` via `classifySpeechError` | Emit `SENSOR_LOST { sensor: 'mic', reason: event.error }`; stop auto-restart until `startVoice()` is called again |
| `SpeechRecognition.onerror` fires with `network` (transient) | `recognition.onerror` via `classifySpeechError` / `decideTransientRetry` | Restart after 1 s, then 2 s; on the 3rd consecutive network failure emit `SENSOR_LOST { sensor: 'mic', reason: 'network' }` and stop; any result or a `no-speech` error resets the count; `stopSpeech()` cancels a pending retry |
| `SpeechRecognition.onerror` fires with a routine code (`no-speech` after silence, `aborted` on restart, or any other code) | `recognition.onerror` | Emit nothing; `onend` auto-restarts recognition |
| `SpeechRecognition.onend` fires unexpectedly | `recognition.onend` | Auto-restart `recognition.start()` unless `stopSpeech()` was called first |
| `getUserMedia` rejected | `startMic()` catch | Emit `SENSOR_LOST { sensor: 'mic', reason: err.message }`; return |
| Transcript matches nothing | `speechAdapter.onresult` | Emit nothing (matcher returns `null`) |
| `startVoice()` called again while healthy | `voiceController` via `planVoiceStart` | No-op |
| `startVoice()` called again after a fatal error | `voiceController` via `planVoiceStart` | Restart only the failed adapter(s): speech if a fatal `onerror` stopped it, mic if `getUserMedia` was rejected; never retry an unsupported `SpeechRecognition` |
| `startVoice()` called again while the mic's `AudioContext` is suspended | `voiceController` via `planVoiceStart` → `micAdapter.resumeMic()` | Call `resume()`; if still not running, emit `SENSOR_LOST { sensor: 'mic', reason: 'AudioContext <state>' }` |
| `stopVoice()` before `startVoice()` | `voiceController` | Guard flag `started`; call is a no-op |

---

## Testing Strategy

### Dual Testing Approach

**Unit tests** cover concrete scenarios and edge cases; **property-based tests** verify the mathematical invariants of the two pure functions across thousands of generated inputs.

Adapters (`speechAdapter`, `micAdapter`, `voiceController`) are integration-tested only via manual browser smoke tests.

### Unit Tests — Spell Matcher (`tests/spellMatcher.test.ts`)

| Input | Expected output |
|-------|----------------|
| `'begone'` (exact lowercase) | `{ spellId: 'begone', confidence: 1.0 }` |
| `'BEGONE'` (exact uppercase) | `{ spellId: 'begone', confidence: 1.0 }` |
| `'  rest  '` (whitespace) | `{ spellId: 'rest', confidence: 1.0 }` |
| `'please begone'` | matches `begone` |
| `'cast silence please'` | matches `silence` |
| `'be gone'` | matches `begone` (adjacent-pair) |
| `'begun'` | matches `begone` (KNOWN_VARIANTS) |
| `'ignight'` | matches `ignite` (KNOWN_VARIANTS) |
| `'silent'` | matches `silence` (KNOWN_VARIANTS) |
| `'reveil'` | matches `reveal` (KNOWN_VARIANTS) |
| `'wrest'` | matches `rest` (KNOWN_VARIANTS) |
| `'begonne'` | matches `begone`, confidence < 1.0 (edit distance) |
| `'begone ignite'` | returns a match with confidence 1.0 |
| `''` | `null` |
| `'hello'` | `null` |
| `'123456789012345'` | `null` |
| `'rust'` | `null` (editScore = 0.75, NOT strictly > MATCH_THRESHOLD) |
| `'roost'` | `null` (editScore < MATCH_THRESHOLD) |
| `'raised'` | `null` (editScore < MATCH_THRESHOLD) |
| `'rival'` | `null` (editScore < MATCH_THRESHOLD) |
| `'best'` | `null` (editScore = 0.75, NOT strictly > MATCH_THRESHOLD) |

### Property-Based Tests (fast-check, in `tests/spellMatcher.test.ts`)

**Property 1 — Label self-match:**
```typescript
fc.assert(fc.property(
  fc.constantFrom(...(Object.keys(SPELLS) as SpellId[])),
  (id) => {
    const result = matchSpell(SPELLS[id].label);
    return result !== null && result.spellId === id && result.confidence === 1.0;
  },
));
```

**Property 2 — Distant strings never match:**
```typescript
fc.assert(fc.property(
  fc.string({
    minLength: 12,
    maxLength: 40,
    unit: fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'.split('')),
  }),
  (s) => matchSpell(s) === null,
));
```

**Property 3 — Filler and casing tolerance:**
```typescript
const FILLER = ['um', 'uh', 'please', 'cast', 'say', 'the', 'oh', 'hey'];
fc.assert(fc.property(
  fc.constantFrom(...(Object.keys(SPELLS) as SpellId[])),
  fc.array(fc.constantFrom(...FILLER), { maxLength: 3 }),
  fc.array(fc.constantFrom(...FILLER), { maxLength: 3 }),
  fc.boolean(),
  (id, prefix, suffix, upperCase) => {
    const label = upperCase ? SPELLS[id].label.toUpperCase() : SPELLS[id].label.toLowerCase();
    const transcript = [...prefix, label, ...suffix].join(' ');
    const result = matchSpell(transcript);
    return result !== null && result.spellId === id;
  },
));
```

### File Boundaries (import rules)

| File | May import | Must NOT import |
|------|-----------|-----------------|
| `spellMatcher.ts` | `src/input/events.ts` (types), `src/config/spells.ts` | DOM, Web Audio, `eventBus` instance, Three.js |
| `volumeClassifier.ts` | `src/config/constants.ts` | DOM, Web Audio, `eventBus` instance, Three.js |
| `speechAdapter.ts` | `spellMatcher.ts`, `src/input/events.ts`, `eventBus` | Three.js, game state, `src/game/`, `src/render/` |
| `micAdapter.ts` | `volumeClassifier.ts`, `rmsHistory.ts`, `src/input/events.ts`, `eventBus` | Three.js, game state, `src/game/`, `src/render/` |
| `voiceController.ts` | `speechAdapter.ts`, `micAdapter.ts` | Three.js, game state, `src/main.ts` |