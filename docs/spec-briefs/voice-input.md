# Brief: voice-input (Senses lane)

## Goal
Recognise spoken spells and microphone loudness and emit events on the existing
`eventBus` (src/input/events.ts). Code lives in `src/input/voice/`.

## Must do
- Use the Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`),
  continuous mode with interim results, `lang = 'en-US'`.
- Restart recognition automatically when it ends.
- Chrome/Edge only. If unsupported, emit `SENSOR_LOST { sensor: 'mic', reason }`
  and keep the keyboard fallback working.
- Match heard words against the spell labels in `src/config/spells.ts` using
  fuzzy matching (edit distance, plus a simple phonetic check). Below a
  confidence threshold, emit nothing.
- Volume: `getUserMedia` + Web Audio `AnalyserNode`, normalised RMS 0..1;
  `isShouting` when `rms >= SHOUT_RMS_THRESHOLD` from `src/config/constants.ts`.
  Never hard-code the threshold.
- Emit exactly the payloads defined in `src/input/events.ts`:
  - `SPELL_SPOKEN { spell, confidence, volume }` when a spell is recognised.
  - `VOLUME { rms, isShouting }` at most ~10 times per second.
  - `SENSOR_LOST { sensor: 'mic', reason }` if speech recognition is
    unsupported or the microphone fails.
- Expose `startVoice()` and `stopVoice()`; keyboard fallback must keep working
  when voice is off or lost.

## Design constraints
- The spell matcher and the volume classifier are pure functions with no
  browser APIs (no `SpeechRecognition`, Web Audio or DOM), so they can be
  tested without a microphone.

## Correctness properties (property-based tests with fast-check)
- Every spell label matches its own SpellId.
- Strings far from every label never match.
- Matching is case-insensitive and ignores surrounding filler words.
- `isShouting` is true if and only if `rms >= SHOUT_RMS_THRESHOLD`.
- `rms` always stays within [0, 1].

## Privacy note
In Chrome, Web Speech sends audio to Google's servers; only vision runs fully
on-device. Say this honestly in the README later.

## Out of scope
Urdu mode, Vosk, wake words.
