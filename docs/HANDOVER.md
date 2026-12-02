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
  - Spell feedback (spec `.kiro/specs/spell-feedback/`): the HUD's "heard" line is now a
    lowercase whisper (`…be gone…`), newest result only, fading ~2 s after silence. A
    recognised spell tints the heard words in the spell's colour; `.hud-caption` still names
    the spell and shows fizzle reasons. Unmatched finals are dim and quick. A faint list of
    spell words (from `src/config/spells.ts`) sits bottom-right. A visually hidden
    `aria-live` region announces each final result once. `onSpeechHeard(listener)` in
    `voiceController.ts` replaces the dev-only `setTranscriptListener` (multiple listeners).
- Branch `a/vision-input` is up to date with `origin/main` as of 2026-12-02 (fast-forward to
  `0301d55`), no conflicts. 242 tests passing (both lanes), typecheck clean.

## Source of truth
- Samia rewrote the gameplay docs for the free-roam game on 2026-12-02 (`6e63d01`):
  `complete_gameplay_loop_mechanics.md`, `actions_event_mappings.md`, the README, PRD,
  brief and the horror-tone / performance steering are current again. Her Nov 28–30
  planning docs are marked historical. If a doc and the code still disagree, the code wins.

## What works
- `npm run dev` (copies the MediaPipe WASM first), `npm run build`, `npm run typecheck`,
  `npm test` (242 passing).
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
- **Live check of the spell captions needed on Samia's machine** (Abdullah's laptop can't
  run the game reliably right now). In the game: speak each spell and a nonsense phrase.
  Expected: the whisper line shows your words lowercase in `……`, tints them in the spell's
  colour with a glow, `.hud-caption` then names the spell (or a fizzle reason), the
  nonsense phrase is dim and gone within ~1 s, and the spell list shows bottom-right.
  Playwright checked the DOM with synthetic results. Incidentally, the Playwright browser's
  real mic did recognise room speech ("silence") through `onSpeechHeard`, in the game and
  on `sensors.html` ("balance silence" → silence), so the pipeline is wired end to end.
- **MediaPipe telemetry is still sent from the vision worker.** `@mediapipe/tasks-vision`
  1.2.3 always creates a usage logger that `fetch`es `https://odml.pa.googleapis.com/v1/log`
  (protobuf, Google API key, every 60 s; no option to turn it off; no video in it).
  - `index.html` and `sensors.html` now have a CSP `<meta>` (`connect-src 'self' blob: data:`).
    It blocks the logger **on the main-thread fallback** (`?visionWorker=0`: request refused,
    detections continue) and hardens the page. Verified in dev and in the production build:
    all 17 GLBs, styles, `?poster` Google Fonts and speech recognition still work, no CSP
    violations.
  - It does **not** reach the worker: a dedicated worker loaded from a URL takes its CSP from
    its own HTTP response headers, not the page's `<meta>`. The default worker path still
    POSTs (seen in dev and in `vite preview`).
  - Options to close it (not done, needs a decision): (1) in `visionWorker.ts`, wrap
    `self.fetch` before MediaPipe starts so cross-origin requests reject (Senses lane, works on
    any host; MediaPipe's logger stops after the first failure); (2) a CSP response header for
    the worker script (needs the hosting config, plus `'unsafe-eval'` or a rewrite of the
    `new Function` import hook in `visionWorker.ts`); (3) start the worker from a `blob:` URL
    so it inherits the page CSP (awkward with Vite's worker bundling).
  - The README's privacy section must mention this until it is fixed.
- The spell list colour (`rgba(150, 160, 170, 0.4)`) was checked on the bright fog at the
  gate; readable but faint. Tune on a real screen if needed (`.hud-spells` in `hud.css`).

## Exact next task
Ask Samia to review the flagged World-lane edits from spell-feedback (`src/ui/hud.ts`,
`src/ui/hud.css`, `src/main.ts`) and run the live caption check above. Then the open Senses
items: a full live playthrough with webcam and mic, the audio engine (waiting for Samia's
confirmation), blocking MediaPipe telemetry in the vision worker (options above), and
blink-recorder replay tests (low priority). Next features are specced and built in Kiro.

## How to run
```
npm install
npm run dev
```
Then open `/` for the game, or `/sensors.html` to test the camera and mic on their own.
