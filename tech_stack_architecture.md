# Tech Stack & System Architecture

## 1. Stack
* **Language:** TypeScript, strict mode.
* **Build / dev server:** Vite.
* **3D:** `three` (r187), plus `postprocessing` for bloom, vignette, noise, chromatic aberration, outline, hue/saturation and AGX tone mapping, on half-float buffers.
* **Computer vision (Senses):** `@mediapipe/tasks-vision` FaceLandmarker. It uses blendshapes for blinks and the transformation matrix for head yaw, at 20 detections per second on a 640×480 camera stream, in a Web Worker (main-thread fallback).
* **Speech and loudness (Senses):** the browser's Web Speech API (Chrome/Edge) for spells, and a Web Audio `AnalyserNode` for mic RMS.
* **Sound output:** Web Audio API. Every effect is synthesised in code, so there are no audio files.
* **Tests:** `vitest` plus `fast-check` property-based tests.
* **Asset pipeline (dev only):**
  * `@gltf-transform`, `meshoptimizer` (simplify + meshopt compression), `sharp` (WebP textures).
  * FBX/OBJ sources are converted in Node.
  * `npm run assets:build` turns the raw art in `stuff/` into `public/assets/models/`.
* **Formatting:** Prettier.

## 2. Event-bus architecture
Senses and World never import each other. They meet at one typed event bus.

```text
[Webcam: MediaPipe] ──┐
[Mic: Web Speech/RMS]─┼──> [ Event bus ] ──> [ Pure game state machine ] ──> [ Three.js scene, HUD, Web Audio ]
[Keyboard fallback] ──┘                              ^
[Movement keys] ── movement intent each frame ───────┘
```

### Event contract (`src/input/events.ts`)
| Event | Payload | Meaning |
| :--- | :--- | :--- |
| `BLINK` | `{ durationMs, timestamp }` | Eyes closed for 60–2000 ms. |
| `DOUBLE_BLINK` | `{ timestamp }` | Two blinks within 500 ms. |
| `LONG_CLOSE` | `{ active, durationMs }` | Eyes held shut longer than 2000 ms (Grave Sight). |
| `HEAD_YAW` | `{ angleRad }` | Smoothed head turn, ±65°. |
| `SPELL_SPOKEN` | `{ spell, confidence, volume }` | A spell word, from voice or a key. |
| `VOLUME` | `{ rms, isShouting }` | Mic loudness, about 10 Hz. |
| `CALIBRATION_DONE` | `{ blinkThreshold, noiseFloor }` | Personal thresholds are ready. |
| `SENSOR_LOST` | `{ sensor, reason }` | Camera or mic missing, denied or lost. |

Movement (`↑↓←→`, `A`/`D`) is not an event. `src/ui/movementKeys.ts` is polled every frame and passed to `tickState(state, dt, now, intent)`.

## 3. The game core (`src/game/`, no Three.js)
* `world.ts`: the map. Ring, gates, path polyline, zones, spawn list, walkable test, and a collider grid (8 m cells).
* `player.ts`: movement with sliding collision, bearings, and gaze heading.
* `ghoulAI.ts`: the five creature kinds. `tickGhouls` (continuous), `blinkGhouls`, `voiceGhouls`.
* `fearSystem.ts`: fear in and out, plus vignette, heartbeat and grain curves.
* `bossFight.ts`: trap, rise, gaze meter, lunges, summons.
* `stateMachine.ts`: phases `TITLE → CALIBRATION → PLAY → TRAPPED → BOSS → WIN/DEFEAT`, event handlers, spells, encounters.

## 4. Rendering a big world (`src/render/`)
* `graveyardScene.ts` builds the scene. The camera follows the player at a 1.7 m eye height, with walk bob.
* `graveyardLayout.ts` and `graveyardRoute.ts` place props from the kits. Solid props register colliders.
* `worldChunks.ts` groups props into 32 m chunks and shows only chunks within 80 m.
* `lightPool.ts` gives 6 real `PointLight`s to the nearest of many light sources (lamps, candles, wisps, hellfire).
* Only big silhouettes (creatures, trees, statues, chapel, gate, altar) cast moon shadows, on a 1024 shadow map.
* `ghoulVisuals.ts`, `warden.ts`, `altarTrap.ts`, `intro.ts`, `sky.ts`, `groundMist.ts`, `spectres.ts`, `postprocessing.ts`.

## 5. Folder structure
```text
src/
  config/   constants.ts, spells.ts                (shared contracts)
  input/    events.ts, keyboardFallback.ts, vision/, voice/, calibration/   (Senses)
  game/     world, player, ghoulAI, fearSystem, bossFight, stateMachine    (World)
  render/   scene, layout, route, chunks, light pool, creatures, boss, sky, mist, intro, post
  ui/       titleScreen, calibrationScreen, hud, monologue, menus, movementKeys
  audio/    sfx.ts, stateSounds.ts
  dev/      lineup.ts (dev-only creature line-up)
tests/      vitest + fast-check
scripts/    build-assets.mjs, copy-mediapipe-wasm.mjs
public/     assets/models/*.glb + CREDITS.md, models/face_landmarker.task
docs/       PROGRESS, DECISIONS, HANDOVER, KIRO_LOG, PERFORMANCE_AUDIT, media/
.kiro/      steering, specs, hooks, MCP settings
```

## 6. Performance
* **Target:** 60 FPS on a mid-range laptop.
* **Done:** see [docs/PERFORMANCE_AUDIT.md](docs/PERFORMANCE_AUDIT.md) for the measurements.
  * Chunk culling.
  * The 6-light pool.
  * Opt-in shadows.
  * Vision throttled to 20 Hz.
* **Remaining:** instancing or merging repeated props.
