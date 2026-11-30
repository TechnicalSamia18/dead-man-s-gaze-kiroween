---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/game/**", "src/input/vision/**"]
---

# Performance Budget

## Hard Limits
- Render loop: 60 FPS — 16.6ms max per frame
- Never allocate objects inside `requestAnimationFrame` — reuse scratch vectors and objects
- One shadow-casting light maximum (the lantern PointLight)
- Tombstones and trees: `InstancedMesh` only — never individual meshes per object
- Dispose: call `.dispose()` on geometry, material, and texture when an entity is removed

## Three.js Specifics
- Use `THREE.MathUtils.lerp` / `damp` — never write custom interpolation
- Use `THREE.Clock` for delta time — never `Date.now()` inside the loop
- Reuse a single scratch `THREE.Vector3` per module for temporary calculations
