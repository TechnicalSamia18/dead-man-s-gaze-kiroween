---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/game/**", "src/input/vision/**"]
---

# Performance Budget

## Hard Limits
- Render loop: 60 FPS target — 16.6ms per frame
- Never allocate objects inside `requestAnimationFrame` — reuse scratch vectors and objects
- One shadow-casting light: the moon (`DirectionalLight`, 1024 shadow map, follows the player)
- Only big silhouettes cast shadows (creatures, trees, statues, chapel, gate, altar) — see `CASTS_SHADOW` in `src/render/models.ts`. Small props only receive
- Point lights go through the light pool (`src/render/lightPool.ts`, 6 real lights) — never add a `PointLight` per lamp/candle; fake small glows with emissive materials and bloom
- World props go into chunks (`src/render/worldChunks.ts`, 32 m, shown within 80 m) — never add hundreds of props straight to the scene
- Dispose: call `.dispose()` on geometry, material, and texture when an entity is removed
- Vision detection runs at 20 Hz on a 640×480 stream, in a Web Worker where available, and never blocks the render loop

## Target: instancing (not yet met)
- Repeated static props (tombstones, trees, fences, pumpkins, lamps) should be `InstancedMesh` or merged geometry per material, not one cloned mesh per placement.
- Today the scene has no `InstancedMesh` and draws ~900 meshes in the main pass (see `docs/PERFORMANCE_AUDIT.md`, finding 3). New repeated props should be instanced from the start; convert existing ones as part of performance work.
- Set `matrixAutoUpdate = false` on static props.

## Three.js Specifics
- Use `THREE.MathUtils.lerp` / `damp` — never write custom interpolation
- Game time is `Date.now()` by design: blink, spell and boss timestamps from the event bus and `GameState` are all `Date.now()`-based, and `main.ts` passes `Date.now()` to `tickState`. Keep that one clock for game logic. Use the frame delta (capped at 100 ms, as in `main.ts`) for movement and animation, and never mix `performance.now()` into game timestamps.
- Reuse a single scratch `THREE.Vector3` per module for temporary calculations
