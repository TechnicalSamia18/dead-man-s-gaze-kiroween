# Handover

## Last updated
2026-12-01, Abdullah

## Current state
- World lane: see Samia's sections of `docs/PROGRESS.md`.
- Senses lane: vision and voice are built and live-tested on `sensors.html` with a
  real webcam and mic. Blink, double blink, long close, head yaw and spells
  ("begone", "ignite", "silence") all work, and calibration adapts to the player
  (live run: blinkThreshold 0.249 from 45 open samples and 3 peaks; blinks fire
  reliably afterwards with no false triggers). SPELL_SPOKEN.volume is now the peak
  mic rms over the utterance. 126 tests passing.

## What works
- `npm run dev`, `npm run typecheck`, `npm test` (126 passing)
- Keyboard fallback drives the game.
- `sensors.html`: standalone Senses test page (Start, Calibrate, live blink score,
  calibration result, sensor status, last-heard transcript, event log).

## What's broken or risky
- Kiro credits are still at the free 50.
- The repo is heavy: the `stuff/` folder is ~600 MB, and the models in
  `public/assets` are 47-50 MB.
- `public/assets/CREDITS.md` is empty and asset licences are unverified.
- `src/main.ts` still fakes `CALIBRATION_DONE` (line 60); the calibration screen needs
  to call `startCalibration()` and show prompts from `getCalibrationPhase()`.
- `SHOUT_RMS_THRESHOLD` is still 0.6, but a loud live shout peaked at rms ~0.46, so
  shouting never registers. Needs changing to 0.3 (Samia, `src/config/constants.ts`).
- Audio engine: waiting for Samia's confirmation.
- Performance: ~11 FPS on the laptop's Intel GPU, CPU-bound. See `docs/PERFORMANCE_AUDIT.md`:
  vision detection is the biggest cost (Web Worker next, Senses lane); shadows, instancing,
  lights and textures are World-lane items for Samia.

## Exact next task
Get the follow-up PR ("Senses lane: fixes from live testing", a/vision-input into
main) merged, then live-check SPELL_SPOKEN.volume on `sensors.html` (a spoken spell
should report roughly the rms you see in VOLUME while speaking, not ~0). Then the
audio engine. Replay tests from the blink recorder are low priority.

## How to run
```
npm install
npm run dev
```
Then open `/` for the game, or `/sensors.html` to test the camera and mic on their own.
