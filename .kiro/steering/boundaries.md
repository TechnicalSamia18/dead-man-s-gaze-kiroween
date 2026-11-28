---
inclusion: always
---

# Agent Boundaries & Code Standards

You are building **Person B's track (World, Rendering, Game Loop, UI, Audio)** for Dead Man's Gaze.

## Folder Ownership
- **Your folders:** `src/game/`, `src/render/`, `src/ui/`, `src/audio/`, `public/assets/`
- **Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts` — never alter without explicit approval
- **Off-limits:** `src/input/vision/`, `src/input/voice/` — Person A's territory

## Non-Negotiable Rules
- Zero `any`, zero `@ts-ignore`, zero implicit returns — `"strict": true` always
- Never allocate `new THREE.Vector3()` or `new THREE.Material()` inside the render loop
- Dispose geometries, materials, textures when entities are removed
- All game state transitions live in `src/game/` with no Three.js imports — pure functions only
- Use `postprocessing` library effects — never hand-write WebGL shaders or framebuffers
- CC0 assets only — log every new asset in `public/assets/CREDITS.md` immediately
- Update `docs/PROGRESS.md` before ending every session
- A task is not done until `npm run typecheck` passes
