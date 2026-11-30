# Vision Input — Tasks

**Lane:** Senses only. Do not edit `src/game/`, `src/render/`, `src/audio/`, or `src/ui/`.
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`.
**Every task ends with `npm run typecheck` and `npm test` both passing.**

---

## Task 1 — Pure Blink Reducer + Property Tests

**Files to create:**
- `src/input/vision/blinkReducer.ts`
- `tests/blinkReducer.test.ts`

### Implementation

Create `src/input/vision/blinkReducer.ts` with:

```typescript
// ZERO imports from DOM, MediaPipe, Three.js, or eventBus.
// Only these two read-only contracts are allowed:
import type { BlinkEvent, DoubleBinkEvent, LongCloseEvent, GameEvent } from '../events';
import {
  BLINK_MIN_MS,
  BLINK_MAX_MS,
  DOUBLE_BLINK_WINDOW_MS,
  LONG_CLOSE_THRESHOLD_MS,
} from '../../config/constants';

// Default blendshape-score thresholds — not in constants.ts, which has no such values.
// These are the only place these numbers live; calibration replaces them at runtime.
export const DEFAULT_CLOSE_THRESHOLD = 0.5;
export const DEFAULT_OPEN_THRESHOLD  = 0.25;
```

Define `BlinkState` and the `ClosurePhase` discriminated union exactly as in `design.md`.

Export:
```typescript
export const DEFAULT_CLOSE_THRESHOLD: number;
export const DEFAULT_OPEN_THRESHOLD: number;
export function makeInitialState(closeThreshold?: number, openThreshold?: number): BlinkState;
export function blinkReducer(
  state: BlinkState,
  score: number,
  timestamp: number,
): { state: BlinkState; events: GameEvent[] };
```

`makeInitialState()` with no arguments initialises thresholds to `DEFAULT_CLOSE_THRESHOLD` and `DEFAULT_OPEN_THRESHOLD`. Passing explicit values (from calibration) overrides them.

Rules encoded in the reducer (all derived from requirements, all using imported constants):
- Transition `OPEN → CLOSING` when `score >= state.closeThreshold`.
- In `CLOSING`: if elapsed >= `LONG_CLOSE_THRESHOLD_MS`, transition to `LONG_CLOSE_ACTIVE` and push `LONG_CLOSE { active: true, durationMs: LONG_CLOSE_THRESHOLD_MS }`.
- In `CLOSING`: if `score < state.openThreshold`, closure ended.
  - elapsed < `BLINK_MIN_MS` → emit nothing, return to `OPEN`.
  - `BLINK_MIN_MS` ≤ elapsed < `BLINK_MAX_MS` → emit `BLINK { durationMs, timestamp }`. If `lastBlinkMs` is not null and `(timestamp - lastBlinkMs) <= DOUBLE_BLINK_WINDOW_MS`, also emit `DOUBLE_BLINK { timestamp }`. Update `lastBlinkMs`.
  - elapsed >= `BLINK_MAX_MS` (closure ended without reaching `LONG_CLOSE_THRESHOLD_MS`) → treat as noise; emit nothing.
  - Return to `OPEN`.
- In `LONG_CLOSE_ACTIVE`: if `score < state.openThreshold`, emit `LONG_CLOSE { active: false, durationMs }`, return to `OPEN`. Never emit `BLINK` from this branch.

### Tests (`tests/blinkReducer.test.ts`)

#### Unit tests (Vitest)

Cover these threshold boundary cases:
- A closure of exactly `BLINK_MIN_MS - 1` ms emits nothing.
- A closure of exactly `BLINK_MIN_MS` ms emits one `BLINK`.
- A closure of exactly `BLINK_MAX_MS - 1` ms emits one `BLINK`.
- A closure of exactly `LONG_CLOSE_THRESHOLD_MS` ms emits `LONG_CLOSE { active: true }` mid-closure and `LONG_CLOSE { active: false }` on open — never a `BLINK`.
- Two `BLINK`s within `DOUBLE_BLINK_WINDOW_MS` produce **two `BLINK` events followed by one `DOUBLE_BLINK`** — in that order, all three in the output.
- Two `BLINK`s separated by `DOUBLE_BLINK_WINDOW_MS + 1` ms produce two `BLINK` events and no `DOUBLE_BLINK`.
- `makeInitialState()` (no arguments) sets `closeThreshold` to `DEFAULT_CLOSE_THRESHOLD` and `openThreshold` to `DEFAULT_OPEN_THRESHOLD`.

#### Property-based tests (fast-check)

Each property drives the reducer with an arbitrary score sequence and asserts an invariant:

1. **No BLINK without a preceding close.**
   For any sequence, every `BLINK` event in the output is preceded by at least one frame where `score >= closeThreshold`.

2. **No events for sub-minimum closures.**
   Any closure whose total duration is less than `BLINK_MIN_MS` produces no emitted events.

3. **BLINK and LONG_CLOSE are mutually exclusive per closure.**
   For any score sequence, no closure produces both a `BLINK` and a `LONG_CLOSE` pair.

4. **LONG_CLOSE active:true is always followed by exactly one active:false.**
   Collecting all `LONG_CLOSE` events in order, they always alternate `true → false → true → false …` with no two consecutive `true`s and no `false` before the first `true`.

5. **DOUBLE_BLINK only within window, and always preceded by two BLINKs.**
   Every `DOUBLE_BLINK` event in the output is immediately preceded (in that same output array) by a `BLINK` event, and there is a prior `BLINK` whose timestamp is within `DOUBLE_BLINK_WINDOW_MS` of the second one. The event order for a qualifying pair is always: `BLINK`, …, `BLINK`, `DOUBLE_BLINK`.

**Completion check:** `npm run typecheck && npm test` both pass. No test may import from MediaPipe, DOM globals, or Three.js.

---

## Task 2 — MediaPipe Adapter

**Files to create:**
- `src/input/vision/visionAdapter.ts`

**Files to read (not modify):**
- `src/input/events.ts`
- `src/config/constants.ts`

### Implementation

`visionAdapter.ts` owns the camera, the FaceLandmarker instance, and all calls to `eventBus.emit()` for vision events. It imports `blinkReducer` and delegates all classification logic to it.

Export:
```typescript
export async function startVision(): Promise<void>;
export function stopVision(): void;
```

Responsibilities (each maps to a requirement):

**REQ-01 — Model load:**
Load `FaceLandmarker` from `/models/face_landmarker.task` using `@mediapipe/tasks-vision`. Use `FilesetResolver.forVisionTasks` with the CDN WASM path. Set `runningMode: 'VIDEO'`, `numFaces: 1`, and request GPU delegate with automatic CPU fallback. On any error, call `eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: err.message })` and return early.

**REQ-02 — Camera:**
Call `navigator.mediaDevices.getUserMedia({ video: true })`. On rejection, emit `SENSOR_LOST` and return. Store the stream so `stopVision()` can stop all tracks.

**REQ-03 / REQ-10 — Detection loop:**
Schedule detection via `requestAnimationFrame` backed by a 33 ms minimum interval so it fires ≤30 times per second. Call `faceLandmarker.detectForVideo(videoEl, timestamp)`. Do not `await` inside the render-critical path.

**REQ-03 — Score extraction:**
Average `faceBlendshapes[0].categories` for the `eyeBlinkLeft` and `eyeBlinkRight` entries. Feed result into `blinkReducer`. Emit all returned events.

**REQ-07 — Head yaw:**
Call `extractYaw(result.facialTransformationMatrixes[0])` from `headYaw.ts` (Task 4 stub returns 0 until Task 4 is done). Emit `HEAD_YAW`.

**REQ-08 — No-face timeout:**
Track time since last successful face detection. After 1000 ms with no face, emit `SENSOR_LOST { sensor: 'camera', reason: 'No face detected for 1 s' }`. Reset when face returns; do not re-emit until another 1 s gap passes.

**Completion check:** `npm run typecheck && npm test` both pass. Adapter compiles cleanly. (Full browser test deferred to Task 6 integration.)

---

## Task 3 — Calibration

**Files to create:**
- `src/input/calibration/calibration.ts`

### Implementation

Export:
```typescript
export async function startCalibration(): Promise<void>;
```

The function runs the ~5 s calibration protocol described in `design.md`:
- Phase 1 (0–2 s): collect open-eye scores from `visionAdapter`'s detection loop via a callback hook; compute `openMean`.
- Phase 2 (2–4 s): detect provisional closures (score ≥ 0.5), collect their peak scores; compute `closedMean`.
- Phase 3 (4–5 s): compute thresholds and call `visionAdapter.setThresholds(closeThreshold, openThreshold)` (add this export to `visionAdapter.ts`).
- Emit `CALIBRATION_DONE { blinkThreshold, noiseFloor }` on `eventBus`.
- If fewer than 10 open readings or 5 closed readings, fall back to `DEFAULT_CLOSE_THRESHOLD` and `DEFAULT_OPEN_THRESHOLD` exported from `blinkReducer.ts`. Do not define or hard-code these values in `calibration.ts`.

Expose a callback registration so `visionAdapter` can push scores during calibration without coupling to `calibration.ts` directly:
```typescript
export function onCalibrationSample(score: number): void; // called by visionAdapter each frame
```

**Completion check:** `npm run typecheck && npm test` both pass.

---

## Task 4 — Head Yaw Module

**Files to create:**
- `src/input/vision/headYaw.ts`
- `tests/headYaw.test.ts`

### Implementation

```typescript
import { HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD } from '../../config/constants';

// α for exponential low-pass filter — tunable, not hard-coded
const SMOOTHING_ALPHA = 0.25;

export function extractYaw(matrix: Float32Array | number[]): number; // raw yaw from transform matrix
export function clamp(angle: number): number;                        // clamp to [MIN, MAX]
export function smoothYaw(prev: number, raw: number): number;        // low-pass filter step
```

`extractYaw` reads the MediaPipe facial transformation matrix using the formula `Math.atan2(m[8], m[10])` (row-major, OpenGL convention).

`clamp` uses `HEAD_YAW_MIN_RAD` and `HEAD_YAW_MAX_RAD` from constants.

### Tests (`tests/headYaw.test.ts`)

#### Property-based test (fast-check)

**HEAD_YAW clamp invariant.**
For any finite number `angle` (generated by `fc.double({ noNaN: true })`), `clamp(angle)` returns a value satisfying `HEAD_YAW_MIN_RAD <= result && result <= HEAD_YAW_MAX_RAD`.

#### Unit tests

- `clamp(HEAD_YAW_MIN_RAD - 1)` returns `HEAD_YAW_MIN_RAD`.
- `clamp(HEAD_YAW_MAX_RAD + 1)` returns `HEAD_YAW_MAX_RAD`.
- `clamp(0)` returns `0`.
- `smoothYaw(0, 1)` returns `SMOOTHING_ALPHA * 1 + (1 - SMOOTHING_ALPHA) * 0` (verify the low-pass formula).

**Completion check:** `npm run typecheck && npm test` both pass.

---

## Task 5 — Dev Recorder

**Files to create:**
- `src/input/vision/recorder.ts`
- `tests/recordings/.gitkeep`

### Implementation

```typescript
// Tree-shaken unless VITE_RECORD_SESSION=1
export function recordSample(timestamp: number, score: number): void;
export function downloadRecording(): void;
```

Guard every export with `if (import.meta.env.VITE_RECORD_SESSION === '1')` so the module is a no-op in production.

`downloadRecording()` serialises the buffer as `JSON.stringify({ samples: [...] }, null, 2)`, creates a `Blob`, and triggers a download via a temporary `<a>` element. The filename format is `recording-<ISO timestamp>.json`.

Call `recordSample` from `visionAdapter.ts` each detection cycle, also behind the env guard.

Add `tests/recordings/.gitkeep` so the directory exists in git for replay tests.

**Completion check:** `npm run typecheck && npm test` both pass. Production bundle does not include recorder logic (verify with `npm run build` — no `recorder` string in output chunks).

---

## Task 6 — Wire `startVision()` into `src/main.ts` ⚠️ SHARED FILE

> **This task touches `src/main.ts`, which is shared between Person A (Senses) and Person B (World). Coordinate before merging.**

**Files to modify:**
- `src/main.ts` ← shared file; make the minimum possible change

### Implementation

The change is exactly two things:
1. After `initKeyboardFallback()` is called, attempt to start vision.
2. If vision fails (promise rejects or `SENSOR_LOST` fires before first face), log a console warning and leave the keyboard fallback running.

Minimal diff:

```typescript
// Existing line (do not remove):
initKeyboardFallback();

// Add after:
startVision().catch((err: unknown) => {
  console.warn('[vision] startVision failed, keyboard fallback active:', err);
});
```

Import `startVision` from `src/input/vision/visionAdapter.ts`.

Do not alter any other line in `src/main.ts`. Do not remove `initKeyboardFallback()`. Do not change the game loop, scene setup, or event bus wiring.

### Verification

- `npm run typecheck` passes.
- `npm run dev` → open browser → with camera: ghouls respond to real blinks. Without camera or on deny: keyboard fallback continues to work.
- Confirm in DevTools Network tab that `/models/face_landmarker.task` is fetched once on load.
- Confirm no video frames appear in the Network tab (all processing is local).

**Completion check:** `npm run typecheck && npm test` both pass. Manual smoke test with and without camera confirmed.
