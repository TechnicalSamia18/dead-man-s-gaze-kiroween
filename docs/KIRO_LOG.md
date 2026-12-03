# Kiro log

Evidence for the write-up. Add an entry every session. Save screenshots in docs/screenshots/.

Write-up sections to cover: surfaces (IDE/CLI/Web/Crew), custom agents, hooks, specs vs vibe coding,
steering, MCP, property-based testing, powers.

## 2026-11-27
- Surface: Kiro IDE
- Feature used: steering (product, tech, structure, event-contract, horror-tone, performance)
- What happened: added six workspace steering files. Four load always; horror-tone and
  performance load only for matching files (fileMatch) to save context. event-contract.md pulls
  in src/input/events.ts and src/config/spells.ts via `#[[file:]]`. Kiro only detected the
  steering files and MCP servers after a window reload.
- Screenshot: ![Steering files and MCP servers in Kiro](screenshots/2026-11-27-steering-mcp.png)
- What it changed / lesson: referencing the contract files from steering should stop Kiro
  inventing event types; verify in Phase 1.

## 2026-11-30
- Surface: Kiro IDE
- Feature used: steering
- What happened: Moved to the team repo. Two steering files (horror-tone,
  performance) showed "1 problem" in the Kiro panel because fileMatchPattern
  was a comma-separated string, so Kiro wasn't loading them. Switched to list
  syntax. Rewrote boundaries.md for two lanes, since the original told Kiro
  the vision and voice folders were off-limits.
- Lesson: check the steering panel for warnings; a broken steering file fails
  silently and Kiro just works without that guidance.

## 2026-11-30 (spec)
- Feature used: spec-driven development
- What happened: Generated the vision-input spec from docs/spec-briefs/vision-input.md.
  Before approving, asked Kiro for three changes: move the HEAD_YAW test to the task
  that implements it, add default thresholds for before calibration, and require two
  BLINKs before a DOUBLE_BLINK. Also asked Kiro to reformat tasks.md into checkbox
  tasks so Start task buttons appear, to reorder head yaw before the adapter, and to
  raise the no-face SENSOR_LOST timeout from 1 s to 3 s.
- Screenshots: screenshots/2026-11-30-vision-requirements.png, -design.png, -tasks.png
- Lesson: reviewing the spec caught gaps that would have become bugs later.

## 2026-11-30 (Task 1)
- Feature used: spec tasks + property-based testing
- What happened: Kiro implemented the pure blink reducer from Task 1. 14 tests pass:
  7 unit tests on threshold boundaries and 5 fast-check properties (no BLINK without a
  close, no events for sub-60 ms closures, BLINK and LONG_CLOSE mutually exclusive,
  LONG_CLOSE true/false always paired, DOUBLE_BLINK always after two BLINKs in window).
  Kiro also fixed tsconfig rootDir so tests/ type-checks.
- Lesson: properties cover random blink sequences that hand-written tests wouldn't.

## 2026-11-30 (Task 2)
- Head yaw module: extractYaw, clamp, smoothYaw. 8 tests including a fast-check
  property that clamp stays in range for every finite number. 22 tests total.

## 2026-11-30 (Task 4 + PBT finding)
- Calibration: computeThresholds extracted as a pure function, 11 tests (3 fast-check
  properties). Fixed Phase 2 to ask for 3 slow blinks over 3 s (was 5 in 2 s,
  which almost always fell back to defaults).
- PBT finding: the property "openThreshold < blinkThreshold" failed when open and
  closed means were nearly equal; the thresholds collapsed and hysteresis vanished.
  This happens in real use (glasses glare, dim light). Added a minimum-separation
  fallback so the property now holds for all inputs. No unit test would have found it.
- The fallback uses MIN_CALIBRATION_SEPARATION = 0.15; the property now holds for every
  input in [0, 1].

## 2026-11-30 (hook + Task 3)
- Agent hook "Run tests on Senses changes": on save of src/input/** or tests/**, runs
  npm test as a shell command, so no credits are spent per run. Verified it fired on
  save (run at 18:37:41).
- Task 3: MediaPipe adapter (visionAdapter.ts). Reads blendshapes by name, throttles
  detection to 30/s inside requestAnimationFrame. After review, asked Kiro to add an
  explicit GPU-to-CPU fallback.

## 2026-11-30 (Task 5)
- Dev recorder behind VITE_RECORD_SESSION=1; npm run build confirmed it's excluded from
  the production bundle. 35 tests passing in total.

## 2026-11-30 (voice spec)
- Generated the voice-input spec from docs/spec-briefs/voice-input.md. Reviewed before
  running any task and asked Kiro for seven changes, including:
  - all tests were marked optional; made them required
  - corrected a false claim that no audio is uploaded (Web Speech sends audio to the
    browser vendor; only loudness is computed locally)
  - interim speech results would have cast one spoken spell two or three times;
    added once-per-result deduplication
  - Soundex alone matched ordinary words ("rust" -> rest, "rival" -> reveal); now
    also requires a Levenshtein score >= 0.5, with tests for those words
  - NaN/Infinity audio samples sanitised so RMS always stays in [0, 1]
- Lesson: reviewing the spec found bugs that tests alone wouldn't have, because
  they were in the requirements themselves.

## 2026-11-30 (voice tasks 2-5)
- Kiro credits ran out after voice Task 1. Tasks 2-5 (volume classifier, speech adapter,
  mic adapter, voice controller) were implemented with Claude Code, following Kiro's
  tasks.md, requirements.md and design.md unchanged. The Kiro hook and the property
  tests from the spec still guarded the work.
- Claude Code found that Kiro's spec named a non-existent Web Audio method
  (getTimeDomainData); corrected to getFloatTimeDomainData in code and spec.
- PBT lesson: Property 5 as specified rarely generated NaN, so it passed 100 runs even
  against code without NaN handling (it only failed at 10,000 runs, smallest case [NaN]).
  Fixed by biasing the generator toward NaN/Infinity; the property now catches the bug
  within 100 runs.

## 2026-11-30 (sensors test page)
- Built sensors.html, a standalone test page for the Senses lane. While building
  it, found that onCalibrationSample() was never called, so calibration always
  fell back to default thresholds. Unit and property tests didn't catch it because
  the wiring between modules wasn't tested. Fixed in visionAdapter.ts.

## 2026-11-30 (first live sensor test)
- First real test on sensors.html with webcam and mic: BLINK, DOUBLE_BLINK,
  LONG_CLOSE pairs, HEAD_YAW and SPELL_SPOKEN all worked.
- Found in live testing (not catchable by unit tests): Chrome's 'no-speech'
  error after silence was treated as a lost mic; a loud shout peaked at
  rms ~0.46, below the 0.6 shout threshold, so shouting never registered
  (asked Samia to lower it to 0.3); the calibration phase read DONE before
  calibration ran; the browser had picked a phone camera over the laptop
  webcam.
- Found by review, not tests: after Chrome restarts recognition, result
  numbering starts at 0 again, so the per-result dedupe set silently dropped every
  spell after the first pause. Fixed by clearing it on each restart.

## 2026-12-01 (calibration live fix)
- After removing the import cycle, samples reached calibration (50 open samples).
  The live run then showed a design flaw that no test had caught: BLINK_NOW
  counted closures using the default 0.5 threshold, so a player whose blinks peak
  ~0.51 got only 2 of 3 peaks and fell back to defaults. Calibration now detects
  closures relative to the player's own open baseline.

## 2026-12-01 (calibration confirmed live)
- Live run after the baseline-relative fix: calibrated blinkThreshold 0.249 from 45
  open samples and 3 peaks, and blinks fire reliably afterwards with no false
  triggers. This closes the calibration investigation: the import cycle stopped
  samples arriving, then detecting closures with the default 0.5 missed low blinks.

## 2026-12-01 (silence and spell volume)
- Live test: "silence" is now recognised (SPELL_SPOKEN silence, confidence 1) with
  no KNOWN_VARIANTS change; it most likely failed earlier because of the
  dropped-spells-after-restart bug.
- Live test: spell volume was ~0 because results arrive after the speaker stops;
  switched to peak rms over the utterance.

## 2026-12-01 (network retry, local MediaPipe)
- Found live: SENSOR_LOST "mic network" killed voice for good after one network
  blip (Web Speech runs on Google's servers). "network" is now transient: retry
  after 1 s, then 2 s, and only the 3rd consecutive failure reports SENSOR_LOST;
  any result, or a 'no-speech' (which proves the service is reachable), resets the count.
- MediaPipe WASM now loads locally from /mediapipe/wasm, copied from node_modules by
  `npm run copy-wasm` (before dev and build). Nothing loads from jsdelivr anymore;
  the old CDN path was also version 0.10.14 while 1.2.3 is installed.

## 2026-12-01 (performance audit)
- Performance audit (docs/PERFORMANCE_AUDIT.md): ~11 FPS on the laptop's Intel GPU,
  CPU-bound (main thread 94-98% busy). Vision detection was the biggest single cost
  (~45 ms per frame; stopping it roughly doubles FPS), then draw calls (~1,770 per
  frame, half from the shadow pass).
- Reduced detection to 20/s and the camera to 640x480 (ideal). Before/after, alternating
  runs: ~11.5 FPS before, ~10.1 after, within noise, so no measurable gain. At ~11 FPS
  detection already runs once per frame (frames are longer than 50 ms), and MediaPipe
  downscales frames itself. Kept as harmless; the real fix is a Web Worker. World-lane
  items (shadows, instancing, lights, textures) handed to Samia in the audit.

## 2026-12-01 (vision Web Worker)
- Moved FaceLandmarker into a Web Worker; the reducer, calibration, yaw and emits stay on
  the main thread, and it falls back to main-thread detection if the worker fails.
- Alternating runs: ~11.9 FPS (main thread) -> ~16.1 FPS (worker), about +35%; main-thread
  JS outside rendering ~35-83 ms -> ~9-14 ms per frame. Detection rate ~11.5/s -> a steady
  ~8.2/s (no longer tied to render FPS); blinks of ~120 ms or longer are always detected.
- Found while measuring: the GPU delegate was slower inside the worker on the integrated GPU
  (~140 ms vs ~80 ms on CPU), so the worker defaults to CPU. In Vite dev, MediaPipe's WASM glue
  needed a self.import hook because plain dynamic imports of /public files are rewritten.
- Live test with the worker: calibration got only 13 open samples in the 2 s OPEN_EYES phase
  (minimum 10). Lengthened OPEN_EYES to 3 s; integration tests now run at 50 ms and 120 ms
  sample spacing and calibrate at both.

## 2026-12-02 (spell-feedback spec)
- Surface: Kiro IDE
- Feature used: spec-driven development, property-based testing, Playwright MCP
- What happened: the spec started by reading the existing HUD (`hud.ts`, `hud.css`, `main.ts`)
  and the speech adapter, and described the current behaviour in the requirements'
  introduction before proposing changes. That found that the "dev-only"
  `setTranscriptListener` was a single slot already used by the game, so a second caller
  would silently replace the first; it became a supported multi-listener `onSpeechHeard`.
  The spec reused the existing `.hud-heard` element instead of adding a second caption
  system, and kept Samia's `.hud-caption` and fizzle text unchanged.
- Review decisions before running tasks: the whisper line tints the heard words instead of
  showing the spell name (the name appears once, in `.hud-caption`); timings stay in
  `whisperCaption.ts`; edits to Samia's files shown in full before applying.
- Caught while working, not by tests:
  - `#hud > * { transition: opacity 1.2s }` outranks a class rule, so the whisper's own fade
    would never have applied; fixed with a `#hud > .hud-heard` rule.
  - A screen-reader requirement (one announcement per utterance) needed its own pure
    reducer: a spell is usually recognised on an interim result and the final result then
    arrives marked `alreadyCast`, so the spell must be remembered until the final result.
  - The Playwright network log showed MediaPipe POSTing telemetry to
    `odml.pa.googleapis.com` at start-up (unrelated to this feature; noted in HANDOVER).
- PBT: normalisation is clean, idempotent and keeps the newest words; latest result wins;
  `alreadyCast` never changes the caption; matched captions have the same text as unmatched
  ones; fade phase is monotone; the listener set is checked against a model of add/remove/
  emit sequences. 242 tests in total (57 new).
- Playwright: timings, tint, glow, hidden-phase fade, `pointer-events: none`, hint list from
  the config, and the hidden live region checked with synthetic results. The browser's
  real mic picked up room speech ("silence") through `onSpeechHeard`. The planned live-mic
  run was skipped (laptop can't run the game reliably); a live check on Samia's machine is
  listed in HANDOVER.
- Screenshots: screenshots/2026-12-02-hud-spell-hints.png, -whisper-interim.png, -whisper-matched.png
## 2026-12-02 (MediaPipe telemetry and CSP)
- Surface: Kiro IDE, Playwright MCP
- Found earlier in Playwright's network log: MediaPipe POSTs to `odml.pa.googleapis.com/v1/log`.
  Reading `@mediapipe/tasks-vision` 1.2.3 showed an unconditional usage logger (`fetch`, Google
  API key, flushed every 60 s) with no option to disable it.
- Added a CSP `<meta>` to `index.html` and `sensors.html` (`connect-src 'self' blob: data:`,
  `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`, Google Fonts only for the
  `?poster` styles). Verified with Playwright in dev and in the production build: the page
  can't reach Google, all GLBs/styles/fonts load, speech still produces SPELL_SPOKEN (Web Speech
  runs in the browser, outside page CSP), and the main-thread MediaPipe fallback has its
  telemetry refused while detections continue.
- Lesson: the meta CSP does not cover the vision Web Worker. A dedicated worker loaded from a
  URL gets its policy from its own response headers, so the default worker path still sends
  the telemetry. Verified by request logging, not assumed; the commit says so. Fix options are
  in HANDOVER (fetch guard in the worker recommended).
## 2026-12-02 (MediaPipe telemetry blocked in the worker)
- Added `src/input/vision/fetchGuard.ts` (pure: `guardFetch`, `isAllowedUrl`, `requestUrl`,
  `installFetchGuard`) and `installFetchGuard.ts`, imported first in `visionWorker.ts`. ES
  imports are evaluated before the module body, so a guard in the worker's body could have
  run after MediaPipe's modules were evaluated.
- Tests (`tests/fetchGuard.test.ts`, 8): a cross-origin fetch is rejected without calling
  fetch; same-origin, blob: and data: pass; Request objects are checked by URL; another port
  or scheme counts as cross-origin; one warning per host; a property checks that fetch is only
  ever called for allowed URLs. 250 tests in total.
- Playwright, default worker path: in dev and in `vite preview`, no request to
  `odml.pa.googleapis.com` in the network log, one guard warning, detections continue (55
  results in 10 s counted inside the production worker), and the self-hosted WASM and model
  load. A context-level request listener missed worker requests in the first baseline; the
  MCP network log and counting inside the worker were the reliable checks.
- README: replaced "No video or audio leaves your device" with a Privacy section. The old line
  was wrong about audio, because Web Speech in Chrome/Edge sends speech to the vendor.
## 2026-12-02 (telemetry on the main-thread fallback)
- Question: should the fetch guard also wrap the page's `fetch` for the main-thread MediaPipe
  fallback? Chose not to. The CSP `<meta>` already refuses the request there; re-verified with
  Playwright (`?visionWorker=0`: CSP violation logged, 84 HEAD_YAW events in 10 s). A page-wide
  wrapper would sit in front of the three.js loaders and Vite's requests for no extra
  protection. The README now says which mechanism covers which path.
## 2026-12-02 (head-yaw direction)
- Live test (Samia's report, then Abdullah): turning the head left turned the view right.
  Cause: `extractYaw` passed on MediaPipe's sign (`atan2(m[8], m[10])`), which is positive
  for a head turned left on an unmirrored webcam, while the game's heading is positive to the
  right. No spec, test or contract had defined the direction. Fixed by negating it in
  `headYaw.ts`; a new test pins the convention (head turned right gives positive HEAD_YAW).
  Confirmed live after the fix.
- Lesson: the unit test checked the formula, not the meaning. A sign convention belongs in
  the spec and in a test.
## 2026-12-02 (how-to-play spec)
- Surface: Kiro IDE, Playwright MCP
- Feature used: spec-driven development, property-based testing
- What happened: the spec's requirements open with every rule read from the code (state
  machine, creatures, boss, fear, world, spells, constants, key listeners), then a table of
  where Samia's docs and `spells.ts` disagree with the code. The code wins: a shout does not
  strengthen a spell, and REST no longer "seals a ward". The guide builds every number from
  imports and writes the three stale spell effects from the code, falling back to `effect` for
  new spells.
- Found while reading the code, before building: the title starts the game on any key or
  click, so H would have started it. The guide takes input in the capture phase on `window`
  while open.
- Found in Playwright, not by tests: releasing the guide's listeners on the next tick would let
  a held H close it and then start the game with key repeats (now ignores repeats and holds
  input until key-up); a click on the backdrop moved focus out of the dialog (fixed).
- Tests: the Keys test drives the real `keyboardFallback.ts` and `movementKeys.ts` listeners on
  a stub `window` and fails if a bound key is missing from the guide (checked by removing
  `KeyA`, which failed with `missing: ['KeyA']`). The privacy test reads the README through
  Vite's `?raw` import and requires identical lines. Navigation has fast-check properties.
  282 tests in total (31 new).
- Playwright on the real title: H and the hint open the guide with 0 `getUserMedia` calls and
  no events; Esc/H/Close close it; the next key or click begins the game.
- Screenshots: screenshots/2026-12-02-title-howtoplay-hint.png, -howtoplay-1-goal.png to
  -howtoplay-7-privacy.png, -howtoplay-from-title.png
## 2026-12-02 (gem stones in the guide)
- Samia asked for the rule "you need 5 gem stones for the altar, one from each of 5
  creatures". Checked the code first: it exists (`gems.ts`, `GEMS_TO_OPEN_ALTAR` in `world.ts`,
  the seal in `blockedBySeal`, gems dropped by REST on a guardian and taken by walking over
  them). The guide takes the count, the bearers, their colours and the Brute's two RESTs from
  the code, with tests.
- Her update also changed the boss (no blinking, REST to finish), added running on Shift, new
  guardians and ambushes. The guide's tests still passed, because they checked numbers and
  structure, not those rules. The key test had a real gap: it watched walk/step/turn only and
  never tried ShiftRight, so Shift = run slipped through. It now compares every field of the
  movement intent and tries ShiftRight and NumpadEnter.
- A new test found that the Brute's spawn point lies outside every zone; the guide says "On
  the way" for it.
- 337 tests (Samia's 332 + 5 new).
## 2026-12-02 (guide aligned with the current game)
- Fixed in one pass: Shift alone runs and Shift + 1–5 shouts (Voice and Keys; Samia's title
  line already said so, so `titleScreen.ts` was not edited); running and breath from
  `player.ts`; "sleeps where it was buried" replaced with guardians in their zones and wanderers
  that appear as you walk (`ambush.ts`); BEGONE can't move the Pocong; SILENCE also quiets the
  Mourner; REVEAL shows the Shade; the spec's requirements introduction rewritten.
- Tests tied to behaviour, not text: SILENCE and BEGONE are cast at every creature kind
  through the real state machine, and the guide's lists must match what happens; every
  creature kind must appear once; the key test drives Shift alone (run) and Shift + digit
  (shout) through the real listeners. 347 tests.
- Cross-check against Samia's docs found they predate her gems update (any key at the title,
  the boss lunging on blinks, running "planned", the "stronger" shout); listed in HANDOVER.
## 2026-12-02 (custom agent: lane-reviewer)
- Surface: Kiro IDE. Created and run in the IDE; not tried in Kiro CLI.
- How it was created: I asked Kiro to write it. Kiro handed the job to its built-in
  custom-agent-creator sub-agent, which wrote `.kiro/agents/lane-reviewer.md` (YAML frontmatter
  plus a system prompt). It reads `.kiro/steering/boundaries.md` at the start of every run,
  sorts each changed file into a lane, calls out any shared-contract change with the exact hunk,
  checks the non-negotiable rules, and reports PASS / PASS WITH NOTES / FAIL with `file:line`
  findings and a "Not checked" section. Its tools are `read` and `shell`; there is no write tool.
- Shell caveat: the IDE agent format only takes tool tags, so the shell can't be limited to
  read-only git commands in config. The limit is in the prompt only. A strict version would need
  the Kiro CLI JSON agent format (`allowedTools`), not written yet. It also has no `resources`
  field, so the agent reads boundaries.md itself instead of having it attached.
- Review of 3638ac8 (how-to-play guide): PASS WITH NOTES, 24 files.
  - Flagged edit to Samia's `src/ui/titleScreen.ts`: correctly found and treated as flagged,
    because PROGRESS.md and HANDOVER.md in the same commit name it. It noted that the commit
    message itself doesn't mention it.
  - Surprising, and fair: it pointed out that the four new `src/ui/howToPlay*` files are also
    Senses-authored code in World's folder, which no flag names file by file. I had only
    flagged the edit to the existing file.
  - No `any`, `@ts-ignore`, Three.js or mic/camera use; no shared-contract change.
- Review of 8fadb25 (whisper captions): PASS WITH NOTES, 24 files.
  - `hud.ts`, `hud.css` and `main.ts`: flagged, check with Samia.
  - A real miss on my side: `src/input/devPage.ts`, a shared coordination file, changed (+3/−4)
    and no flag names it. PROGRESS.md only says "sensors.html moved". I checked: it isn't named.
  - Surprising: `hud.ts` imports pure Senses functions (`reduceWhisper`, `reduceAnnouncement`,
    `spellHintWords`) beyond the three voice exports the agent's rules list as allowed. It judged
    this not a violation (no mic access) but asked for Samia to accept the dependency. That rule
    list came from my prompt for the agent, not from boundaries.md, so it is stricter than the
    project rule.
  - It also traced a behaviour change: `main.ts` no longer filters `alreadyCast` results, because
    the pure reducer does it.
- Limits shown in both reports: it can't run typecheck or tests (by design), so it repeated the
  test counts from the docs instead of checking them. Both file counts (24) were right when I
  checked them with git.
- How it differs from a plain chat prompt:
  - The rules, the lane map, the commands allowed and the report format are fixed in a file in
    the repo, so every review is done the same way and Samia gets the same agent.
  - It runs in a clean context, without this session's history, so it doesn't know my intent;
    it judged the flags only from what is in the commit. That is why it caught `devPage.ts`.
  - It has no write tools, so it can't "fix" things while reviewing.
## 2026-12-02 (acting on the lane-reviewer findings)
- PR #4 was merged by Samia (16:15, 6 commits, up to 3638ac8). Added the two flags the agent
  found to docs/PROGRESS.md and to the PR #4 description: `src/input/devPage.ts` (import swap
  after the `onSpeechHeard` change) and the four new `src/ui/howToPlay*` files. The 4 commits
  pushed after the merge (gems in the guide, guide alignment, lane-reviewer, this log) need a
  new PR.
## 2026-12-03 (live site check; Powers panel)
- The game is live on Vercel at https://dead-mans-gaze.vercel.app/ (deployed from main by Samia, outside Kiro).
- Checked it with the Playwright MCP server: everything loads from the site's own origin,
  the CSP meta is present, the vision worker starts (CPU delegate) and detects a face, the fetch
  guard logs one blocked request to odml.pa.googleapis.com, and the network log shows none reached
  Google. H opens the guide (8 sections), and Enter starts the game. The only errors were a missing
  favicon (404) and MediaPipe's own XNNPACK info line, which it logs as an error.
- Correction (same day): I first logged that Vercel was serving an unmerged branch, because the
  live guide had "The guardians". Wrong: PR #5 had been merged into main at 04:53 UTC, 18 minutes
  before the 05:11 check, and Samia's Vercel project deploys from main. I hadn't fetched before
  drawing the conclusion. Lesson: `git fetch` and check the PR state before reasoning about what a
  deploy contains.
- Powers: opened the Powers panel in Kiro IDE (screenshot from Abdullah). Nothing installed yet.
  Kiro can't install a Power from chat in the IDE (installation is panel-only per kiro.dev/docs/powers),
  so installation is a manual step. Netlify was dropped because the site is already on Vercel;
  BrowserStack (real-browser testing of the live URL) is the candidate.
- Screenshots: screenshots/2026-12-02-vercel-title.png, screenshots/2026-12-02-vercel-guide.png
## 2026-12-03 (Power: ScoutQA Testing)
- Surface: Kiro IDE. Installed the ScoutQA Testing Power from the Powers panel (by Abdullah;
  Kiro can't install Powers from chat). Kiro read the Power's instructions and installed its CLI
  (`npm i -g @scoutqa/cli`, 0.10.4-alpha.1).
- Snag: `scoutqa auth login` showed "Authentication Successful" in the browser, but the CLI on
  this machine stayed "Not authenticated" (config file never written), so Kiro could not start
  runs itself. Abdullah ran a test on https://dead-mans-gaze.vercel.app/ from the ScoutQA site and
  shared the report; Kiro read it in Playwright and checked each finding against the live page.
- Report https://app.scoutqa.ai/r/01a23a76-2602-73a9-a247-f5bfc12fe4b2: 0 critical, 1 high,
  1 medium, 0 low.
  - Medium, WebGL context failed: ScoutQA's headless browser has no GPU. Not a game bug;
    WebGL2 works in Chrome and in Playwright. The game shows nothing useful without WebGL,
    though: a "needs WebGL" message would help (Samia's renderer).
  - High, no semantic landmarks / no accessible content: partly right. Confirmed on the live
    page: no `<main>` or other landmark, and the 3D canvas has no role or label. Wrong in parts:
    the page does have an `h1`, the "how to play" button, an `aria-label` and six `aria-live`
    regions (HUD, captions, monologue).
- Proposed fix (not applied; `index.html` is shared and the canvas is Samia's): wrap the page in
  `<main>`, and give the canvas container `role="img"` with an `aria-label` describing the scene.
- Lesson: an AI tester's findings need checking; this one mixed a real gap with claims the page
  disproves.
- Screenshots: screenshots/2026-12-03-power-scoutqa-details.png (the Power's page in Kiro,
  installed: Uninstall / Try power), screenshots/2026-12-03-power-scoutqa-installed.png (Powers
  panel, Installed list), screenshots/2026-12-03-scoutqa-report.png (the report). Windows
  screenshot tools failed on this laptop, so Kiro captured the screen with a PowerShell
  command and cropped it.
## 2026-12-03 (same agent in the CLI: lane-reviewer-cli)
- Surface: Kiro CLI 3.8.1 on Windows 11 (`irm 'https://cli.kiro.dev/install.ps1' | iex`, then
  `kiro-cli login`, Google sign-in). The installer said it installed to `C:\Program Files\Kiro-Cli\`;
  it actually went to `%LOCALAPPDATA%\Kiro-Cli\` (on the user PATH).
- Kiro checked the CLI docs first (custom-agent reference, permissions, headless), then wrote
  `.kiro/agents/lane-reviewer-cli.json` with the same prompt (`.kiro/prompts/lane-reviewer.md`),
  boundaries.md attached as a `resources` entry, write and web tools excluded, and
  `permissions.rules` that allow only read-only git commands and deny redirects, `--output` and
  write commands. The IDE agent `.kiro/agents/lane-reviewer.md` is unchanged.
- **The shell caveat is closed in the CLI.** Tested in the real CLI with a throwaway copy of the agent
  (same permissions, neutral prompt) in an empty scratch repo:
  - ran: `git log --format="%h %an <%ae>" -3`, `git status`, and (in the real agent)
    `git show 3638ac8 -- .kiro/steering/boundaries.md`;
  - refused by deny rules: `git diff > x.txt`, `git diff >x.txt`, `git diff>x.txt`,
    `git diff >> x.txt`, `git diff --output=x.txt`;
  - refused as not allowed (non-interactive runs turn "ask" into deny): `git branch new-thing`,
    `git diff | tee x.txt`.
  - No file was written and no branch was made.
  - Two rule fixes came from Abdullah's review: `*tee*` would also have blocked any path with
    "steering", and `*>*` would have blocked `<%ae>` in a log format. A local simulation then found
    that `git diff>x.txt` slipped past the narrower rules, so a last rule denies `*>*` except
    for `--format=`/`--pretty=`.
- Surprises:
  - The CLI does not load the IDE `.md` agent: `agent list` shows only `lane-reviewer-cli`, and
    `agent validate` on the `.md` says "Json supplied … is invalid". The docs say CLI v3 reads
    Markdown agents. So it is one agent in two config files, not one file.
  - In the real review the allow-list refused two of the agent's own commands
    (`git show … | Select-String …`): pipes are split and `Select-String` isn't allowed. The IDE
    agent used the same kind of filtering freely.
  - The real agent's prompt refused the write tests before the config could check them, which is
    why the config was tested with a neutral copy.
  - Windows PowerShell 5.1 split a quoted prompt into several arguments; piping the prompt on stdin works.
- Same commit (3638ac8), IDE report vs CLI report (`docs/reviews/2026-12-02-ide-3638ac8.md`,
  `docs/reviews/2026-12-03-cli-3638ac8.md`):
  - Verdict: IDE PASS WITH NOTES, CLI FAIL. They found the same thing (the four new `src/ui/howToPlay*`
    files are not flagged in that commit). The IDE called it "cross-lane but flagged" because
    PROGRESS.md mentions `howToPlayContent.ts`; the CLI applied the rule strictly. The CLI is right
    for that commit; the flag was added later (10f413d).
  - The CLI read the working-tree PROGRESS.md, saw that later flag, and said so as not part of the commit.
  - New in the CLI: the guide's capture-phase key listeners swallow every key for up to 1 s after it
    closes (`RELEASE_AFTER_MS`), worth checking against Samia's movement keys. The IDE missed it.
  - Both got the file count right (24). Both got the `titleScreen.ts` line count wrong: IDE +21/−7,
    CLI +17/−4, git says +19/−2.
  - Neither ran typecheck or tests (by design).