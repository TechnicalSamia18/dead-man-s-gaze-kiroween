# Implementation Plan: Voice Input

**Lane:** Senses only. Do not edit `src/game/`, `src/render/`, `src/audio/`, `src/ui/`, or `src/main.ts`.
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`.
**Every task ends with `npm run typecheck` and `npm test` both passing.**

---

## Overview

Build the five modules that turn spoken words and microphone loudness into typed `GameEvent` payloads on `eventBus`. Tasks 1 and 2 are pure functions with no browser-API dependencies — build and test them first. Tasks 3 and 4 are thin browser-API adapters that own `SpeechRecognition` and `getUserMedia` respectively. Task 5 wires both adapters together behind a single `startVoice()` / `stopVoice()` lifecycle entry point with graceful degradation to keyboard fallback.

---

## Tasks

- [x] 1. Spell matcher + tests
  - Create `src/input/voice/spellMatcher.ts` and `tests/spellMatcher.test.ts`
  - Implement the pure `matchSpell(transcript: string): SpellMatch | null` function with no browser APIs, DOM, or `eventBus` imports
  - Export `MATCH_THRESHOLD = 0.75` and `KNOWN_VARIANTS` as named constants (see note below)
  - Pipeline: normalise → apply KNOWN_VARIANTS substitutions → strip filler words → score individual tokens and adjacent-pair concatenations via exact match and Levenshtein edit-distance → return best match strictly above `MATCH_THRESHOLD`
  - Levenshtein score: `max(0, 1 - editDist / max(a.length, b.length))`
  - Threshold comparison is strict (`>`): a score of exactly 0.75 does NOT match. This correctly blocks single-edit mishearings of 4-letter words like `'rust'` vs `'rest'` (editDist=1, max(4,4)=4, score=0.75) while still matching `'begonne'` (score≈0.857) and `'wrest'` via KNOWN_VARIANTS
  - KNOWN_VARIANTS (pre-scoring substitution table): `begun→begone`, `ignight→ignite`, `silent→silence`, `silents→silence`, `reveil→reveal`, `wrest→rest`
  - Adjacent-pair step: for each pair of neighbouring tokens (after variants + filler strip), concatenate without a space and add to the candidate set (handles `'be gone'` → `'begone'`)
  - Filler words to strip: `['um', 'uh', 'ah', 'er', 'please', 'cast', 'say', 'the', 'a', 'an', 'oh', 'hey']`
  - Import spell labels exclusively from `src/config/spells.ts` and `SpellId` type from `src/input/events.ts`; no spell strings hard-coded
  - Soundex helpers (`soundex`, `soundexMatch`) are present and exported but NOT called by `matchSpell` — see implementation note in source file
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10_

  - [x] 1.1 Write unit tests for spell matcher
    - Exact lowercase label → `confidence === 1.0` for each of the 5 spells
    - Exact uppercase label (`'BEGONE'`) → `confidence === 1.0`
    - Label with leading/trailing whitespace → matches
    - `'please begone'` (filler prefix) → matches `begone`
    - `'cast silence please'` (filler wrap) → matches `silence`
    - `'be gone'` → matches `begone` (adjacent-pair concatenation)
    - `'begun'` → matches `begone` (KNOWN_VARIANTS)
    - `'ignight'` → matches `ignite` (KNOWN_VARIANTS)
    - `'silent'` → matches `silence` (KNOWN_VARIANTS)
    - `'reveil'` → matches `reveal` (KNOWN_VARIANTS)
    - `'wrest'` → matches `rest` (KNOWN_VARIANTS)
    - `'begonne'` (one edit away) → matches `begone` with `confidence < 1.0`
    - Transcript with two spell words → highest-confidence spell wins
    - Empty string → `null`
    - `'hello'` (unrelated) → `null`
    - String of 15+ digits → `null`
    - `'rust'` → `null` (editScore = 1−1/4 = 0.75, NOT strictly > MATCH_THRESHOLD)
    - `'roost'` → `null` (editScore < MATCH_THRESHOLD)
    - `'raised'` → `null` (editScore < MATCH_THRESHOLD)
    - `'rival'` → `null` (editScore < MATCH_THRESHOLD)
    - `'best'` → `null` (editScore = 1−1/4 = 0.75 vs `'rest'`, NOT strictly > MATCH_THRESHOLD)
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6_

  - [x] 1.2 Write property test for label self-match
    - **Property 1: Every spell label matches itself with full confidence**
    - For any `id` in `SpellId`, `matchSpell(SPELLS[id].label)` returns `{ spellId: id, confidence: 1.0 }`
    - **Validates: Requirements 6.1**

  - [x] 1.3 Write property test for distant-string null
    - **Property 2: Strings far from every spell label never match**
    - For any random lowercase string of length ≥ 12, `matchSpell(s)` returns `null`
    - Use `fc.string({ minLength: 12, maxLength: 40, unit: fc.constantFrom(...chars) })`
    - **Validates: Requirements 6.2**

  - [x] 1.4 Write property test for filler and casing tolerance
    - **Property 3: Filler and casing do not prevent a correct match**
    - For any spell id, any prefix array and suffix array drawn from the filler word set (up to 3 each), and any case variant of the label, the result matches the expected spell id
    - **Validates: Requirements 6.3**

  Completion check: `npm run typecheck && npm test` pass. No test imports from DOM, MediaPipe, Three.js, or browser APIs.

---

- [x] 2. Volume classifier + tests
  - Create `src/input/voice/volumeClassifier.ts` and `tests/volumeClassifier.test.ts`
  - Implement the pure `classifyVolume(samples: Float32Array): VolumeResult` function
  - Algorithm: empty array → `{ rms: 0, isShouting: false }`; otherwise `rawRms = sqrt(Σ s[i]² / n)`; clamp to `[0, 1]`; `isShouting = rms >= SHOUT_RMS_THRESHOLD`
  - Import `SHOUT_RMS_THRESHOLD` exclusively from `src/config/constants.ts`; never hard-code the value
  - No browser APIs, DOM globals, Web Audio nodes, or `eventBus` imports
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

  - [x] 2.1 Write unit tests for volume classifier
    - Empty `Float32Array` → `{ rms: 0, isShouting: false }`
    - All-zero samples → `{ rms: 0, isShouting: false }`
    - All samples at `0.5` → `rms ≈ 0.5`, `isShouting` matches threshold comparison
    - All samples at `2.0` (above normal range) → `rms` clamped to `1.0`
    - Mixed positive and negative samples → RMS equals expected value
    - Single sample at exactly `SHOUT_RMS_THRESHOLD` → `isShouting === true`
    - Single sample just below threshold → `isShouting === false`
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6_

  - [x] 2.2 Write property test for isShouting threshold invariant
    - **Property 4: `isShouting` is the exact threshold comparison**
    - For any `v` in `[0, 1]` and any length `n ∈ [1, 2048]`, filling a `Float32Array(n)` with `v` and calling `classifyVolume` yields `isShouting === (rms >= SHOUT_RMS_THRESHOLD)`
    - Use `fc.float({ min: 0, max: 1, noNaN: true })` and `fc.integer({ min: 1, max: 2048 })`
    - **Validates: Requirements 6.4**

  - [x] 2.3 Write property test for RMS clamp invariant
    - **Property 5: RMS is always in `[0, 1]`**
    - For any `Float32Array` of arbitrary float values (including values outside `[-1, 1]`, and empty arrays), `classifyVolume` returns `rms` satisfying `0 <= rms <= 1`
    - The generator MUST make NaN, `Infinity` and `-Infinity` common, not just possible: weight `fc.float({ noNaN: false })` equally with `fc.constantFrom(NaN, Infinity, -Infinity)` via `fc.oneof`, so most generated arrays contain at least one special value
    - Why: `fc.float({ noNaN: false })` alone almost never yields NaN in short arrays, so with the default 100 runs the property passed even against code with no NaN handling (it only failed at 10,000 runs, smallest case `[NaN]`). The weighted generator catches that bug within 100 runs
    - The property verifies that even with NaN/Infinity samples, `rms` is always in `[0, 1]` because the classifier sanitises those values to `0` before computing RMS
    - Use `fc.array(fc.oneof({ arbitrary: fc.float({ noNaN: false }), weight: 1 }, { arbitrary: fc.constantFrom(NaN, Infinity, -Infinity), weight: 1 }), { maxLength: 2048 })` with the default `numRuns`
    - **Validates: Requirements 6.5**

  Completion check: `npm run typecheck && npm test` pass. No test imports from DOM, MediaPipe, Three.js, or browser APIs.

---

- [x] 3. Web Speech adapter
  - Create `src/input/voice/speechAdapter.ts`
  - Exports: `startSpeech(getSpellVolume: () => number): void` and `stopSpeech(): void`
  - On start: check `window.SpeechRecognition ?? window.webkitSpeechRecognition`; if absent, emit `SENSOR_LOST { sensor: 'mic', reason: 'SpeechRecognition not supported' }` and return
  - Configure with `continuous: true`, `interimResults: true`, `lang: 'en-US'`
  - On each result: process only `event.results[event.resultIndex]` (top alternative, index 0); pass transcript to `matchSpell`; if match non-null emit `SPELL_SPOKEN { spell, confidence, volume: getSpellVolume() }`, where the controller passes the peak rms over ~1500 ms (results arrive after the speaker stops, so the latest rms would be ~0)
  - Deduplication via `emittedIndices: Set<number>`: in `onresult`, if `emittedIndices.has(event.resultIndex)` return immediately without calling `matchSpell`; if a match is found, add `event.resultIndex` to `emittedIndices` before emitting `SPELL_SPOKEN`
  - In `stopSpeech()`: call `emittedIndices.clear()` to reset state for a fresh session
  - On `onerror`: classify with the pure `classifySpeechError()` (`src/input/voice/speechErrors.ts`, unit-tested in `tests/speechErrors.test.ts`). `network` is transient: count consecutive network failures with the pure `updateTransientFailures()` (reset by any `onresult` and by a `no-speech` error, which proves the service is reachable), and use the pure `decideTransientRetry(n)` to restart after 1 s, then 2 s, giving up on the 3rd (emit `SENSOR_LOST` and stop as below); `stopSpeech()` cancels a pending retry. Real failures (`not-allowed`, `service-not-allowed`, `audio-capture`, `language-not-supported`) emit `SENSOR_LOST { sensor: 'mic', reason: event.error }` and set `stopping = true`, so recognition stays stopped until `startVoice()` is called again (see Task 5). Routine codes (`no-speech` after silence, `aborted` on restart) and any other code emit nothing; `onend` restarts recognition
  - On `onend`: auto-restart via `recognition.start()` unless `stopSpeech()` was called or a fatal error stopped it (use a `stopping` guard flag); only restart if this instance is still the current one, and clear `emittedIndices` on each restart because a new session numbers results from 0 again
  - `stopSpeech()`: set `stopping = true`, call `recognition?.stop()`, null out the instance
  - No spell strings hard-coded; all spell data comes via `matchSpell` from `spellMatcher.ts`
  - Allowed imports: `spellMatcher.ts`, `src/input/events.ts` (`eventBus`, types), no Three.js, no game state, no `src/game/`, no `src/render/`
  - No automated test file required (owns a browser-only API; tested by manual browser smoke test)
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

  Completion check: `npm run typecheck` passes. `npm test` passes (no new test file; existing tests unaffected).

---

- [x] 4. Mic volume adapter
  - Create `src/input/voice/micAdapter.ts`
  - Exports: `startMic(): Promise<void>`, `stopMic(): void`, `getLatestRms(): number`, `getPeakRms(windowMs: number): number`
  - On start: call `navigator.mediaDevices.getUserMedia({ audio: true, video: false })`; on rejection emit `SENSOR_LOST { sensor: 'mic', reason: err.message }` and return
  - Create `AudioContext` and `AnalyserNode` with `fftSize = 2048`; connect stream source to analyser
  - Poll with `setInterval(..., 100)` (≤10 Hz): call `analyser.getFloatTimeDomainData(buffer)`, pass to `classifyVolume`, store result in `latestRms`, emit `VOLUME { rms, isShouting }`
  - `getLatestRms()`: returns the most recent normalised RMS value (initially `0`)
  - `getPeakRms(windowMs)`: highest rms in the last `windowMs` from a fixed-size ring buffer (`src/input/voice/rmsHistory.ts`, 32 samples ≈ 3.2 s, no allocation per sample; pushed every poll, cleared by `stopMic()`). Pure module, tested in `tests/rmsHistory.test.ts` with unit tests and a fast-check property (peak ≥ every sample still in the window, equals their max, and is in [0, 1])
  - `stopMic()`: clear the interval, disconnect analyser, close `AudioContext`, stop all stream tracks, reset `latestRms` to `0`; must release the microphone completely
  - Allowed imports: `volumeClassifier.ts`, `src/input/events.ts` (`eventBus`, types), no Three.js, no game state, no `src/game/`, no `src/render/`
  - No automated test file required (owns a browser-only API; tested by manual browser smoke test)
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

  Completion check: `npm run typecheck` passes. `npm test` passes (no new test file; existing tests unaffected).

---

- [x] 5. Voice controller + graceful degradation
  - Create `src/input/voice/voiceController.ts`
  - Exports: `startVoice(): Promise<void>` and `stopVoice(): void`
  - `startVoice()`: decide what to start with the pure `planVoiceStart(started, getMicState(), getSpeechState())` (`src/input/voice/voiceStartPlan.ts`, tested in `tests/voiceStartPlan.test.ts`). First call starts both; a later call restarts only an adapter a real failure stopped (speech after a fatal `onerror`, mic after a rejected `getUserMedia`), calls `resumeMic()` if the mic's `AudioContext` is suspended (emitting `SENSOR_LOST` with the state if it still isn't running), and is a no-op while everything is healthy; await `startMic()` first so the rms history is filling before speech fires, then call `startSpeech(() => getPeakRms(SPELL_VOLUME_WINDOW_MS))` with `SPELL_VOLUME_WINDOW_MS = 1500` — sequential startup, not parallel; always resolves, never rejects — both adapters handle their own errors by emitting `SENSOR_LOST`
  - `stopVoice()`: guard with `started` flag (call before `startVoice` is a no-op); call `stopSpeech()` then `stopMic()`; set `started = false`
  - Mic permission denied → `startMic()` emits `SENSOR_LOST` internally; `startVoice()` still resolves, keyboard fallback stays active
  - `SpeechRecognition` absent → `startSpeech()` emits `SENSOR_LOST` internally; `startVoice()` still resolves, keyboard fallback stays active
  - Does NOT call `initKeyboardFallback()` or touch it in any way
  - Does NOT import or modify `src/main.ts`, `src/game/`, `src/render/`, `src/audio/`, or `src/ui/`
  - No automated test file required; adapter interaction tested via manual browser smoke test
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_

  Completion check: `npm run typecheck` passes. `npm test` passes (no new test file; all 63+ existing tests still green).

---

## Notes

- Tasks 1 and 2 are fully hardware-independent and can be built and tested without a microphone
- Tasks 3, 4, and 5 own browser APIs; they are verified by TypeScript compilation and manual browser smoke tests, not automated unit tests
- No task modifies `src/main.ts`, `src/input/events.ts`, `src/config/spells.ts`, or `src/config/constants.ts`
- Wiring `startVoice()` into `src/main.ts` is a separate coordination step with Person B (World lane), outside the scope of this spec

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3"] },
    { "id": 2, "tasks": ["3", "4"] },
    { "id": 3, "tasks": ["5"] }
  ]
}
```