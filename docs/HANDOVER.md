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
  - Head yaw: positive `HEAD_YAW` = head turned to the player's right (fixed Dec 2, confirmed live).
- How-to-play guide (spec `.kiro/specs/how-to-play/`): opens from the title with H or the
  hint button, closes with Esc or H, never starts the game, camera or mic. Seven sections
  built from the code (`src/ui/howToPlayContent.ts`); keys checked against the real key
  listeners; privacy lines kept identical to the README by a test.
- Branch `a/vision-input` is up to date with `origin/main` as of 2026-12-02 (fast-forward to
  `0301d55`), no conflicts. 347 tests passing (both lanes), typecheck clean. Merged Samia's gems/guardians update (`f13297c`, fast-forward).

## Source of truth
- Samia rewrote the gameplay docs for the free-roam game on 2026-12-02 (`6e63d01`):
  `complete_gameplay_loop_mechanics.md`, `actions_event_mappings.md`, the README, PRD,
  brief and the horror-tone / performance steering are current again. Her Nov 28–30
  planning docs are marked historical. If a doc and the code still disagree, the code wins.

## What works
- `npm run dev` (copies the MediaPipe WASM first), `npm run build`, `npm run typecheck`,
  `npm test` (347 passing).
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
- Web Speech (Chrome/Edge) sends audio to the browser vendor's servers; only vision and
  loudness run on-device. The README's Privacy section says so.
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
- **MediaPipe telemetry is blocked** (Dec 2). `@mediapipe/tasks-vision` 1.2.3 always creates
  a usage logger that `fetch`es `https://odml.pa.googleapis.com/v1/log` every 60 s, with no
  option to turn it off.
  - Main thread: the CSP `<meta>` in `index.html` and `sensors.html`
    (`connect-src 'self' blob: data:`) refuses it on the `?visionWorker=0` fallback
    (re-verified Dec 2: request refused, 84 HEAD_YAW events in 10 s). A page-wide `fetch`
    wrapper was considered and rejected: it would sit in front of the three.js loaders and
    Vite's requests for no extra protection. **Keep the CSP meta**; it is the only guard on
    this path.
  - Vision worker (default path): the CSP `<meta>` doesn't reach a dedicated worker, so
    `src/input/vision/fetchGuard.ts` wraps the worker's `fetch`. It allows only same-origin,
    `blob:` and `data:` URLs, rejects everything else, and warns once per host.
    `installFetchGuard.ts` must stay the **first import** in `visionWorker.ts`.
  - Verified with Playwright in dev and `vite preview`: no request to `odml.pa.googleapis.com`
    in the network log, one "blocked" warning, detections keep arriving (55 results in 10 s
    inside the production worker), self-hosted WASM and model still load.
  - If MediaPipe is upgraded, re-check the network log: a new version could use
    `XMLHttpRequest` or `sendBeacon` instead of `fetch`, which the guard doesn't cover.
  - The README now has a Privacy section. It says Web Speech in Chrome/Edge sends speech audio
    to the browser vendor.
- The spell list colour (`rgba(150, 160, 170, 0.4)`) was checked on the bright fog at the
  gate; readable but faint. Tune on a real screen if needed (`.hud-spells` in `hud.css`).

- **Stale spell effect text (for both teammates):** `src/config/spells.ts` `effect` strings
  predate free roam: REST "Seals an active cursed ward…", IGNITE "Flares the lantern for 4s"
  (the code stuns for 3 s), BEGONE "Banishes the nearest ghoul" (the code pushes it 8 m and
  dazes it). The guide writes these three from the code instead. If the strings are updated,
  `SPELL_GUIDE_TEXT` in `howToPlayContent.ts` can go. Also open with Samia: the README says a
  shout makes a spell stronger, but the code only adds fear and draws hounds (the guide follows
  the code).
- The zone name shows top-left on the title screen (the `zone-arrive` animation seems to
  override `#hud.hud-hidden`). Samia's HUD; not changed.

- **How-to-play guide matches the game after Samia's Dec 2 update.** Gems and the sealed altar,
  the guardians, wanderers that appear as you walk, running, the no-blink boss with the REST
  finish, SILENCE (hounds + Mourner), BEGONE vs the Pocong, REVEAL vs the Shade. Tests tie it to
  the code (constants, `GEM_BEARERS`, `WANDERERS`, and SILENCE/BEGONE cast through the real
  state machine). The Brute's spawn (8, −186) lies outside every zone, so the guide says
  "On the way" for it.
- **Samia's design docs are behind her code** (last updated in `6e63d01`, before the gems).
  None of README, `complete_gameplay_loop_mechanics.md`, `actions_event_mappings.md`,
  `features_specification.md` or the PRD mention gems, guardians or the sealed altar. They also
  still say: any key begins at the title (now Enter or click); the boss lunges on every blink
  and a full meter wins (now: no blinking, then REST within 7 s); running is "planned" (built);
  the README's "shout a spell (stronger…)" (a shout only adds fear and draws hounds). Also in
  code: `monologue.ts` says "Five." literally while the count is `GEMS_TO_OPEN_ALTAR`.

## Exact next task
Ask Samia to review the flagged World-lane edits from spell-feedback (`src/ui/hud.ts`,
`src/ui/hud.css`, `src/main.ts`) and how-to-play (`src/ui/titleScreen.ts`), run the live
caption check above, and decide the spell-effect text and the shouting claim. Open the PR
from `a/vision-input` (gh here is signed in as `mabdullah-nex`, so it was not created). Then the open Senses
items: a full live playthrough with webcam and mic, the audio engine (waiting for Samia's
confirmation), and blink-recorder replay tests (low priority). Next features are specced and built in Kiro.

## Live site
- <https://dead-mans-gaze.vercel.app/> (Vercel, set up by Abdullah). Checked with Playwright on 3 Dec: page and assets load from the site's own origin only, the CSP is in place, the vision worker starts and detects a face, the fetch guard blocks the MediaPipe telemetry, the how-to-play guide opens on H with 8 sections, no CSP violations. Only error: a missing `favicon.ico` (404).
- The live build already has the guide's "The guardians" section, which is only on `a/vision-input` (PR #5, not merged). Check which branch Vercel deploys from; production should follow `main`.

## How to run
```
npm install
npm run dev
```
Then open `/` for the game, or `/sensors.html` to test the camera and mic on their own.
