# Handover

## Last updated
2026-11-30, Abdullah

## Current state
- World lane: Stages 0-1 done, Stage 2 in progress (Samia).
- Senses lane: vision Tasks 1-5 done (blink reducer, head yaw, MediaPipe adapter,
  calibration, recorder), 35 tests passing.

## What works
- `npm run dev`
- `npm run typecheck`
- Keyboard fallback drives the game.

## What's broken or risky
- Kiro credits are still at the free 50.
- The repo is heavy: the `stuff/` folder is ~600 MB, and the models in
  `public/assets` are 47-50 MB.
- `public/assets/CREDITS.md` is empty and asset licences are unverified.
- `src/main.ts` still fakes `CALIBRATION_DONE` (line 60); the calibration screen needs
  to call `startCalibration()` and show prompts from `getCalibrationPhase()`.

## Exact next task
Task 6: wire `startVision()` into `src/main.ts` once Samia agrees (shared file).
Meanwhile: generate the voice-input spec in Kiro from `docs/spec-briefs/voice-input.md`.

## How to run
```
npm install
npm run dev
```
