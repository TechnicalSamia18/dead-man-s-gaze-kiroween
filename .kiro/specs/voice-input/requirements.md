# Requirements Document

## Introduction

The voice-input feature adds real-time spell recognition and microphone loudness tracking to *Dead Man's Gaze*. It lives entirely in the Senses lane (`src/input/voice/`, `tests/`) and communicates with the World lane exclusively through the shared event bus defined in `src/input/events.ts`.

Players speak one of five incantations (`begone`, `ignite`, `silence`, `reveal`, `rest`) to trigger in-game spell effects. The microphone loudness (RMS) distinguishes a calm whisper from a panicked shout — shouting raises the Fear Meter. Speech recognition uses the browser-native Web Speech API (Chrome/Edge only); audio amplitude is measured with the Web Audio `AnalyserNode`. Mic loudness (RMS) is computed entirely in the browser; no audio samples are uploaded for volume measurement. The Web Speech API (Chrome/Edge), however, sends audio to the browser vendor's speech recognition servers — it does NOT run on-device. The README must be updated to disclose this honestly before release.

The spell matcher and volume classifier are pure functions with no browser-API dependencies, making them fully testable without hardware. A thin adapter layer handles the browser APIs and emits typed `GameEvent` payloads on `eventBus`. Every action has a keyboard fallback through `initKeyboardFallback()`, which this feature must never disrupt.

**Lane:** Senses (`src/input/voice/`, `tests/`)
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`

---

## Glossary

| Term | Meaning |
|---|---|
| **SpellId** | One of the five spell identifiers defined in `src/input/events.ts`: `begone`, `ignite`, `silence`, `reveal`, `rest` |
| **spell label** | The human-readable `label` string for a spell as defined in `src/config/spells.ts` (e.g. `'BEGONE'`) |
| **edit distance** | Levenshtein distance between two strings, used to quantify how similar a heard word is to a spell label |
| **known variant** | A commonly mis-heard token that is substituted for its canonical spell label before scoring (e.g. `'begun'` → `'begone'`). Defined in `KNOWN_VARIANTS`, exported from `spellMatcher.ts` |
| **adjacent-pair** | Two neighbouring tokens in the filtered transcript concatenated without a space (e.g. `'be'` + `'gone'` → `'begone'`), scored as an additional candidate alongside individual tokens |
| **confidence** | A number in `(MATCH_THRESHOLD, 1]` reflecting how closely a recognised utterance matches a spell label; at or below the threshold, no event is emitted |
| **match threshold** | `MATCH_THRESHOLD = 0.75`. The comparison is strict (`>`): a score of exactly 0.75 does NOT match. This blocks single-edit mishearings of 4-letter words (e.g. `'rust'` vs `'rest'`: score = 1−1/4 = 0.75) |
| **RMS** | Root Mean Square amplitude of a short audio buffer, normalised to `[0, 1]`; used to measure vocal loudness |
| **isShouting** | Boolean; true when `rms >= SHOUT_RMS_THRESHOLD` (from `src/config/constants.ts`) |
| **SpeechRecognition** | The `SpeechRecognition` / `webkitSpeechRecognition` browser API in continuous mode |
| **AnalyserNode** | Web Audio API node that provides time-domain audio data for RMS computation |
| **SENSOR_LOST** | `SensorLostEvent` with `sensor: 'mic'` as defined in `src/input/events.ts` |
| **Spell_Matcher** | The pure function module `src/input/voice/spellMatcher.ts` |
| **Volume_Classifier** | The pure function module `src/input/voice/volumeClassifier.ts` |
| **Speech_Adapter** | The thin browser adapter `src/input/voice/speechAdapter.ts` that owns `SpeechRecognition` |
| **Mic_Adapter** | The thin browser adapter `src/input/voice/micAdapter.ts` that owns the `AnalyserNode` |
| **Voice_Controller** | The entry-point module `src/input/voice/voiceController.ts` exposing `startVoice()` and `stopVoice()` |

---

## Requirements

### Requirement 1: Spell Matching

**User Story:** As a player, I want my spoken spell words to be recognised even when mispronounced or surrounded by filler, so that I can cast spells reliably under pressure without exact pronunciation.

#### Acceptance Criteria

1. THE Spell_Matcher SHALL accept a transcript string and return a `{ spellId: SpellId; confidence: number } | null` result, where `null` indicates no spell was matched above the match threshold.
2. WHEN the transcript contains a word whose edit distance from a spell label is zero (exact match, case-insensitive), THE Spell_Matcher SHALL return that spell's id with `confidence === 1.0`.
3. THE Spell_Matcher SHALL apply a `KNOWN_VARIANTS` substitution table (exported as a named constant) before scoring. When a normalised token matches a key in `KNOWN_VARIANTS`, it SHALL be replaced with the corresponding canonical label before the edit-distance step. This handles common speech-recognition mishearings (e.g. `'begun'` → `'begone'`, `'ignight'` → `'ignite'`, `'silent'` → `'silence'`, `'reveil'` → `'reveal'`, `'wrest'` → `'rest'`). Words with no entry in `KNOWN_VARIANTS` and an edit-distance score at or below `MATCH_THRESHOLD` (such as `'rust'`, `'roost'`, `'raised'`, `'rival'`, `'best'`) SHALL return `null`.
4. WHEN the transcript contains two adjacent tokens that, when concatenated without a space, form or closely match a spell label (e.g. `'be gone'` → `'begone'`), THE Spell_Matcher SHALL score that concatenated form against each spell label in addition to scoring individual tokens.
5. WHEN the transcript contains surrounding filler words (such as `'um'`, `'please'`, `'cast'`) alongside a spell word, THE Spell_Matcher SHALL match the spell and ignore the filler.
6. WHEN the transcript contains no word within the match threshold of any spell label, THE Spell_Matcher SHALL return `null`.
7. WHEN the transcript is an empty string, THE Spell_Matcher SHALL return `null`.
8. THE Spell_Matcher SHALL import spell labels exclusively from `src/config/spells.ts` and spell id types from `src/input/events.ts`; no spell strings shall be hard-coded inside the module.
9. THE Spell_Matcher SHALL contain no browser APIs, DOM globals, `SpeechRecognition`, Web Audio, or `eventBus` imports; it SHALL be a pure function of its string input.
10. THE Spell_Matcher SHALL export `MATCH_THRESHOLD` and `KNOWN_VARIANTS` as named constants so callers can inspect the matching parameters without hard-coding them.

---

### Requirement 2: Volume Classification

**User Story:** As a player, I want the game to distinguish between my whisper and my shout so that calm casting is rewarded and panicked shouting triggers in-game consequences.

#### Acceptance Criteria

1. THE Volume_Classifier SHALL accept a `Float32Array` of time-domain audio samples and return `{ rms: number; isShouting: boolean }`.
2. THE Volume_Classifier SHALL compute `rms` as the square root of the arithmetic mean of the squares of all sample values in the input array.
3. WHILE the computed `rms` value is less than `SHOUT_RMS_THRESHOLD` (from `src/config/constants.ts`), THE Volume_Classifier SHALL set `isShouting` to `false`.
4. WHEN the computed `rms` value is greater than or equal to `SHOUT_RMS_THRESHOLD` (from `src/config/constants.ts`), THE Volume_Classifier SHALL set `isShouting` to `true`.
5. THE Volume_Classifier SHALL clamp the returned `rms` value to the range `[0, 1]`; values outside this range produced by abnormal input SHALL be clamped, never returned raw. Any sample value that is `NaN` or non-finite (`Infinity`, `-Infinity`) SHALL be treated as `0` before the RMS computation, so that the returned `rms` is always a finite number in `[0, 1]`.
6. WHEN the input array is empty, THE Volume_Classifier SHALL return `{ rms: 0, isShouting: false }`.
7. THE Volume_Classifier SHALL contain no browser APIs, DOM globals, Web Audio nodes, or `eventBus` imports; it SHALL be a pure function of its `Float32Array` input.
8. THE Volume_Classifier SHALL treat any sample value that is `NaN` or non-finite (`Infinity`, `-Infinity`) as `0` before computing RMS, so that the returned `rms` is always a finite number in `[0, 1]`.
9. THE Volume_Classifier SHALL import `SHOUT_RMS_THRESHOLD` exclusively from `src/config/constants.ts`; the value SHALL NOT be hard-coded inside the module.

---

### Requirement 3: Speech Recognition Adapter

**User Story:** As a player, I want my spoken words to be continuously captured and fed to spell matching so that I can cast at any moment during gameplay.

#### Acceptance Criteria

1. THE Speech_Adapter SHALL use `SpeechRecognition` (or `webkitSpeechRecognition`) in continuous mode with `interimResults: true` and `lang: 'en-US'`.
2. WHEN a recognition result is received, THE Speech_Adapter SHALL process only the result at `event.resultIndex` (the newest result). THE Speech_Adapter SHALL track which result indices have already produced a `SPELL_SPOKEN` emission; once a confident match is emitted for a given result index (interim or final), all subsequent updates to that same result index SHALL be ignored. This prevents the same utterance from firing multiple `SPELL_SPOKEN` events as interim results update.
3. WHEN the `SpeechRecognition` instance ends unexpectedly (the `onend` event fires without an error, or after a routine error such as `no-speech` or `aborted`), THE Speech_Adapter SHALL restart recognition automatically, unless a real failure (criterion 5) has stopped it.
4. IF `SpeechRecognition` and `webkitSpeechRecognition` are both absent from the global scope, THEN THE Speech_Adapter SHALL emit `SENSOR_LOST { sensor: 'mic', reason: 'SpeechRecognition not supported' }` and SHALL NOT attempt to start recognition.
5. IF the `SpeechRecognition` `onerror` event fires with a real failure code (`not-allowed`, `service-not-allowed`, `audio-capture`, `language-not-supported`), THEN THE Speech_Adapter SHALL emit `SENSOR_LOST { sensor: 'mic', reason: <error code> }` on `eventBus` and SHALL NOT auto-restart; recognition stays stopped until `startVoice()` is called again (criterion 5.8). Routine codes that Chrome reports during normal use (`no-speech` after silence, `aborted` when recognition restarts) and any other code SHALL NOT emit `SENSOR_LOST`; recognition simply restarts via `onend` (criterion 3). The classification SHALL be a pure function (`classifySpeechError` in `src/input/voice/speechErrors.ts`, returning `routine`, `transient` or `fatal`) so it can be unit-tested without a browser.
8. IF the `onerror` code is `network` (transient: Web Speech runs on the vendor's servers, so brief network blips are common), THEN THE Speech_Adapter SHALL retry recognition with exponential backoff (1 s after the first consecutive failure, 2 s after the second) and SHALL emit `SENSOR_LOST { sensor: 'mic', reason: 'network' }` and stop (as for a real failure, criterion 5) only on the 3rd consecutive network failure. Any recognition result, and a `no-speech` error (which proves the service was reachable), SHALL reset the consecutive-failure count. The retry decision SHALL be a pure, unit-tested function (`updateTransientFailures` and `decideTransientRetry` in `src/input/voice/speechErrors.ts`; `MAX_TRANSIENT_FAILURES = 3`, `TRANSIENT_RETRY_BASE_MS = 1000`).
6. THE Speech_Adapter SHALL emit at most one `SPELL_SPOKEN` event per result index; deduplication is enforced per-result-index so that interim result updates to an already-emitted index are suppressed.
7. THE Speech_Adapter SHALL NOT hard-code any spell strings; all spell data SHALL come from `src/config/spells.ts`.

---

### Requirement 4: Microphone Volume Adapter

**User Story:** As a player, I want my vocal loudness tracked continuously so that whispering casts cleanly and shouting produces in-game fear consequences in real time.

#### Acceptance Criteria

1. THE Mic_Adapter SHALL request a microphone stream via `getUserMedia({ audio: true, video: false })` and pipe it through a Web Audio `AnalyserNode` with an FFT size of 2048.
2. WHILE the microphone stream is active, THE Mic_Adapter SHALL sample the `AnalyserNode` time-domain data at most 10 times per second and pass each buffer to the Volume_Classifier.
3. WHILE the microphone stream is active, THE Mic_Adapter SHALL emit `VOLUME { rms, isShouting }` on `eventBus` for every sample, at most 10 times per second.
4. THE Mic_Adapter SHALL expose `getLatestRms(): number` (the most recent normalised RMS) and `getPeakRms(windowMs): number` (the highest normalised RMS in `[0, 1]` over the last `windowMs`, or 0 if none). It SHALL keep recent RMS samples in a fixed-size ring buffer with no allocation per sample; the buffer and peak query SHALL be a pure, unit-tested module (`src/input/voice/rmsHistory.ts`).
4a. THE `volume` of every `SPELL_SPOKEN` event SHALL be the peak RMS over the utterance, `getPeakRms(~1500 ms)`, not the latest RMS: Chrome finalises a speech result after the speaker has stopped, so the latest rms at that moment is silence (~0).
5. IF `getUserMedia` rejects (permission denied or hardware error), THEN THE Mic_Adapter SHALL emit `SENSOR_LOST { sensor: 'mic', reason: <error message> }` on `eventBus`.
6. WHEN `stopVoice()` is called, THE Mic_Adapter SHALL stop all audio tracks and disconnect the `AnalyserNode` to release the microphone.

---

### Requirement 5: Voice Controller Lifecycle

**User Story:** As a developer integrating the Senses lane, I want a single `startVoice()` / `stopVoice()` entry point so that voice input starts up and tears down cleanly without leaving dangling streams.

#### Acceptance Criteria

1. THE Voice_Controller SHALL export `startVoice(): Promise<void>` that first awaits `startMic()` so that the RMS history is filling, then calls `startSpeech(spellVolume)`, where `spellVolume` returns `getPeakRms(SPELL_VOLUME_WINDOW_MS)` (1500 ms). Both adapters handle their own errors by emitting `SENSOR_LOST` and returning without throwing; `startVoice()` always resolves.
2. THE Voice_Controller SHALL export `stopVoice(): void` that stops both the Speech_Adapter and the Mic_Adapter, releasing all browser resources (microphone stream, recognition instance).
3. WHEN `startVoice()` is called and the microphone permission is denied, THE Voice_Controller SHALL emit `SENSOR_LOST { sensor: 'mic', reason: <error message> }` and resolve (not reject) the promise, leaving the keyboard fallback active.
4. WHEN `startVoice()` is called and `SpeechRecognition` is unsupported, THE Voice_Controller SHALL emit `SENSOR_LOST { sensor: 'mic', reason: 'SpeechRecognition not supported' }` and resolve, leaving the keyboard fallback active.
5. WHEN `stopVoice()` is called before `startVoice()` has been called, THE Voice_Controller SHALL return without error.
6. THE Voice_Controller SHALL NOT import or modify `src/main.ts`, `src/game/`, `src/render/`, `src/audio/`, or `src/ui/`.
7. THE Voice_Controller SHALL NOT start the keyboard fallback or interfere with `initKeyboardFallback()`; the keyboard fallback remains independently active.
8. WHEN `startVoice()` is called while voice is already started, THE Voice_Controller SHALL restart only the adapters that a real failure stopped: the Speech_Adapter if a fatal `onerror` code stopped recognition, and the Mic_Adapter if `getUserMedia` was rejected. IF the Mic_Adapter's `AudioContext` exists but is suspended, THE Voice_Controller SHALL call `resume()` on it (from the caller's user gesture, before any `await`) and, IF it is still not running afterwards, emit `SENSOR_LOST { sensor: 'mic', reason: 'AudioContext <state>' }`. Adapters that are running, still starting, or unsupported (no `SpeechRecognition` in the browser) SHALL NOT be restarted, so a second call while everything is healthy is a no-op. The decision SHALL be a pure function (`planVoiceStart` in `src/input/voice/voiceStartPlan.ts`) so it can be unit-tested without a browser.

---

### Requirement 6: Correctness Properties (Property-Based Tests)

**User Story:** As a developer, I want property-based tests to verify the spell matcher and volume classifier against their mathematical invariants so that edge cases discovered during play are caught automatically.

#### Acceptance Criteria

1. FOR ALL spell ids in `SpellId`, the Spell_Matcher SHALL match the corresponding `SPELLS[id].label` string to that exact spell id with `confidence === 1.0` (every label matches itself).
2. FOR ALL random lowercase strings of length >= 12, THE Spell_Matcher SHALL return `null`. A random lowercase string of 12+ characters has no entry in `KNOWN_VARIANTS`, cannot be formed by adjacent-pair concatenation of two filler words, and its normalised edit-distance score against every 4–7 character spell label falls at or below `MATCH_THRESHOLD` (the strict `>` comparison ensures the boundary value 0.75 is excluded).
3. FOR ALL spell labels, THE Spell_Matcher SHALL return the same match when the label is prefixed or suffixed with arbitrary whitespace or common filler words (case-insensitive matching ignores surrounding noise).
4. FOR ALL `rms` inputs in `[0, 1]`, `isShouting` SHALL be `true` if and only if `rms >= SHOUT_RMS_THRESHOLD`.
5. FOR ALL `Float32Array` inputs, the returned `rms` SHALL satisfy `0 <= rms <= 1`.