---
inclusion: always
---

> **Superseded** by `.kiro/steering/boundaries.md`. Kept for history; some details (Vosk, CC0-only) no longer apply.

# Agent Boundaries, Code Standards & Workflow Rules

You are building **Person B's track (World, Rendering, Game Loop, UI, Audio)** for **Dead Man's Gaze** (Kiroween 2026 Hackathon). You MUST strictly obey every boundary, library rule, and tracking protocol below on every single task.

---

## 1. Strict Folder & Ownership Boundaries
* **Your Exclusive Workspace:** You own `src/game/`, `src/render/`, `src/ui/`, `src/audio/`, and `public/assets/`.
* **Shared Contracts (Read/Follow Strictly):** `src/input/events.ts` and `src/config/spells.ts`. Never alter event names, payload shapes, or spell keys without explicit user approval.
* **Off-Limits (Person A's Track):** Do NOT build or modify webcam/MediaPipe vision pipelines or microphone/Vosk speech recognition pipelines. Use `src/input/keyboardFallback.ts` to emit the exact events defined in `src/input/events.ts` so the game is 100% playable and testable without sensors.

---

## 2. Anti-Redundancy & "Use Existing Libraries" Rule
* **Zero Reinvention:** NEVER write custom math libraries, custom shader post-processing pipelines, custom state-machine frameworks, custom audio spatializers, or custom fuzzy-matching engines from scratch when our installed packages already provide them.
* **Use Installed Stack First:**
  * **3D & Math:** Use `three` built-ins (`THREE.Vector3`, `THREE.MathUtils.lerp/damp/clamp`, `THREE.FogExp2`, `THREE.Clock`, `THREE.PositionalAudio`, `THREE.AnimationMixer`, `GLTFLoader`) instead of writing custom vector math, delta timers, or fog shaders.
  * **Post-Processing:** Use `postprocessing` (`EffectComposer`, `RenderPass`, `EffectPass`, `BloomEffect`, `VignetteEffect`, `NoiseEffect`, `ChromaticAberrationEffect`) instead of hand-coding raw WebGL framebuffers or custom fragment shaders.
  * **Testing:** Use `vitest` and `fast-check` (`fc.assert`, `fc.property`) instead of custom test harnesses.
  * **UI & Styling:** Use clean semantic HTML + modern CSS variables/transitions for the HUD, calibration screen, and captions—do NOT install heavy UI frameworks (React, Tailwind, etc.) unless explicitly requested.
* **Check Before Creating:** Before creating any new file, helper, or utility function, inspect `src/` first. If a helper, constant, or type already exists, import and reuse it. Delete dead or superseded code immediately—never leave commented-out blocks or duplicate functions.

---

## 3. Clean Code & Architecture Standards
* **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, zero implicit returns. Enable and respect `"strict": true`.
* **Pure Game Logic (`src/game/`):** Keep all game state transitions (ghoul movement, fear meter, Grave Sight, spell resolution, staring-contest boss, win/lose states) 100% decoupled from Three.js meshes and DOM manipulation. `src/game/` consumes `GameEvent`s and outputs immutable/clean state snapshots so Vitest and `fast-check` can test it headlessly.
* **Small, Single-Purpose Modules:** Keep files focused and under ~200 lines where practical. Separate data/config (`src/config/`) from state logic (`src/game/`) and rendering (`src/render/`).
* **Performance Budget (60 FPS Target):**
  * Reuse geometries, materials, and `Vector3` scratch objects—never allocate `new THREE.Vector3()` or `new THREE.MeshStandardMaterial()` inside the `requestAnimationFrame` loop.
  * Dispose of geometries, materials, and textures when entities are destroyed.
* **CC0 Asset Compliance:** Only reference assets stored locally in `public/assets/`. Whenever a new external asset (model, texture, font, audio) is added, immediately log its filename, source URL, and CC0 license in `public/assets/CREDITS.md`.

---

## 4. Mandatory Progress Tracking (`docs/PROGRESS.md`)
* **Update After Every Completed Task:** Whenever you finish implementing a feature, fixing a bug, or completing a spec task, you MUST update `docs/PROGRESS.md` before ending your turn.
* **What to Log in `docs/PROGRESS.md`:**
  1. Move completed items to the **Completed** section with a timestamp/date and brief summary of files created/modified.
  2. Update **In Progress** and **Next Up** so the current state of the build is always clear.
  3. Record any architectural decisions, temporary workarounds, or integration notes for Person A under **Integration & Notes**.
* **Never Skip:** A task is not considered finished until the code compiles cleanly (`npm run build` / `tsc --noEmit`), tests pass (`npx vitest run`), and `docs/PROGRESS.md` is updated.