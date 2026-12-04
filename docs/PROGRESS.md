# Dead Man's Gaze — Person B Progress

---

## ✅ Completed

### Stage 0 — Foundation (Nov 28)
- `package.json` configured with all scripts (`dev`, `build`, `typecheck`, `format`, `test`)
- `tsconfig.json` — strict TypeScript, `noImplicitAny`, `strictNullChecks`, `noImplicitReturns`
- `vite.config.ts` — dev server on port 5173, Vitest configured
- `.prettierrc` — 2-space indent, single quotes, 100-char line width
- `.gitignore`
- Full folder structure created: `src/{config,input,game,render,ui,audio}`, `public/assets`, `tests/`, `docs/`
- `src/input/events.ts` — typed EventBus class + all 8 GameEvent interfaces (`BLINK`, `DOUBLE_BLINK`, `LONG_CLOSE`, `HEAD_YAW`, `SPELL_SPOKEN`, `VOLUME`, `CALIBRATION_DONE`, `SENSOR_LOST`)
- `src/config/spells.ts` — 5 SpellConfig entries with keyboard keys, colors, durations
- `src/config/constants.ts` — all tuning numbers (blink thresholds, zones, fear, ghoul speed, boss timer)
- `src/input/keyboardFallback.ts` — full keyboard → EventBus emitter (Space/C/Enter/WASD/1–5/Shift)
- `src/main.ts` — entry point stub
- `index.html` — canvas mount + HUD div
- `public/assets/CREDITS.md` — CC0 asset log initialized
- Dependencies installed: `three`, `postprocessing`, `vite`, `typescript`, `vitest`, `fast-check`, `prettier`, `@types/three`
- `npm run typecheck` → ✅ zero errors

---

## ✅ Stage 1 — Playable Keyboard Prototype (Complete)

- `src/game/stateMachine.ts` — full phase machine (TITLE→CALIBRATION→PLAY→BOSS→WIN/DEFEAT), spell cooldown, ward sealing, boss blink tracking
- `src/game/ghoulAI.ts` — 3 archetypes (WeepingStone, WhisperHound, HollowDecoy), blink-step movement, gaze cone freeze, Grave Sight creep, stun/silence, wave spawning
- `src/game/fearSystem.ts` — bounded [0,100], raises on rapid blinks/shout/proximity, decays on steady gaze; exposes vignette/heartbeat/grain mappings for renderer
- `src/render/graveyardScene.ts` — FogExp2, flickering PointLight lantern, 32 InstancedMesh tombstones, iron fence ring, central crypt + bell tower, 10 dead trees, ghoul sphere meshes synced to state, Grave Sight fog tint
- `src/main.ts` — event bus wired, game loop running, `tickState` per frame
- `src/config/constants.ts` — added `SPELL_COOLDOWN_MS`
- `npm run typecheck` → ✅ zero errors
- `vite build` → ✅ clean

**How to verify:** `npm run dev` → browser opens → ghouls (glowing spheres) spawn in fog → Space advances them → A/D turns camera → 1–5 casts spells → ghouls banished.

---

## ✅ Stage 2 — Horror Visuals & HUD (Nov 30)

- `src/render/postprocessing.ts` — now live. Half-float buffers so only emissive eyes/runes/lantern bloom; fear-driven vignette and grain; crimson `OutlineEffect` on true threats during Grave Sight and REVEAL; Grave Sight desaturation; boss chromatic aberration.
- `src/render/models.ts` — loads creature/scenery GLBs (meshopt-ready), normalises height, clones skinned meshes. Missing files fall back silently.
- `src/render/ghoulVisuals.ts` — Weeping Stone & Decoy → gravestone golem, Whisper-Hound → shadow stalker. Primitive silhouettes until models load, then swapped in. Positions jump (no tween). Shared materials only in the frame loop. Decoy eye shimmer; decoys vanish in Grave Sight; sigil rune over the ward-bearer in Grave Sight/REVEAL.
- `src/render/warden.ts` — boss: gravekeeper model with milky eyes, always where the player looks, creeps closer as the timer runs, surges to 1.7 m on the first blink.
- `src/render/graveyardScene.ts` — chapel ruin replaces the box crypt when loaded; graveyard gate on the fence ring at −55°; IGNITE flares the lantern and burns back the fog.
- `src/ui/hud.ts` + `hud.css` — wards, eye state (open / blink flash / Grave Sight), fear meter with heartbeat pulse ≥60, lantern fuel, spell captions, boss countdown ring + shield state, win/defeat line.
- `src/game/stateMachine.ts` — `revealUntil` (REVEAL now lasts its full 3 s); boss start clears all ghouls and Grave Sight.
- Fixes: `tickState` was given `performance.now()` while game timestamps are `Date.now()` (boss timer never finished, spell effects never cleared); dev auto-start never reached PLAY.
- Repo: `stuff/` untracked (raw source art, kept locally); unused altar GLB deleted; `npm run assets:optimize` added (`scripts/optimize-models.sh`); `CREDITS.md` filled in.
- Verified in headless Chrome: start, REVEAL, IGNITE, Grave Sight, blinks — no runtime errors. Boss and the golem/gravekeeper/chapel models are not yet seen (models need optimising first).

## ✅ Stage 2b — Real Graveyard, Opening & Sound (Nov 30 – Dec 1)

- `npm run assets:build` (`scripts/build-assets.mjs`) converts everything in `stuff/` (OBJ, FBX, Sketchfab GLB) into textured, simplified, meshopt/WebP GLBs in `public/assets/models/` — ~24 MB total, from 600 MB+ of source. Pulls named pieces out of the Devil's Roulette diorama.
- `src/render/graveyardLayout.ts` — seeded graveyard from all kits: rows of mixed headstones (pumpkins on some), sarcophagus plots, exhumed coffins, bones, 68 dead trees, lamps, rusted fence ring, statues, devil statue, Devil's Roulette plaza, altar, chapel ruins, golem guardians, wisps.
- `src/render/sky.ts` (painted moon, halo, clouds, stars), `groundMist.ts` (ground-hugging fog), `spectres.ts` (wandering ghosts), `warden.ts` (gravekeeper watches by the altar until the boss).
- `src/render/intro.ts` + `src/ui/titleScreen.ts` — title over the closed main gate; any key opens it (gate leaves split and hinged), walk in, gate slams; HUD hidden until then. `?skip` / `?wave=N` dev shortcuts.
- `src/audio/sfx.ts` — synthesised stick-slip gate creak, latch clank and slam (Web Audio). **Person A:** move onto the audio engine's context when it exists.
- Credits for every model in `public/assets/CREDITS.md` — five kits still need source/licence confirmed; the statue is CC-BY-NC-SA.

## ✅ Stage 3 — Integration, Boss Fight, Menus (Dec 1)

- **Senses wired in** (`src/main.ts`): the title key press starts `startVoice()` + `startVision()`; `src/ui/calibrationScreen.ts` runs `startCalibration()` after the gate slams and shows its phases as whispers; no camera → "Your senses fail you" → keyboard.
- **`src/game/bossFight.ts`** (pure): Warden RISES for 4 s (blinks forgiven) → 12 s STARE. First blink: shield breaks, he surges (`bossSurgeAt`). Second blink or a LONG_CLOSE: DEFEAT (`defeatCause: 'WARDEN'`). Timer to zero: WIN.
- **`src/ui/menus.ts`**: dawn win screen; defeat goes black and a pair of eyes opens. Double-blink / Enter restarts at wave one after `RESTART_DELAY_MS` (2.5 s).
- **Render**: Warden climbs out of the earth where you look, lunges on the surge, shatters into embers at dawn; sky/fog/lights shift to dawn on WIN; lantern gutters out on DEFEAT.
- **Game rules now as designed** (`stateMachine.ts`, `ghoulAI.ts`):
  - Whisper-Hounds react to every spell (whisper = small step, shout = big lunge) and to the moment you start shouting.
  - SILENCE suppresses hounds for 8 s (`SILENCE_DURATION_MS`).
  - BEGONE banishes the nearest figure in your gaze — wasted if it's a Hollow Decoy.
  - Flank creep: stones/decoys outside ±40° creep at 0.12 m/s with eyes open (`GHOUL_PERIPHERAL_CREEP_SPEED`); in Grave Sight everything creeps.
  - Fear no longer decays during Grave Sight.
  - **Bug fix:** mic `VOLUME` arrives at 10 Hz; shouting used to add +15 fear on every event (~150/s). Now edge-triggered: once per shout (`shouting` in state).
  - Spells that do nothing set `spellFizzle` (`COOLDOWN` / `NO_FUEL` / `NO_TARGET`); HUD shows why in grey.
- **Sound** (`src/audio/stateSounds.ts` + `sfx.ts`): Warden rise rumble, surge stinger, dawn chord, defeat tone, fizzle knock.
- Dev shortcuts: `?skip`, `?wave=N`, `?boss`.
- New `GameState` fields for tests: `bossSurgeAt`, `spellFizzle`, `spellFizzleAt`, `shouting`, `endedAt`, `defeatCause`. `tickGhouls()` now takes `(ghouls, dt, headYaw, eyesClosed, now)`.

## ✅ Stage 3b — Free-roam exploration (Dec 1–2)

Design change agreed with Samia: the player walks the graveyard; the altar is hidden deep inside; the boss waits there.

- **Controls** (`src/ui/movementKeys.ts`): ↑/↓ walk, ←/→ step sideways, **A/D turn**. The keyboard no longer emits `HEAD_YAW` (removed from `keyboardFallback.ts`); the webcam head turn is a glance on top of the body heading. **Person A:** heads-up — `keyboardFallback.ts` changed.
- **The map** (`src/game/world.ts`, pure data): the starting ring, then one winding way north ~210 m through six zones — The Old Rows → The Broken Chapel → The Devil's Roulette → The Dead Wood → The Crypt Yards → The Altar. `isWalkable()` + prop colliders (`addCollider`) keep you on the ground; the ring fence is a wall except at the north gate.
- **Player** (`src/game/player.ts`): heading + position, walking/turning/sliding collision. Gaze = heading + head yaw.
- **Creatures** (`src/game/ghoulAI.ts`, rewritten in world coordinates): asleep where buried until you come near (`WAKE_RADIUS`).
  - WEEPING_STONE (golem): steps toward you every blink (even while gazed — fixes the old bug); frozen in gaze; creeps when you look away.
  - CRAWLER (stalker): rushes you whenever it's out of your gaze; lunges on blink.
  - WHISPER_HOUND (spider): hunts by sound; prowls when you're blind or terrified; SILENCE stops it.
  - WAILING_GHOST (bloodied girl): each blink she reappears closer, right in front of you; her touch = +35 fear, she returns to her grave. Cannot kill.
  - HOLLOW_DECOY: shrieks and dissolves when it reaches you (+25 fear). Cannot kill.
  - Spells: BEGONE hurls back the nearest gazed creature (ghost → home, decoy → gone); IGNITE stuns within 12 m; REST lays a stunned creature to rest for good; SILENCE; REVEAL.
- **Altar trap + boss** (`src/game/bossFight.ts`, rewritten): step within 10 m of the altar → `TRAPPED`: your body walks itself to the stone, slabs rise to seal the clearing → a **giant stalker** rises. Held in your gaze it freezes and the dawn meter fills (15 s total); look away / close your eyes and it circles to your back and closes in; every blink it lunges; at ⅓ and ⅔ it summons crawlers behind you; IGNITE/BEGONE drive it back. Meter full → WIN.
- **Inner voice** (`src/ui/monologue.ts`): first-time lines on entering zones, first wake of each creature, first blink that moves something, ghost, trap ("My legs are moving on their own!"), boss.
- **Rendering for a big world**: `worldChunks.ts` (32 m chunks culled beyond 80 m), `lightPool.ts` (8 real lights serve every lamp/candle/wisp), moon shadows follow the player, `graveyardRoute.ts` builds the way north (paving, two-rank dead forest, two rows of graves, set dressing every few metres, lamps — some dead), `altarTrap.ts` (rising slabs), `warden.ts` (giant stalker boss + the Watcher by the chapel who vanishes when you get close).
- HUD: place name top-left (replaces ward runes); boss dawn meter moved top-left so it never covers the boss.
- Tests: `tests/freeRoam.test.ts` + `tests/bossFight.test.ts` replace `stage3Rules.test.ts` (walking, collision property, every creature, spells, trap, boss incl. property tests).
- Dev shortcuts: `?skip`, `?skip&at=x,z,heading`, `?altar`, `?boss`, `?poster`, `?lineup`.
- Perf (Dec 2, from the audit): light pool cut to 6, opt-in shadow casters, 1024 shadow map.
- Docs (Dec 2): README, story lore, gameplay loop, features, PRD, world, player, actions, tech stack, brief and the horror-tone / performance steering rewritten for the free-roam game; the Nov 28–30 planning docs marked historical.

## ✅ Stage 3c — Guardians, gemstones, the sealed altar (Dec 2)

Samia's story for the night, built in the World lane only:

- **Opening**: title "press Enter"; the gate's sound is now a metallic, creaking iron gate (`sfx.ts`); subtitles "The gate… it's opening on its own." / "Something in there is pulling me in — my feet won't stop." No monster in sight at the start; free to walk anywhere.
- **Five guardians, one place each** (`world.ts` `SPAWNS` holds only these), each with a unique gem, using the new GLBs:
  - Shade (chapel): invisible and can't be held until REVEAL. REVEAL shows it for 6 s (`SHADE_EXPOSED_MS`), so REVEAL → IGNITE → REST fits the 1.5 s cooldown (bug found in playtest: with 3 s it could never be killed).
  - Mourner (roulette): ranged; keeps 14–22 m off and throws wails when unwatched (fear +20, fuel −20). SILENCE stops her; IGNITE burns nearby wails (`wailVisuals.ts`).
  - Howler (Dead Wood): lunges on blink; howls when unwatched, waking sleepers within 30 m.
  - Pocong (crypts): hops on blink / when unwatched; BEGONE fizzles (`UNMOVED`).
  - Brute (before the altar): ignores gaze; needs two RESTs.
- **Wanderers** (`src/game/ambush.ts`): stones, crawlers, hounds, ghost, decoys appear out of sight (13–18 m) after 26 m walked and ≥14 s, at most 2, never in the ring or by the altar, lost beyond 45 m. They drop no gem; the first one laid to rest says "Ohh… so not all of them have a gemstone."
- **Gems** (`src/game/gems.ts`, `src/render/gemVisuals.ts`): Samia's gem models (5 CC-BY files, in CREDITS); walk over one to take it; HUD shows the count.
- **Altar seal**: red wall + gate around the clearing; the gate doors vanish at 5 gems; movement blocked until then. Touching it says "Why can't I get to the altar? I have N of the stones… I need five." (urgent, so it isn't queued behind the zone line).
- **Boss**: you can't move or blink. Blink 1 breaks the ward, blink 2 kills. A full dawn meter binds it; say REST within 7 s to win, or it breaks free at 35 %.
- **Run**: Shift, 1.75×, stamina drains/regens, exhausted at 0; footfalls alert hounds.
- **Danger edges**: screen sides go red when a killer is within 7 m, fear > 65, the boss closes in or a wail is near.
- **Spider (Whisper-Hound)**: bigger (2 m), correct eyes/animation.
- **Models** (`scripts/build-assets.mjs`): new `crop` option (pocong cut off its diorama base) and `opaque` option (howler's see-through material → alpha mask). Facing fixed for shade and pocong; howler 2.2 m.
- Subtitles say numbers as words (`spoken()` in `monologue.ts`).
- Story lore rewritten for guardians + wanderers.
- Tests: `tests/gemsAndMonsters.test.ts`; 235 passing, typecheck clean. Checked headlessly: intro, every guardian, gems, seal, boss.

## ✅ Stage 3d — Controls, pause, checkpoints, inventory (Dec 3)

- **Keys** (`movementKeys.ts`): W/S walk, A/D step sideways, ←/→ turn, Shift run. ↑/↓ do nothing.
- **Pause** (`src/ui/pauseScreens.ts`): while walking (PLAY only), H opens the how-to-play guide and I the gemstone inventory; either pauses the game. `main.ts` stops ticking and drops sensor events (except opening your eyes); on resume `resumeAfterPause()` pushes running timers (stuns, REVEAL, cooldowns, creature acts, wails) on by the pause. Held movement keys are released on pause.
- **Inventory** (`src/ui/inventory.ts` + `.css`): five gem slots in their colours — carried / lying where it fell / not found — with the count.
- **Checkpoints** (`stateMachine.ts`): laying a guardian to rest saves `checkpoint` (where you stood) and adds it to `slain`. Death respawns you there with your gems and loose stones; slain guardians stay dead, the rest asleep; fear, lantern, breath reset. Before any guardian, or after a win, you start over. Subtitle on respawn; the end screen says "rise where the last guardian fell".
- **Two eyes** at the top of the HUD: shut on a blink, shut and glowing while held closed (Grave Sight). Both eyes move together (the event contract has no per-eye data).
- **How-to-play guide** (⚠ Abdullah's files, edited at Samia's request): `howToPlayContent.ts` keys, moving text, the two eyes, checkpoints, H/I during play; `tests/howToPlayKeys.test.ts` harness keys updated (W/S bound, ↑/↓ free, I free).
- Title key line and an "H how to play · I gemstones" hint in the HUD.
- Voice not recognising on Samia's PC (works on Abdullah's laptop): left to Abdullah.
- Tests: 354 passing, typecheck clean. Checked headlessly: two eyes, blink, W walks, I and H open and close, no page errors.

## ✅ Stage 3e — Mouse look, a sealed boss fight, sunrise and ending (Dec 3)

- **Mouse look** (`movementKeys.ts`, `MoveIntent.look`): click to capture (pointer lock), Esc releases; works walking and at the altar; released on pause and at the end.
- **Shut in at the altar**: on TRAPPED the iron gate slams (sound + subtitle "The gate slammed shut behind me…") and the red wall rises again around the clearing (`altarTrap.ts`).
- **Nothing else at the boss**: `SUMMON_AT = []` — no crawlers; guide text follows.
- **Boss hold 12 s** (`BOSS_HOLD_MS` 15000 → 12000).
- **Boss eyes** (`src/ui/bossEyes.ts` + `.css`): two huge burning slit eyes across the top of the screen during the fight; they open as it rises, grow and tremble as it closes, flare on a lunge, pupils widen while you look away.
- **Sunrise** (`sky.ts`): a sun rises ahead of you beyond the altar as dawn breaks.
- **Ending story** (`menus.ts`, `hud.css`): the win screen waits for the sunrise, then five lines of story fade in; restart is offered after 19 s (`WIN_RESTART_DELAY_MS`).
- Tests: 356 passing, typecheck clean. Checked headlessly: eyes, red wall, sunrise, story, win.

## 🔜 Next Up

- [ ] Playtest the walk end to end and tune: wake radii, crawler speed, boss hold time, route density / frame rate
- [ ] `src/audio/audioEngine.ts` — **Person A is building this**; fold in `sfx.ts` and `stateSounds.ts` (+ footsteps, ghost scream, crawler skitter)
- [ ] Stage 5: cross-laptop test, deploy (static), demo video, Devpost write-up

---

## Integration Notes for Person A

- Event Bus is live at `src/input/events.ts`. Import `eventBus` and call `eventBus.emit(event)`.
- Keyboard fallback emits all 8 events identically to what sensors will emit. Game is fully testable without hardware.
- `CALIBRATION_DONE` with `{ blinkThreshold, noiseFloor }` is what gates the transition from calibration screen to gameplay.
- `SENSOR_LOST` will auto-fall-back to keyboard — handled in `src/ui/calibrationScreen.ts` (Stage 3).
- Do NOT alter `src/input/events.ts` or `src/config/spells.ts` without messaging first.

---

## Senses lane (Abdullah)
- [✓] Senses setup: MCP config, product + two-lane boundaries steering,
  vision brief, face model, Kiro log (PR from a/senses-setup)
- [✓] Steering fix: fileMatchPattern list syntax
- [✓] vision-input spec (requirements, design, tasks)
- [✓] Blink detector + property tests (`src/input/vision/blinkReducer.ts`, `tests/blinkReducer.test.ts`)
- [✓] Calibration
- [✓] Head yaw (`src/input/vision/headYaw.ts`, `tests/headYaw.test.ts`)
- [✓] MediaPipe adapter (`src/input/vision/visionAdapter.ts`) — Task 3 complete
  - Loads FaceLandmarker from `/models/face_landmarker.task`, GPU delegate + CPU fallback
  - Opens getUserMedia stream, hidden video element
  - Detection loop ≤20 Hz (`DETECTION_INTERVAL_MS` = 50 ms; ~8/s in the worker) via setTimeout+rAF yield pattern
  - Blink score = avg(eyeBlinkLeft, eyeBlinkRight) → blinkReducer → eventBus
  - Head yaw pipeline: extractYaw → smoothYaw → clamp → HEAD_YAW event
  - No-face timeout: SENSOR_LOST after 3 s continuous absence, resets on return
  - setThresholds() replaces live BlinkState via makeInitialState()
  - `npm run typecheck` → ✅  `npm test` → ✅ (35 tests passing)
- [~] Blink recorder + replay tests + Kiro hook (recorder and hook done; replay tests not yet)
- [✓] Wire startVision() into main.ts (done by Samia; the calibration screen runs the real calibration)
- [✓] voice-input spec (requirements, design, tasks)
- [✓] Spell matcher (`src/input/voice/spellMatcher.ts`, `tests/spellMatcher.test.ts`)
  - `matchSpell(transcript)` — pure function, no browser APIs
  - Pipeline: normalise → known phonetic variants → filler strip → score (exact + Levenshtein) → best match > 0.75
  - Known variants map: begun→begone, ignight→ignite, silent→silence, reveil→reveal, wrest→rest
  - Adjacent-pair concatenation handles 'be gone' → 'begone'
  - 28 tests: 21 unit + 3 property-based (Properties 1–3 of Requirements 6.1–6.3)
  - `npm run typecheck` → ✅ `npm test` → ✅ (63 tests total passing)
- [✓] Volume classifier + property tests
- [✓] Web Speech adapter
- [✓] Mic volume adapter
- [✓] Voice controller lifecycle
- [✓] Live test on `sensors.html` with a real webcam and mic: blink, double blink,
  long close, head yaw and spells ("begone", "ignite") all work; calibration adapts
  to the player (blinkThreshold 0.249 from 45 open samples and 3 peaks)
- [✓] Fixes from live testing: speech errors, voice recovery, suspended AudioContext,
  dropped spells after a restart, calibration import cycle, baseline-relative
  calibration, IDLE phase, sensors.html diagnostics and last-heard line
- [✓] "silence" recognition: works live (SPELL_SPOKEN silence, confidence 1) with no
  `KNOWN_VARIANTS` change; it most likely failed earlier because of the
  dropped-spells-after-restart bug
- [✓] SPELL_SPOKEN.volume uses the peak mic rms over ~1.5 s (`rmsHistory.ts` ring
  buffer); it was ~0 because Chrome finalises results after the speaker stops
- [✓] `SHOUT_RMS_THRESHOLD` to 0.3 (Samia, `src/config/constants.ts`)
- [ ] Audio engine (waiting for Samia's confirmation)
- [✓] Vision detection in a Web Worker (~+35% FPS) with main-thread fallback; MediaPipe WASM bundled locally
- [ ] Integration with the World lane (wired by Samia; needs a full live playthrough)
- [✓] Spell feedback (spec `.kiro/specs/spell-feedback/`, Dec 2)
  - Whisper captions: the heard line is lowercase in ellipses, latest result only,
    fades ~2 s after silence; a recognised spell tints the heard words in its colour;
    unmatched finals are dim and quick. Logic is pure in `whisperCaption.ts`
    (`reduceWhisper`, `normaliseHeard`, `whisperPhase`, `WHISPER_TIMING`)
  - Spell hint list from `SPELLS` (`spellHints.ts`), bottom-right, carved-stone style
  - Screen readers: the visible line is `aria-live="off"`; a visually hidden live
    region announces each final result once (`reduceAnnouncement`), with the spell
    name when one matched
  - `onSpeechHeard(listener)` in `voiceController.ts` (multi-listener, via
    `listenerSet.ts`) replaces the dev-only `setTranscriptListener`; `sensors.html` moved
  - ⚠ **For Samia: flagged edits in World-lane/shared files**, kept minimal:
    `src/ui/hud.css` (whisper line, `.hud-spells`, `.hud-sr`, reduced-motion rule;
    `.hud-heard.final` removed), `src/ui/hud.ts` (imports, template: `aria-live="off"`
    plus `.hud-sr` and `.hud-spells`, hint list built in `initHud`, cleanup, `showHeard`
    now takes a `HeardTranscript`), `src/main.ts` (`onSpeechHeard(showHeard)` replaces
    `setTranscriptListener`). `updateHud` and `.hud-caption` / fizzle code unchanged
  - ⚠ **Also flagged (missed at the time, found by the lane-reviewer agent):**
    `src/input/devPage.ts`, a shared coordination file (the `sensors.html` page). It is an
    import swap that follows the `onSpeechHeard` API change: `setTranscriptListener(showHeard)`
    became `onSpeechHeard(showHeard)`, +3/−4 lines, no behaviour change on the page
  - Playwright-checked with synthetic results; **live caption check still needed on
    Samia's machine** (see `docs/HANDOVER.md`)
- [✓] MediaPipe telemetry blocked: CSP `<meta>` (main thread) + `fetchGuard.ts` in the vision worker; README Privacy section
- [✓] Head-yaw direction fixed (`headYaw.ts`: positive = head turned to the player's right, like the heading); confirmed live
- [✓] How-to-play guide (spec `.kiro/specs/how-to-play/`, Dec 2)
  - Opens from the title with H or the "Press H — how to play" button; Esc or H closes it.
    Opening it never starts the game, the camera, the mic or audio (checked in Playwright:
    0 `getUserMedia` calls, no events while it is open, the next key after closing begins)
  - 7 short sections (goal, eyes, moving, voice, the dead, keys, privacy) built from the code
    (`howToPlayContent.ts`): spells from `spells.ts` with their colours and keys, numbers from
    `constants.ts` and the exported game tuning, privacy lines kept identical to the README by
    a test. Spell effects are written from the code, because three `spells.ts` effect strings
    are out of date (REST "seals a ward", IGNITE "4s", BEGONE "banishes")
  - Keys found by behaviour: a test drives the real `keyboardFallback.ts` and `movementKeys.ts`
    listeners and fails if any bound key is missing from the guide
  - Dialog with tabs, focus trap, live "Section n of 7" announcements, horror palette
  - ⚠ **For Samia: flagged edit to `src/ui/titleScreen.ts`** (hint button, H opens the guide,
    `begin` takes the event, guide removed on start). The title's key line now reads
    "↑ ↓ walk · ← → step · A / D turn · Space blink · hold C Grave Sight · Enter double blink ·
    1–5 speak a spell · Shift shout" (was "A / D look", no movement keys)
  - ⚠ **Also flagged (missed at the time, found by the lane-reviewer agent): four new files
    in the World folder `src/ui/`, written by the Senses lane:** `howToPlay.ts` (the overlay),
    `howToPlayContent.ts` (the guide's words, built from the code), `howToPlayNav.ts` (section
    navigation) and `howToPlay.css`. They import only game constants and pure functions; no
    existing World file changed apart from `titleScreen.ts`. Samia owns `src/ui/`, so she
    should agree to keep them there (or say where they should live)
  - For Samia: the zone name ("The Old Rows") is visible top-left on the title screen; the
    `zone-arrive` animation's opacity seems to override `#hud.hud-hidden`. Not changed.
- [✓] How-to-play guide updated for Samia's gems (Dec 2): the Goal says the altar is sealed
  until you carry `GEMS_TO_OPEN_ALTAR` gemstones; a new "The guardians" section lists each
  gem bearer (`GEM_BEARERS`) in its gem colour (`GEM_COLORS`), where it waits, whether it kills,
  and how to win its stone (ignite, then rest; the Brute takes `BRUTE_WOUNDS`). Boss lines now
  match the no-blink fight and the REST finish; Keys covers Shift = run. Tests check all of it
  against the code.
- [✓] How-to-play guide aligned with the current game (Dec 2): running and breath, guardians
  vs wanderers (`ambush.ts`), Shift alone runs / Shift + 1–5 shouts, SILENCE quiets the hounds
  and the Mourner, BEGONE can't move the Pocong, REVEAL shows the Shade; spec intro rewritten.
  Key test covers Shift alone and Shift + digit
- Total: 347 tests passing (`npm test`, both lanes), `npm run typecheck` clean
