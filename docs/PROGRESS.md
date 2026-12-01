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

## 🔜 Next Up — Stage 2: Horror Visuals & Audio

- [ ] `src/render/postprocessing.ts` — EffectComposer, Bloom, Vignette (fear-driven), NoiseEffect, ChromaticAberration (boss)
- [ ] `src/audio/audioEngine.ts` — ambient wind, blink stone-scrape SFX, heartbeat, spatial whispers, spell chimes
- [ ] `src/ui/hud.ts` — eye indicator, fear meter bar, spell caption, ward counter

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
  - Detection loop ≤30 Hz via setTimeout+rAF yield pattern
  - Blink score = avg(eyeBlinkLeft, eyeBlinkRight) → blinkReducer → eventBus
  - Head yaw pipeline: extractYaw → smoothYaw → clamp → HEAD_YAW event
  - No-face timeout: SENSOR_LOST after 3 s continuous absence, resets on return
  - setThresholds() replaces live BlinkState via makeInitialState()
  - `npm run typecheck` → ✅  `npm test` → ✅ (35 tests passing)
- [~] Blink recorder + replay tests + Kiro hook (recorder and hook done; replay tests not yet)
- [ ] Wire startVision() into main.ts (shared file, waiting on Samia)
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
- [ ] `SHOUT_RMS_THRESHOLD` to 0.3 (Samia, `src/config/constants.ts`)
- [ ] Audio engine (waiting for Samia's confirmation)
- [ ] Integration with the World lane
- Total: 115 tests passing (`npm test`), `npm run typecheck` clean
