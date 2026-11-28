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

## 🔄 In Progress

_(nothing — moving to Stage 1)_

---

## 🔜 Next Up

**Stage 1 — Playable Keyboard Prototype (target: Nov 28)**
- [ ] `src/game/stateMachine.ts` — pure state machine, no Three.js
- [ ] `src/game/ghoulAI.ts` — blink-stepped movement, 3 archetypes
- [ ] `src/game/fearSystem.ts` — fear meter, [0,100] bounded
- [ ] `src/render/graveyardScene.ts` — Three.js scene, FogExp2, lantern, tombstones, camera yaw

---

## Integration Notes for Person A

- Event Bus is live at `src/input/events.ts`. Import `eventBus` and call `eventBus.emit(event)`.
- Keyboard fallback emits all 8 events identically to what sensors will emit. Game is fully testable without hardware.
- `CALIBRATION_DONE` with `{ blinkThreshold, noiseFloor }` is what gates the transition from calibration screen to gameplay.
- `SENSOR_LOST` will auto-fall-back to keyboard — handled in `src/ui/calibrationScreen.ts` (Stage 3).
- Do NOT alter `src/input/events.ts` or `src/config/spells.ts` without messaging first.
