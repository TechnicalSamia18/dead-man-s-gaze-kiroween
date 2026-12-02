---
inclusion: always
---

# Agent Boundaries & Code Standards

Dead Man's Gaze is built in two lanes that meet only at the event contract.

## Lanes
- **Senses (Person A):** `src/input/vision/`, `src/input/voice/`, `src/input/calibration/`, `tests/recordings/`
  Reads the webcam and mic and emits events. No Three.js, no game logic.
- **World (Person B):** `src/game/`, `src/render/`, `src/ui/`, `src/audio/`, `public/assets/`
  Consumes events. Never touches the camera or mic directly.
- **Shared contracts (read-only):** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`
  Never alter without explicit approval from both team members. If a feature seems to need a change, stop and propose it.

Work only inside the lane named in the current task or spec. Do not edit the other lane's files.

## Non-Negotiable Rules
- Zero `any`, zero `@ts-ignore`, zero implicit returns — `"strict": true` always
- Never allocate `new THREE.Vector3()` or `new THREE.Material()` inside the render loop
- Dispose geometries, materials, textures when entities are removed
- All game state transitions live in `src/game/` with no Three.js imports — pure functions only
- Sensor state machines (blink, calibration, spell matching) are pure functions of their inputs, so they can be tested without hardware
- Use `postprocessing` library effects — never hand-write WebGL shaders or framebuffers
- Tuning numbers come from `src/config/constants.ts` — never hard-code them
- Open-licensed assets only (CC0 / CC-BY; note any NC licence) — log every new asset with its licence in `public/assets/CREDITS.md` immediately
- Update `docs/PROGRESS.md` before ending every session
- A task is not done until `npm run typecheck` passes
