---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/game/**", "src/input/vision/**"]
---

# Performance Budget

## Hard Limits
- Render loop: 60 FPS — 16.6ms max per frame
- Never allocate objects inside `requestAnimationFrame` — reuse scratch vectors and objects
- One shadow-casting light maximum (the lantern PointLight)
- Dispose: call `.dispose()` on geometry, material, and texture when an entity is removed

## Target: instancing (not yet met)
- Repeated static props (tombstones, trees, fences, pumpkins, lamps) should be `InstancedMesh` or merged geometry per material, not one cloned mesh per placement.
- Today the scene has no `InstancedMesh` and draws ~900 meshes in the main pass (see `docs/PERFORMANCE_AUDIT.md`, finding 3). New repeated props should be instanced from the start; convert existing ones as part of performance work.
- Set `matrixAutoUpdate = false` on static props.
- Make shadow casting opt-in for large or near objects, not every loaded mesh.
- Keep real point lights to about 6–8 (`lightPool.ts`); fake small glows with emissive materials and bloom.

## Three.js Specifics
- Use `THREE.MathUtils.lerp` / `damp` — never write custom interpolation
- Game time is `Date.now()` by design: blink, spell and boss timestamps from the event bus and `GameState` are all `Date.now()`-based, and `main.ts` passes `Date.now()` to `tickState`. Keep that one clock for game logic. Use the frame delta (capped at 100 ms, as in `main.ts`) for movement and animation, and never mix `performance.now()` into game timestamps.
- Reuse a single scratch `THREE.Vector3` per module for temporary calculations
