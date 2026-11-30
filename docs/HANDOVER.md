# Handover

## Last updated
2026-11-30, Abdullah

## Current state
- World lane: Stages 0-1 done, Stage 2 in progress (Samia).
- Senses lane: setup done; nothing in `src/input/vision/` or `src/input/voice/` yet.

## What works
- `npm run dev`
- `npm run typecheck`
- Keyboard fallback drives the game.

## What's broken or risky
- Kiro credits are still at the free 50.
- The repo is heavy: the `stuff/` folder is ~600 MB, and the models in
  `public/assets` are 47-50 MB.
- `public/assets/CREDITS.md` is empty and asset licences are unverified.

## Exact next task
Generate the vision-input spec in Kiro from `docs/spec-briefs/vision-input.md`.

## How to run
```
npm install
npm run dev
```
