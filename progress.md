> **Historical (written Nov 28–30).** This is the original plan. The game has since moved to free-roam exploration — see `README.md`, `complete_gameplay_loop_mechanics.md` and `docs/PROGRESS.md` for the current state.

# Stages of Development & Execution Roadmap

## Parallel Ownership Model
To maximize velocity with zero merge conflicts, development is split across two decoupled lanes that meet at `src/input/events.ts`:
* **Lane A (Senses):** `src/input/`, `tests/recordings/` — Vision, Voice, Calibration logic, Recorded Replay Tests.
* **Lane B (World — Your Lane):** `src/game/`, `src/render/`, `src/ui/` — Graveyard 3D scene, Ghoul AI, Spell effects, Boss fight, Audio, HUD, Menus.

---

## Stage 0: Foundation & Contract (Completed / Setup)
* **Deliverables:** Repository setup with MIT License, Vite + strict TypeScript config, Prettier, `.kiro/steering/` files, MCP servers (`Context7` + `Playwright`), and `src/input/events.ts` + `src/config/spells.ts`.
* **Verification:** `npm run typecheck` passes with zero errors; `.kiro/` directory is tracked in Git.

## Stage 1: Core World & Keyboard Prototype (Nov 28)
* **Focus:** Build the playable game loop on keyboard events without waiting for webcam/mic hardware.
* **Deliverables:**
  * `src/input/keyboardFallback.ts` emitting all 8 standard events.
  * `src/render/graveyardScene.ts` with dense `FogExp2`, flickering lantern `PointLight`, tombstones, and iron fencing.
  * `src/game/ghoulAI.ts` implementing blink-stepped movement and banishment states.
* **Verification:** Player can look left/right, press Space to simulate blinks (advancing ghouls), and press keys `1–5` to banish them.

## Stage 2: Atmosphere, Grave Sight & Fear System (Nov 29)
* **Focus:** Layer visual horror, audio tension, and secondary mechanics.
* **Deliverables:**
  * Post-processing pipeline (`Bloom`, `Vignette`, `Film Grain`) + inverted shader mode for `LONG_CLOSE` (Grave Sight).
  * `Web Audio API` spatial soundscape (wind, footsteps on blink, heartbeat, spell chimes).
  * `src/game/fearSystem.ts` and `src/ui/hud.ts` (eye state indicator, spell captions, fear pulse).
* **Verification:** Holding `C` triggers Grave Sight visuals/audio; loud simulated volume attracts distant ghouls.

## Stage 3: Integration & Boss Staring Contest (Nov 30 – Dec 1)
* **Focus:** Connect live MediaPipe vision + Vosk/Web Speech voice modules to the World, and implement the final boss.
* **Deliverables:**
  * Replace keyboard test triggers with live `EventBus` feed from `vision` and `voice` modules.
  * `src/ui/calibrationScreen.ts` wired to `CALIBRATION_DONE`.
  * `src/game/bossFight.ts` implementing the 10–15 second unblinking staring contest.
* **Verification:** Full playthrough from calibration to boss victory using only webcam and microphone.

## Stage 4: Tuning, Property-Based Testing & Feature Freeze (Dec 2)
* **Focus:** Balance real human blink rates (~15–20 blinks/min) against ghoul step distances, and lock features.
* **Deliverables:**
  * `fast-check` property-based tests verifying state machine invariants (ghouls never move while eyes are open without `LONG_CLOSE`, fear meter stays bounded `[0, 100]`).
  * **Hard Feature Freeze at end of Dec 2.**

## Stage 5: Polish, Demo Video & Submission (Dec 3 – Dec 4)
* **Focus:** Cross-laptop testing, static web deployment, demo recording, and Devpost write-up.
* **Deliverables:**
  * Public hosted URL (Vercel/Netlify/GitHub Pages).
  * Under-3-minute YouTube demo video with face-mesh overlay and captions.
  * Completed Devpost submission (target evening of Dec 4 PKT).

## Emergency Cut List (In Priority Order)
If schedule pressure hits, features are cut strictly in this order while preserving the core game:
1. Urdu voice recognition mode (English spells only).
2. Head-turn camera rotation (fixed forward gaze with wide FOV).
3. Dynamic Fear Meter scaling (fixed difficulty curve).
4. Offline Vosk WASM model (use browser-native Web Speech API).
5. Complex 3D models (use stylized primitive/low-poly silhouettes in heavy fog).