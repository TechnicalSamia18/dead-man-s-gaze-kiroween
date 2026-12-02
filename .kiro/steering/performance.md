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
- Point lights go through the light pool (`src/render/lightPool.ts`, 6 real lights) — never add a `PointLight` per lamp/candle
- World props go into chunks (`src/render/worldChunks.ts`, 32 m, shown within 80 m) — never add hundreds of props straight to the scene
- Repeated props share geometry and materials (clones); instancing/merging is the next step
- Dispose: call `.dispose()` on geometry, material, and texture when an entity is removed
- Vision detection runs at 20 Hz on a 640×480 stream and never blocks the render loop

## Three.js Specifics
- Use `THREE.MathUtils.lerp` / `damp` — never write custom interpolation
- Use `THREE.Clock` for delta time — never `Date.now()` inside the loop
- Reuse a single scratch `THREE.Vector3` per module for temporary calculations
