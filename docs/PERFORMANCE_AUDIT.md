# Performance audit

**Date:** 2026-12-01 · **Author:** Abdullah (Senses lane) · **For:** Samia (World lane) and the team

The game runs at about **8–12 FPS** on a laptop with Intel integrated graphics. The audit was read-only; the only change since is item 1 (Senses lane), and it did not improve the frame rate (see [Item 1 result](#item-1-result)).

## Summary

- The game is **CPU-bound**: the main thread is 94–98 % busy. It is not limited by pixels or triangles.
- The two biggest costs are **vision detection** (~45 ms per frame) and **draw calls** (~1,770 per frame, about half of them from the shadow pass).
- Lowering the render resolution, hiding 500k+ triangles of props, or hiding the ground mist made no measurable difference, which rules out GPU fill rate and triangle count as the current bottleneck.

## How it was measured

- Machine: the development laptop, `ANGLE (Intel, Intel(R) Graphics (0x0000A7AC) Direct3D11)`, canvas 1920×842 (1536×674 CSS × device pixel ratio 1.25).
- Browser: Playwright's Chromium against `npm run dev` on localhost:5173, using the game's own renderer via the dev-only `window.__scene` hook. No source files were changed for the measurements; toggles were made at runtime in the browser and reverted.
- FPS counted with `requestAnimationFrame` over 3–5 s windows after a warm-up; draw calls counted by wrapping the WebGL draw functions; main-thread busy time from `longtask` entries.
- Vision ran with the browser's fake camera (no face in view). With a real face the detection cost may be somewhat higher.
- Readings vary by about ±2 FPS between windows, so comparisons were run as alternating before/after pairs.

## Measurements

| Metric | Value |
|---|---|
| FPS (vision on) | 8–12 |
| FPS (vision stopped) | ~17–21 |
| Main thread busy | 94–98 % |
| Draw calls per frame | ~1,770 (≈ 926 main pass + ≈ 840 shadow pass) |
| Scene objects / visible meshes | 2,160 / 892 |
| `InstancedMesh` count | 0 |
| Visible triangles | ~2.2 M (2.1 M of them cast shadows) |
| Meshes casting shadows | 868 |
| Point lights | 18 (1 directional light casts shadows) |
| Shader programs / materials | 109 / 91 |
| Unique textures | 150 (121 at 1024², 28 at 512², none compressed) |

Time per frame (typical, vision on):

| Where the time goes | ms per frame |
|---|---|
| Vision detection (MediaPipe on the main thread) | ~45 |
| Three.js rendering | ~40 |
| … of which the moon's shadow pass | ~11 |
| … of which matrix updates for 2,160 objects | ~4 |
| Game logic, HUD and everything else | ~3 |

Toggle experiments (runtime only):

| Change | Result |
|---|---|
| Stop vision | ~11 → ~17–21 FPS |
| Moon shadow pass off | ~10 → ~14 FPS; draw calls 1,770 → 926 |
| 18 → 7 point lights | ~12 → ~15 FPS (noisy) |
| Pixel ratio 1.25 → 1.0 or 0.75 | no measurable change |
| Hide 25 pumpkins (517k tris) or 46 trees (569k tris) | no measurable change |
| Hide the 6 ground-mist sheets | no measurable change |

## Findings, ranked by measured cost

### 1. Vision detection competes with rendering — Senses lane (Abdullah)

- [visionAdapter.ts](../src/input/vision/visionAdapter.ts) calls `detectForVideo()` synchronously on the main thread, at most once per animation frame, using its own WebGL context on the same integrated GPU. Cost: ~45 ms per rendered frame; stopping vision roughly doubles the frame rate.
- Startup stalls frames for up to ~2.5 s while MediaPipe initialises.
- **Fix:** move MediaPipe into a Web Worker so detection no longer blocks rendering. A rate cap and smaller camera frames were tried first; see [Item 1 result](#item-1-result).

### 2. Shadow pass draws almost the whole scene twice — World lane (Samia)

- [models.ts:140](../src/render/models.ts#L140) sets `castShadow = true` on every loaded mesh, so 868 meshes (2.1 M triangles) cast shadows, including pumpkins, skulls, fences and candles.
- The moon's 2048² shadow map covers 64 × 64 m and re-renders every frame ([graveyardScene.ts:97-104](../src/render/graveyardScene.ts#L97-L104)). Other casters: [ghoulVisuals.ts:298](../src/render/ghoulVisuals.ts#L298), [intro.ts:187](../src/render/intro.ts#L187).
- Measured: ~840 draw calls and ~11 ms per frame; turning the pass off gave about +40 %.
- **Fix:** make shadow casting opt-in for large or near objects (chapel, statues, trees, creatures). Optionally set `renderer.shadowMap.autoUpdate = false` and refresh after the layout loads (moving creatures would then not update their shadows). 1024² is probably enough at this fog density.
- **Expected:** most of the ~11 ms, about +30–40 %.

### 3. No instancing: ~900 draw calls in the main pass — World lane (Samia)

- 892 visible meshes and no `InstancedMesh` or merged geometry; each placement clones a prop: graves grid [graveyardLayout.ts:289-290](../src/render/graveyardLayout.ts#L289-L290), fences [graveyardLayout.ts:422-464](../src/render/graveyardLayout.ts#L422-L464), trees [graveyardLayout.ts:493-498](../src/render/graveyardLayout.ts#L493-L498), lamps [graveyardLayout.ts:518](../src/render/graveyardLayout.ts#L518), pumpkins [graveyardLayout.ts:650-692](../src/render/graveyardLayout.ts#L650-L692). The 5 lamp posts alone are 105 meshes.
- Matrix updates for 2,160 objects cost ~4 ms per frame.
- **Fix:** `InstancedMesh` per geometry/material for repeated static props, or `BufferGeometryUtils.mergeGeometries` per material for static scenery; set `matrixAutoUpdate = false` on static props (very low risk on its own).
- **Expected:** main-pass draw calls from ~900 to ~100–200, roughly halving render time.

### 4. 18 point lights — World lane (Samia)

- Lantern and chapel glow ([graveyardScene.ts:112-119](../src/render/graveyardScene.ts#L112-L119)), 4 lamps ([graveyardLayout.ts:525](../src/render/graveyardLayout.ts#L525)), 6 pumpkin glows ([graveyardLayout.ts:672](../src/render/graveyardLayout.ts#L672)), 4 wisps ([graveyardLayout.ts:581](../src/render/graveyardLayout.ts#L581)), altar blood light ([graveyardLayout.ts:551](../src/render/graveyardLayout.ts#L551)), crypt under-light ([graveyardLayout.ts:235](../src/render/graveyardLayout.ts#L235)).
- Three.js shades every light for every lit pixel and uploads all of them per material per frame. 18 → 7 measured about +15–25 % (noisy).
- **Fix:** keep ~6–8 real lights; fake small glows (pumpkins, wisps) with emissive materials and the existing HDR bloom. Avoid toggling light visibility at runtime (it recompiles shaders).
- **Expected:** moderate now, larger once the CPU fixes make the GPU the limit.

### 5. Textures use ~0.7 GB of GPU memory — World lane (Samia)

- 150 unique textures, uncompressed. The GLBs are small on disk (23 MB total, meshopt) but images decompress to full size on the GPU, which shares memory on this laptop.
- **Fix:** KTX2/Basis compression in `assets:build` (`@gltf-transform` is already a dependency).
- **Expected:** ~6–8× less texture memory and faster loading; little effect on today's frame rate.

### 6. Heavy models (costly mainly through the shadow pass today) — World lane (Samia)

- Pumpkins: 25 × 21k triangles for a 0.42 m prop. Trees: 46 × 12k. Statues: 7 × ~30k. Ghosts: 4 × ~29k.
- **Fix:** simplify in `assets:build` (pumpkin to ~1–2k, tree to ~3–4k).
- **Expected:** little now; matters after items 2 and 3.

### 7. Post-processing — World lane (Samia), not a bottleneck today

- Half-float buffers, two effect passes and mipmap bloom. The outline effect is hidden with opacity 0 but still renders its selection passes whenever a ghoul is selected ([postprocessing.ts:63-71](../src/render/postprocessing.ts#L63-L71), [postprocessing.ts:88](../src/render/postprocessing.ts#L88), [postprocessing.ts:127](../src/render/postprocessing.ts#L127)).
- **Fix:** give the outline its own pass and toggle `pass.enabled`. Small gain, mainly during Grave Sight.

### Fine as they are

- Renderer: pixel ratio capped at 1.5 ([graveyardScene.ts:67](../src/render/graveyardScene.ts#L67)), MSAA off, plain PCF shadows, one shadow-casting light.
- `FogExp2` is cheap.
- Ground mist: 6 transparent 68 m sheets ([groundMist.ts:18-57](../src/render/groundMist.ts#L18-L57)); hiding them gave no gain.
- Per-frame JavaScript outside rendering and vision: ~3 ms (immutable game-state copies in [ghoulAI.ts](../src/game/ghoulAI.ts) and [stateMachine.ts](../src/game/stateMachine.ts)); the HUD only writes when values change.

## Top 5: biggest speed-up for the least risk

| # | Change | Lane | Risk | Expected |
|---|---|---|---|---|
| 1 | Vision: rate cap + 640×480 camera; then a Web Worker | Senses (Abdullah) | Low (cap) / medium (worker) | Cap: none measured at today's FPS (see below). Worker: up to ~2× FPS |
| 2 | Opt-in shadow casting for big objects ([models.ts:140](../src/render/models.ts#L140)), optionally a static shadow map | World (Samia) | Low | +30–40 % |
| 3 | `matrixAutoUpdate = false` on static layout props | World (Samia) | Very low | ~+5 % |
| 4 | 18 → ~7 point lights; small glows as emissive + bloom | World (Samia) | Low (visual only) | +10–20 % |
| 5 | Instance or merge repeated static props | World (Samia) | Medium | Largest structural win; ~900 → ~150 draw calls |

Items 2–4 together should take this laptop from ~11 FPS to roughly 20–30; item 5 is what gets it to a smooth 40+.

## Item 1 result

Change: detection interval 33 ms → 50 ms (`DETECTION_INTERVAL_MS`), and the camera requested at `{ width: { ideal: 640 }, height: { ideal: 480 } }` instead of `{ video: true }` (which gave 1280×720). Measured with the same method, alternating before/after runs (each run confirmed which version was loaded):

| Run | Detection | FPS (5 s windows) | Average |
|---|---|---|---|
| A1 before | 33 ms, 1280×720 | 12.6, 12.8 | 12.7 |
| B1 after | 50 ms, 640×480 | 10.4, 8.1 | 9.3 |
| A2 before | 33 ms, 1280×720 | 10.5, 11.5, 10.3 | 10.8 |
| B2 after | 50 ms, 640×480 | 11.1, 11.0, 10.0 | 10.7 |
| Vision stopped | — | 20.9, 20.3 | 20.6 |

**No measurable improvement** (≈ 11.5 FPS before, ≈ 10.1 after, within noise). Reasons:

- Detection runs at most once per animation frame. At ~11 FPS a frame lasts ~90 ms, longer than both 33 and 50 ms, so detection ran once per frame either way. The cap only starts skipping frames above 20 FPS, i.e. after the World-lane fixes.
- MediaPipe downscales every frame internally before inference, so the camera resolution barely changes the per-call cost.

The change is kept because it is harmless and will save detection work once FPS rises above 20; the real fix for the vision cost is the Web Worker (next Senses-lane task).

Blink sampling: at 50 ms, any closure of at least 100 ms (2 × the interval) is guaranteed ≥ 2 samples and is always detected; a closure of exactly `BLINK_MIN_MS` (60 ms) can get only 1 sample and may be missed (the old 33 ms rate had the same limit; it was guaranteed only from 66 ms). Natural blinks are ~100–400 ms. At today's ~11 FPS the real sampling interval is ~90 ms, so only blinks of ~180 ms or longer are guaranteed 2 samples; the worker would remove that dependence on render FPS. Covered by `tests/detectionRate.test.ts`.

## Web Worker result

Change: FaceLandmarker now runs in a Web Worker (`visionWorker.ts`). Each cycle the main thread transfers the current video frame (`createImageBitmap`, ~0 ms) and gets back only `faceFound`, the averaged blink score and the matrix; the reducer, calibration, yaw and all emits stay on the main thread. A busy worker means the cycle is skipped, never queued. If the worker can't start or crashes, detection falls back to the main thread automatically (verified: when the worker's WASM import failed during development, vision switched to main-thread detection by itself).

Delegate inside the worker (steady state, no face in view):

| Worker delegate | `detectForVideo` time in worker | Round trip |
|---|---|---|
| GPU | ~140 ms | ~160 ms |
| CPU (XNNPACK) | ~78–86 ms | ~110 ms |

On this integrated GPU the GPU delegate queues behind the game's rendering, so the worker defaults to CPU (`?visionDelegate=GPU` to compare).

Alternating runs, same build (`?visionWorker=0` forces the main-thread path), same method as above:

| Run | Detector | FPS (5 s windows) | Detections/s | Other JS (ms/frame) |
|---|---|---|---|---|
| A1 | main thread | 11.2, 9.9, 7.7 | 11.0, 9.7, 7.5 | 48–83 |
| B1 | worker (CPU) | 15.8, 15.2, 17.1 | 8.2, 7.6, 8.6 | 9–14 |
| A2 | main thread | 12.9, 15.4, 14.1 | 12.1, 15.0, 13.5 | 35–43 |
| B2 | worker (CPU) | 15.3, 16.5, 16.8 | 8.2, 8.3, 8.5 | 9–10 |
| Vision stopped | — | 18.6, 17.4 | — | 4–9 |

- **Frame rate:** ≈ 11.9 FPS (main thread) → ≈ 16.1 FPS (worker), about **+35 %**, within ~10 % of running without vision. Main-thread JavaScript outside rendering drops from ~35–83 ms to ~9–14 ms per frame.
- **Detection rate:** ≈ 11.5/s → ≈ 8.2/s. On the main thread the rate follows the frame rate (7.5/s when the game dipped to 7.7 FPS); in the worker it is steady at ~110–125 ms spacing regardless of rendering. With spacing ≥ `BLINK_MIN_MS`, one sample inside a closure is enough, so in the worker any blink of ≳ 120 ms is always detected (main thread at ~11 FPS: ≳ 90 ms, but worse whenever FPS drops). Covered by `tests/detectionRate.test.ts`.
- **Startup:** vision was ready in ~6 s instead of ~14 s on the sensors page, and the multi-second frame stalls during MediaPipe initialisation moved off the main thread.
- Production build checked with `vite preview`: worker chunk emitted, worker ready (CPU delegate, module worker), detections arriving.
