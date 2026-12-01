# Handover

## Last updated
2026-12-01, Abdullah

## Current state
- World lane: see Samia's sections of `docs/PROGRESS.md`.
- Senses lane: vision and voice are built and live-tested on `sensors.html` with a
  real webcam and mic. Blink, double blink, long close, head yaw and spells
  ("begone", "ignite") all work, and calibration adapts to the player (live run:
  blinkThreshold 0.249 from 45 open samples and 3 peaks; blinks fire reliably
  afterwards with no false triggers). 107 tests passing.

## What works
- `npm run dev`, `npm run typecheck`, `npm test` (107 passing)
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
- "silence" is never recognised live ("begone" and "ignite" are). Tune
  `KNOWN_VARIANTS` in `src/input/voice/spellMatcher.ts` from the Last heard line.
- `SHOUT_RMS_THRESHOLD` is still 0.6, but a loud live shout peaked at rms ~0.46, so
  shouting never registers. Needs changing to 0.3 (Samia, `src/config/constants.ts`).
- Audio engine: waiting for Samia's confirmation.

## Exact next task
Open the follow-up PR ("Senses lane: fixes from live testing", a/vision-input into
main), then tune "silence": run `sensors.html`, say "silence" several times, read
what Chrome actually hears on the Last heard line, and add those words to
`KNOWN_VARIANTS` with a unit test each.

## How to run
```
npm install
npm run dev
```
Then open `/` for the game, or `/sensors.html` to test the camera and mic on their own.
