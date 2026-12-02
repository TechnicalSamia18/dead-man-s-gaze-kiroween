> **Historical (written Nov 28–30).** This is the original plan. The game has since moved to free-roam exploration — see `README.md`, `complete_gameplay_loop_mechanics.md` and `docs/PROGRESS.md` for the current state.

# Dead Man's Gaze — Development Progress (Person B: World & Game Engine)

**Last Updated:** Nov 28, 2026  
**Current Phase:** Phase 0 / Scaffolding & Core Contracts  
**Target Integration Date:** Nov 30, 2026 | **Feature Freeze:** Dec 2, 2026 | **Submission Deadline:** Dec 4, 2026 (2:00 PM PT)

---

## Completed
- [x] Workspace initialized locally in Kiro IDE (`Dead_man's_gaze`)
- [x] Core design & technical documentation created (`PROJECT_BRIEF.md`, `docs/01-PRD.md` through `docs/09-GAMEPLAY-DESIGN.md`)
- [x] Agent guardrails and steering rules configured (`.kiro/steering/BOUNDARIES.md`)

---

## In Progress
- [ ] Vite + strict TypeScript project scaffolding (`three`, `postprocessing`, `vitest`, `fast-check`)
- [ ] Shared event contract (`src/input/events.ts`), spell config (`src/config/spells.ts`), and keyboard fallback emitter (`src/input/keyboardFallback.ts`)

---

## Next Up (Person B Track)
- [ ] Three.js graveyard scene, exponential fog (`FogExp2`), and flickering lantern light (`src/render/`)
- [ ] Post-processing pipeline (`BloomEffect`, `VignetteEffect`, `NoiseEffect`) (`src/render/`)
- [ ] Pure game state machine: blink-driven ghoul movement, Grave Sight (`LONG_CLOSE`), spell banishing, volume threat, win/lose states (`src/game/`)
- [ ] Property-based tests with `vitest` + `fast-check` for ghoul movement and fear meter (`tests/`)
- [ ] Staring-contest boss encounter (10–15s no-blink challenge with escalating audio/distortion)
- [ ] HUD (eye indicator, fear meter, speech captions), calibration shell, and Web Audio positional sound (`src/ui/`, `src/audio/`)

---

## Integration & Notes for Person A
- All game mechanics are wired strictly to the 8 events in `src/input/events.ts` (`BLINK`, `DOUBLE_BLINK`, `LONG_CLOSE`, `HEAD_YAW`, `SPELL_SPOKEN`, `VOLUME`, `CALIBRATION_DONE`, `SENSOR_LOST`) so webcam/mic sensors can be swapped in cleanly on Nov 30.