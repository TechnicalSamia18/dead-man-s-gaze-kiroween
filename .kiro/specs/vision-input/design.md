# Vision Input — Design
**Lane:** Senses (`src/input/vision/`, `src/input/calibration/`, `tests/`)

---

## Module Map

```
src/input/vision/
  blinkReducer.ts       Pure reducer — zero external imports
  blinkScore.ts         Pure — averages eyeBlinkLeft/Right (shared by worker and main thread)
  visionAdapter.ts      Owns camera, detector choice and every eventBus.emit() for vision events
  visionWorker.ts       Web Worker: runs FaceLandmarker off the main thread (CPU delegate by default)
  visionWorkerProtocol.ts  Message types between visionAdapter and visionWorker (types only)
  headYaw.ts            Yaw extraction + low-pass filter, called by visionAdapter
  recorder.ts           Dev-only recording buffer (tree-shaken in prod)

src/input/calibration/
  calibration.ts        Orchestrates the ~6 s calibration routine

src/main.ts             ← shared file; the World lane wires the senses (Task 6)

scripts/copy-mediapipe-wasm.mjs   Copies MediaPipe's WASM into public/mediapipe/wasm (npm run copy-wasm,
                                  run by predev/prebuild; output is gitignored)
```

MediaPipe's WASM runtime is served locally from `/mediapipe/wasm`
(`FilesetResolver.forVisionTasks('/mediapipe/wasm')`). Nothing loads from a CDN.

---

## BlinkState (pure reducer)

```typescript
// Defined in blinkReducer.ts — the only place these values live.
// Not in constants.ts (which has no blendshape-score entries).
export const DEFAULT_CLOSE_THRESHOLD = 0.5;
export const DEFAULT_OPEN_THRESHOLD  = 0.25;  // = DEFAULT_CLOSE_THRESHOLD * 0.5

type ClosurePhase =
  | { tag: 'OPEN' }
  | { tag: 'CLOSING'; startMs: number }
  | { tag: 'LONG_CLOSE_ACTIVE'; startMs: number }   // LONG_CLOSE active:true already emitted
  | { tag: 'REOPENING' };                            // between active:false and full open

interface BlinkState {
  phase:          ClosurePhase;
  closeThreshold: number;        // DEFAULT_CLOSE_THRESHOLD until CALIBRATION_DONE
  openThreshold:  number;        // DEFAULT_OPEN_THRESHOLD until CALIBRATION_DONE
  lastBlinkMs:    number | null; // timestamp of most recent BLINK, for double-blink window
}
```

The reducer returns `{ state: BlinkState; events: GameEvent[] }`. The adapter
calls `events.forEach(e => eventBus.emit(e))` after each reducer call.

### State transitions

```
OPEN
  score ≥ closeThreshold  →  CLOSING { startMs: now }

CLOSING
  score <  openThreshold  →  OPEN  + maybe emit BLINK / DOUBLE_BLINK
  elapsed ≥ LONG_CLOSE_THRESHOLD_MS  →  LONG_CLOSE_ACTIVE + emit LONG_CLOSE{active:true}

LONG_CLOSE_ACTIVE
  score <  openThreshold  →  OPEN  + emit LONG_CLOSE{active:false}
  (no BLINK emitted — same closure)

REOPENING   (unused in current design; reserved for future gaze-open debounce)
```

---

## Head Yaw

FaceLandmarker returns a 4×4 `facialTransformationMatrixes` row-major matrix.
Yaw (rotation about Y) is extracted as `Math.atan2(m[8], m[10])` (column-major
OpenGL convention used by MediaPipe).

**Sign convention:** `HEAD_YAW.angleRad` is positive when the player turns their
head to their own right, the same as the player's heading in `src/game/player.ts`.
MediaPipe's `atan2(m[8], m[10])` has the opposite sign for an unmirrored webcam,
so `extractYaw` negates it. (Found in a live test: before the negation, turning the
head left turned the view right.)

Low-pass filter: `smoothedYaw = α * rawYaw + (1 - α) * smoothedYaw` where
`α = 0.25` (configurable via `constants.ts` once agreed with Person B).

Clamped to `[HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD]` before emitting.

---

## Calibration Protocol

```
Phase 1 (0–3 s):   "Keep your eyes open and look at the screen"
  (3 s, not 2 s: the worker delivers ~8 detections/s, and at least 10 open samples are needed)
  → collect open-eye scores, compute mean (openMean) and stddev

Phase 2 (3–6 s):   "Blink naturally a few times"
  → detect closures relative to the open baseline: a closure starts when score > openMean + MIN_CALIBRATION_SEPARATION
    and ends when it falls back below that level; record each closure's peak, compute mean (closedMean).
    Needs at least 2 peaks (3 blinks are requested). Not the default 0.5: blinks peaking ~0.5 would be missed.

Phase 3 (at 6 s):  Compute thresholds
  blinkThreshold = (openMean + closedMean) / 2
  noiseFloor     = openMean
  openThreshold  = noiseFloor + (blinkThreshold - noiseFloor) * 0.4
  emit CALIBRATION_DONE { blinkThreshold, noiseFloor }
```

Default fallback (insufficient data): `closeThreshold = DEFAULT_CLOSE_THRESHOLD`, `openThreshold = DEFAULT_OPEN_THRESHOLD` (both from `blinkReducer.ts`).

---

## Detection Loop

### Data flow (worker, default)

```
main thread (visionAdapter.ts)                         worker (visionWorker.ts)
  rAF loop, ≥ DETECTION_INTERVAL_MS (50 ms, ≤ 20 Hz) apart
  worker busy? → skip this cycle (never queue)
  createImageBitmap(video) ──transfer──────────────►  detectForVideo(bitmap, t)   ~80 ms on CPU
                                                       averageBlinkScore(blendshapes)
  processDetection(t, faceFound, score, matrix) ◄────  { faceFound, score, matrix, workMs }
    no-face timer · onCalibrationSample · recorder
    blinkReducer → eventBus.emit · handleYaw → HEAD_YAW
  send next frame as soon as the result arrives (still ≥ 50 ms apart)
```

The worker posts back only `faceFound`, the averaged blink score and the 4×4
matrix, never the frame. Everything stateful (reducer, calibration, yaw
smoothing, no-face timer) and every emit stays on the main thread, so the event
contract is unchanged. Startup: the adapter creates the worker and waits for
`ready` (30 s timeout). If the worker can't be created, reports `init-error`,
times out, or crashes later, the adapter falls back to the main-thread detector
below automatically. MediaPipe's glue loads in the worker via a `self.import`
hook, because the Vite dev server rewrites plain dynamic imports with `?import`,
which it refuses for files in `/public`. `?visionWorker=0` forces the
main-thread path, and `?visionDelegate=GPU` switches the worker's delegate
(dev/measurement switches).

In practice the worker round trip (~110 ms) sets the pace, giving about 8
detections per second at steady spacing, independent of the render frame rate.
Any closure at least as long as that spacing is always detected, so blinks
shorter than ~120 ms can be missed.

The worker uses the CPU delegate by default: on the target laptop's integrated
GPU the GPU delegate queued behind the game's rendering (~140 ms per detection
in the worker vs ~78 ms on CPU).

### Main-thread fallback

Used only when the worker fails. The same ≥ `DETECTION_INTERVAL_MS` (50 ms)
spacing applies, and detection runs at most once per rendered frame.

```
visionAdapter.ts:

async function detectionLoop(video: HTMLVideoElement): void {
  const result = faceLandmarker.detectForVideo(video, performance.now());
  if (result.faceBlendshapes.length === 0) {
    handleNoFace();
  } else {
    const score = avgBlink(result.faceBlendshapes[0]);
    const { state: next, events } = blinkReducer(state, score, performance.now());
    state = next;
    events.forEach(e => eventBus.emit(e));
    handleYaw(result.facialTransformationMatrixes[0]);
    noFaceTimer = null;
  }
  if (running) setTimeout(() => requestAnimationFrame(() => detectionLoop(video)), 0);
}
```

The inner `setTimeout(..., 0)` yields to the render frame before scheduling the
next detection, keeping the 60 fps budget intact.

---

## File Boundaries

| File | May import | Must NOT import |
|---|---|---|
| `blinkReducer.ts` | `src/config/constants.ts`, `src/input/events.ts` (types only) | DOM, MediaPipe, Three.js, eventBus instance |
| `headYaw.ts` | `src/config/constants.ts` | MediaPipe types beyond the matrix type |
| `blinkScore.ts` | Nothing | DOM, MediaPipe, eventBus |
| `visionWorker.ts` | `@mediapipe/tasks-vision`, `blinkScore.ts`, protocol types | DOM, eventBus, game code (runs in a worker) |
| `visionAdapter.ts` | All of the above + `eventBus` instance | Three.js, game logic |
| `calibration.ts` | `eventBus`, `blinkReducer.ts` defaults (not `visionAdapter.ts`: the adapter registers a threshold handler) | Three.js, game logic |
| `recorder.ts` | Nothing beyond `import.meta.env` guard | Anything (tree-shaken) |

---

## Constants Used (read-only from `src/config/constants.ts`)

| Constant | Used in |
|---|---|
| `BLINK_MIN_MS` | blinkReducer — ignore short closures |
| `BLINK_MAX_MS` | blinkReducer — BLINK vs LONG_CLOSE boundary |
| `DOUBLE_BLINK_WINDOW_MS` | blinkReducer — double-blink detection |
| `LONG_CLOSE_THRESHOLD_MS` | blinkReducer — when to emit LONG_CLOSE active:true |
| `HEAD_YAW_MIN_RAD` | headYaw — clamp |
| `HEAD_YAW_MAX_RAD` | headYaw — clamp |

No value from this list may be re-declared or overridden in the Senses lane.
