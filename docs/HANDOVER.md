# Handover

## Last updated
2026-12-02, Abdullah

## Current state
- World lane (Samia): free-roam graveyard with player movement, a hidden altar, the
  giant stalker boss, title/HUD/win-defeat screens, and the senses wired into
  `src/main.ts` with the real calibration screen. See her sections of `docs/PROGRESS.md`.
- Senses lane (Abdullah): vision and voice are built and live-tested on `sensors.html`
  with a real webcam and mic. Blink, double blink, long close, head yaw and spells
  ("begone", "ignite", "silence") all work; calibration adapts to the player.
  - Vision: face detection runs in a Web Worker (CPU delegate) with automatic
    fallback to the main thread; MediaPipe's WASM is bundled locally (no CDN).
  - Calibration: 3 s open-eyes phase, then 3 s of blinks; closures are detected
    relative to the player's own open baseline (2-peak minimum).
  - Voice: Web Speech with network-error retry, recovery via `startVoice()`, and
    `SPELL_SPOKEN.volume` = peak mic rms over the utterance.
- Branch `a/vision-input` is merged with `origin/main` as of 2026-12-02 (merge `6219a48`),
  no conflicts. 185 tests passing (both lanes), typecheck clean.

## Source of truth
- `complete_gameplay_loop_mechanics.md` and `actions_event_mappings.md` describe an older design (five wards, a 12 s staring contest, keyboard `HEAD_YAW`, ward sealing with REST). The game is now free-roam with an altar trap and a dawn-meter boss. When they disagree with the code, the code is the source of truth. `docs/PROGRESS.md` (Stage 3b) describes the current design.
## What works
- `npm run dev` (copies the MediaPipe WASM first), `npm run build`, `npm run typecheck`,
  `npm test` (185 passing).
- Keyboard fallback drives the game.
- `/sensors.html` (dev server only): Senses test page with Start, Calibrate, live blink
  score, calibration result, sensor status, last-heard transcript and an event log.
- Dev switches: `?visionWorker=0` forces main-thread detection; `?visionDelegate=GPU`
  runs the worker on the GPU delegate (slower on the integrated GPU).

## What's broken or risky
- Kiro credits were at the free 50; check before starting the next spec.
- Performance: measured ~11 FPS on the laptop's Intel GPU before fixes. The vision worker
  brought it to ~16 FPS, and Samia has since reduced shadow casters and point lights; the
  combined result hasn't been re-measured. Remaining World-lane items (instancing,
  texture compression) are in `docs/PERFORMANCE_AUDIT.md`.
- Blink detection with the worker samples ~8 times/s, so blinks shorter than ~120 ms can be
  missed (normal blinks are ~100–400 ms). Faster detection would need a lighter model or
  the GPU delegate on a machine with a discrete GPU.
- Web Speech (Chrome/Edge) sends audio to Google's servers; only vision and loudness run
  on-device. The README must say this before release.
- `sensors.html` is not part of the production build (dev only).
- The full game hasn't had a complete live playthrough with webcam and mic since the
  senses were wired into `main.ts`.

## Exact next task
Next features are specced and built in Kiro. Open Senses items for that: a full live
playthrough of the game with webcam and mic, the audio engine (waiting for Samia's
confirmation), and blink-recorder replay tests (low priority).

## How to run
```
npm install
npm run dev
```
Then open `/` for the game, or `/sensors.html` to test the camera and mic on their own.
