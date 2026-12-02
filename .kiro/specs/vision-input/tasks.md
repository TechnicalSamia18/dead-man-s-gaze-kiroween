# Vision Input — Tasks

**Lane:** Senses only. Do not edit `src/game/`, `src/render/`, `src/audio/`, or `src/ui/`.
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`.
**Every task ends with `npm run typecheck` and `npm test` both passing.**

---

- [x] 1. Pure blink reducer + property tests

  Creates the pure reducer that classifies every score sequence into typed events, with no hardware dependency. All property tests run in this task.

  **Files to create:**
  - `src/input/vision/blinkReducer.ts`
  - `tests/blinkReducer.test.ts`

  **Implementation — `src/input/vision/blinkReducer.ts`**

  Allowed imports (zero DOM, MediaPipe, Three.js, or eventBus):
  ```typescript
  import type { GameEvent } from '../events';
  import {
    BLINK_MIN_MS,
    BLINK_MAX_MS,
    DOUBLE_BLINK_WINDOW_MS,
    LONG_CLOSE_THRESHOLD_MS,
  } from '../../config/constants';

  // Default blendshape-score thresholds.
  // Not in constants.ts (which has no blendshape-score entries).
  // These are the single source of truth; calibration replaces them at runtime.
  export const DEFAULT_CLOSE_THRESHOLD = 0.5;
  export const DEFAULT_OPEN_THRESHOLD  = 0.25;
  ```

  Define the `ClosurePhase` discriminated union and `BlinkState` interface as specified in `design.md`.

  Exports:
  ```typescript
  export function makeInitialState(closeThreshold?: number, openThreshold?: number): BlinkState;
  export function blinkReducer(
    state: BlinkState,
    score: number,
    timestamp: number,
  ): { state: BlinkState; events: GameEvent[] };
  ```

  `makeInitialState()` with no arguments uses `DEFAULT_CLOSE_THRESHOLD` and `DEFAULT_OPEN_THRESHOLD`. Explicit arguments (from calibration) override them.

  Reducer rules (all timing from imported constants, never hard-coded):
  - `OPEN → CLOSING` when `score >= state.closeThreshold`.
  - In `CLOSING`, if elapsed >= `LONG_CLOSE_THRESHOLD_MS`: transition to `LONG_CLOSE_ACTIVE`, push `LONG_CLOSE { active: true, durationMs: LONG_CLOSE_THRESHOLD_MS }`.
  - In `CLOSING`, if `score < state.openThreshold` (closure ended):
    - elapsed < `BLINK_MIN_MS` → emit nothing, return to `OPEN`.
    - `BLINK_MIN_MS` ≤ elapsed < `BLINK_MAX_MS` → push `BLINK { durationMs, timestamp }`. If `lastBlinkMs !== null` and `timestamp - lastBlinkMs <= DOUBLE_BLINK_WINDOW_MS`, also push `DOUBLE_BLINK { timestamp }`. Update `lastBlinkMs`. Return to `OPEN`.
    - elapsed >= `BLINK_MAX_MS` without reaching `LONG_CLOSE_ACTIVE` → treat as noise, emit nothing, return to `OPEN`.
  - `LONG_CLOSE_ACTIVE`, if `score < state.openThreshold`: push `LONG_CLOSE { active: false, durationMs }`, return to `OPEN`. Never push `BLINK` from this branch.

  **Tests — `tests/blinkReducer.test.ts`**

  Unit tests (Vitest `describe`/`it`):
  - A closure of `BLINK_MIN_MS - 1` ms emits nothing.
  - A closure of exactly `BLINK_MIN_MS` ms emits one `BLINK`.
  - A closure of `BLINK_MAX_MS - 1` ms emits one `BLINK`.
  - A closure of `LONG_CLOSE_THRESHOLD_MS` ms emits `LONG_CLOSE { active: true }` mid-closure then `LONG_CLOSE { active: false }` on open — no `BLINK`.
  - Two `BLINK`s within `DOUBLE_BLINK_WINDOW_MS` produce events in order: `BLINK`, `BLINK`, `DOUBLE_BLINK`.
  - Two `BLINK`s separated by `DOUBLE_BLINK_WINDOW_MS + 1` ms produce two `BLINK`s and no `DOUBLE_BLINK`.
  - `makeInitialState()` sets `closeThreshold === DEFAULT_CLOSE_THRESHOLD` and `openThreshold === DEFAULT_OPEN_THRESHOLD`.

  Property-based tests (fast-check `fc.assert`):
  - **No BLINK without a preceding close.** For any score sequence, every `BLINK` in the output is preceded by at least one frame where `score >= closeThreshold`.
  - **No events for sub-minimum closures.** Any closure whose total duration is less than `BLINK_MIN_MS` produces no emitted events.
  - **BLINK and LONG_CLOSE are mutually exclusive per closure.** No closure produces both a `BLINK` and a `LONG_CLOSE` pair.
  - **LONG_CLOSE pairing.** All `LONG_CLOSE` events in output order alternate `active:true → active:false`, with no two consecutive `true`s and no `false` before the first `true`.
  - **DOUBLE_BLINK ordering and window.** Every `DOUBLE_BLINK` is immediately preceded in the output by a `BLINK`, there is an earlier `BLINK` within `DOUBLE_BLINK_WINDOW_MS`, and the order is always `BLINK … BLINK DOUBLE_BLINK`.

  **Completion check:** `npm run typecheck && npm test` both pass. No test imports from MediaPipe, DOM globals, or Three.js.

---

- [x] 2. Head yaw module + property tests

  Pure helper module. No MediaPipe import — only the matrix data type. Building it here means the adapter in Task 3 can call it directly with no stub.

  **Files to create:**
  - `src/input/vision/headYaw.ts`
  - `tests/headYaw.test.ts`

  **Implementation — `src/input/vision/headYaw.ts`**

  ```typescript
  import { HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD } from '../../config/constants';

  const SMOOTHING_ALPHA = 0.25; // tunable here; not hard-coded at call sites

  export function extractYaw(matrix: Float32Array | number[]): number;
  export function clamp(angle: number): number;
  export function smoothYaw(prev: number, raw: number): number;
  ```

  - `extractYaw`: derive yaw from the 4×4 facial transformation matrix using `Math.atan2(m[8], m[10])` (MediaPipe row-major / OpenGL convention).
  - `clamp`: clamp to `[HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD]` using the imported constants.
  - `smoothYaw`: one step of exponential low-pass: `SMOOTHING_ALPHA * raw + (1 - SMOOTHING_ALPHA) * prev`.

  **Tests — `tests/headYaw.test.ts`**

  Property-based test (fast-check):
  - **Clamp invariant.** For any finite `angle` via `fc.double({ noNaN: true })`, `clamp(angle)` satisfies `HEAD_YAW_MIN_RAD <= result && result <= HEAD_YAW_MAX_RAD`.

  Unit tests:
  - `clamp(HEAD_YAW_MIN_RAD - 1)` returns `HEAD_YAW_MIN_RAD`.
  - `clamp(HEAD_YAW_MAX_RAD + 1)` returns `HEAD_YAW_MAX_RAD`.
  - `clamp(0)` returns `0`.
  - `smoothYaw(0, 1)` equals `SMOOTHING_ALPHA * 1 + (1 - SMOOTHING_ALPHA) * 0`.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 3. MediaPipe adapter

  Thin adapter: owns the camera, the FaceLandmarker instance, and all `eventBus.emit()` calls for vision events. Delegates all classification to `blinkReducer` and `headYaw`, which are already built.

  **Files to create:**
  - `src/input/vision/visionAdapter.ts`

  **Files to read (not modify):**
  - `src/input/events.ts`
  - `src/config/constants.ts`

  **Implementation — `src/input/vision/visionAdapter.ts`**

  Exports:
  ```typescript
  export async function startVision(): Promise<void>;
  export function stopVision(): void;
  export function setThresholds(closeThreshold: number, openThreshold: number): void;
  ```

  Responsibilities:

  - **REQ-01 — Model load.** Load `FaceLandmarker` from `/models/face_landmarker.task` via `@mediapipe/tasks-vision`. Use `FilesetResolver.forVisionTasks('/mediapipe/wasm')`: the WASM runtime is served locally from `public/mediapipe/wasm`, copied from `node_modules/@mediapipe/tasks-vision/wasm` by `npm run copy-wasm` (`scripts/copy-mediapipe-wasm.mjs`, run by `predev`/`prebuild`, gitignored). No CDN (privacy, offline use; the old CDN path was also a different version, 0.10.14, from the installed 1.2.3). Set `runningMode: 'VIDEO'`, `numFaces: 1`. Load it in the Web Worker `visionWorker.ts` first (module worker; CPU delegate by default because the GPU delegate was slower in the worker on the integrated GPU, GPU via `?visionDelegate=GPU`; MediaPipe's glue loaded through a `self.import` hook so the Vite dev server serves it; `forVisionTasks(path, true)` selects the ES-module glue). If the worker fails to start (creation error, `init-error`, 30 s timeout) or crashes later, fall back to loading it on the main thread with GPU delegate and CPU fallback. On any final error emit `SENSOR_LOST { sensor: 'camera', reason: err.message }` and return.

  - **REQ-02 — Camera.** Call `navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } })` (`ideal`, not `exact`, so cameras without 640×480 still open). On rejection emit `SENSOR_LOST` and return. Store the stream so `stopVision()` can stop all tracks.

  - **REQ-11 — Detection loop.** Schedule via `requestAnimationFrame` with a minimum interval of `DETECTION_INTERVAL_MS` = 50 ms (≤20 Hz; exported constant, was 33 ms). Blink sampling at this rate: any closure of at least 2 × `DETECTION_INTERVAL_MS` (100 ms) is guaranteed ≥ 2 samples and is always detected; a closure of exactly `BLINK_MIN_MS` (60 ms) can get only 1 sample and may be missed (guaranteeing 2 samples for 60 ms would need an interval ≤ 30 ms; the previous 33 ms interval had the same limit). Natural blinks are ~100–400 ms. Detection also runs at most once per rendered frame, so when the game renders below 20 FPS the real interval is the frame time (e.g. ~90 ms at 11 FPS, guaranteeing 2 samples only from ~180 ms). Covered by `tests/detectionRate.test.ts`. Worker path (default): if the worker is busy, skip the cycle (never queue); otherwise `createImageBitmap(video)` and transfer it to the worker, which returns `{ faceFound, score, matrix }`; send the next frame as soon as a result arrives (still ≥ 50 ms apart). Measured on the test laptop: ~8 detections/s at a steady ~110–125 ms spacing, independent of render FPS; with spacing ≥ `BLINK_MIN_MS` one closed sample suffices, so any closure at least as long as the spacing is detected (covered in `tests/detectionRate.test.ts`). Main-thread fallback: call `faceLandmarker.detectForVideo(videoEl, timestamp)` synchronously. Do not `await` inside the loop. Use the `setTimeout(..., 0)` yield pattern from `design.md` to avoid starving the render loop.

  - **REQ-03 — Score extraction.** Average the `eyeBlinkLeft` and `eyeBlinkRight` entries from `faceBlendshapes[0].categories` with the pure `averageBlinkScore()` (`blinkScore.ts`, tested in `tests/blinkScore.test.ts`), in the worker or, on fallback, on the main thread. Feed score and timestamp into `blinkReducer` on the main thread (`processDetection()`, shared by both paths). Emit all returned events.

  - **REQ-07 — Head yaw.** Call `extractYaw`, then `smoothYaw`, then `clamp` from `headYaw.ts`. Emit `HEAD_YAW { angleRad }` each cycle.

  - **REQ-08 — No-face timeout.** Track time since last successful face detection. After 3 continuous seconds with no face, emit `SENSOR_LOST { sensor: 'camera', reason: 'No face detected for 3 s' }` exactly once. Reset the countdown when a face returns; do not re-emit until the next 3-second gap.

  - **REQ-09 — Threshold replacement.** `setThresholds(close, open)` replaces both values in the live `BlinkState` by calling `makeInitialState(close, open)` and writing the result back. `visionAdapter.ts` registers it with `setCalibrationThresholdHandler(setThresholds)`, and `calibration.ts` calls that handler when calibration finishes. `calibration.ts` does not import `visionAdapter.ts` (that made a two-way import cycle).

  **Completion check:** `npm run typecheck && npm test` both pass. Adapter compiles cleanly. (Full browser test deferred to Task 6.)

---

- [x] 4. Calibration

  Orchestrates a ~6 s measurement routine (prompt: hold open → blink 3×) and emits `CALIBRATION_DONE` with derived thresholds.

  **Files created:**
  - `src/input/calibration/calibration.ts`
  - `tests/calibration.test.ts`

  **Implementation — `src/input/calibration/calibration.ts`**

  Exports:
  ```typescript
  export type CalibrationPhase = 'IDLE' | 'OPEN_EYES' | 'BLINK_NOW' | 'DONE';
  export interface ThresholdResult {
    blinkThreshold: number;
    noiseFloor: number;
    openThreshold: number;
    usedDefaults: boolean;
  }
  export function getCalibrationPhase(): CalibrationPhase;
  export async function startCalibration(): Promise<void>;
  export function onCalibrationSample(score: number): void; // called by visionAdapter each frame
  export function computeThresholds(openScores: number[], closedPeaks: number[]): ThresholdResult;
  ```

  Protocol:
  - Phase 1 `OPEN_EYES` (0–3 s; was 0–2 s, lengthened because the vision worker delivers ~8 detections/s, which gave only ~13 open samples in 2 s against a minimum of 10): collect open-eye scores via `onCalibrationSample`; compute `openMean`.
  - Phase 2 `BLINK_NOW` (3–6 s, still 3 s long): player prompted to blink slowly 3 times; detect closures relative to the measured open baseline: on the first `BLINK_NOW` sample fix `closureLevel = openMean + MIN_CALIBRATION_SEPARATION`; a closure starts when `score > closureLevel` and ends when `score < closureLevel`; collect the peak score per closure; compute `closedMean`. Do not use `DEFAULT_CLOSE_THRESHOLD` here: calibration must not depend on the default it replaces (a player whose blinks peak ~0.51 got only 2 of 3 peaks and fell back).
  - Phase 3 `DONE` (fires at 6 s): call `computeThresholds`, then the registered threshold handler (`visionAdapter.setThresholds`), then emit `CALIBRATION_DONE`.
  - `computeThresholds` formula:
    - `blinkThreshold = (openMean + closedMean) / 2`
    - `noiseFloor = openMean`
    - `openThreshold = noiseFloor + (blinkThreshold - noiseFloor) * 0.4`
  - If fewer than 10 open readings **or** fewer than 2 closure peaks (3 blinks are requested; one may be missed) **or** `closedMean - openMean < MIN_CALIBRATION_SEPARATION` (0.15, defined in `calibration.ts`): `computeThresholds` returns `DEFAULT_CLOSE_THRESHOLD` / `DEFAULT_OPEN_THRESHOLD` imported from `blinkReducer.ts`. No literals defined in `calibration.ts`.
  - `getCalibrationPhase()` returns the current phase label so the World lane calibration screen can show the right prompt. It returns `IDLE` before calibration has ever run (initial state) and `DONE` only after a calibration has finished, so a screen can't mistake "never ran" for "finished".

  **Tests — `tests/calibration.test.ts`**

  Unit tests:
  - Normal data (20 open @ 0.1, 5 peaks @ 0.9): `usedDefaults === false`, `blinkThreshold ≈ 0.5`, `noiseFloor ≈ 0.1`, `openThreshold ≈ 0.26`, `openThreshold < blinkThreshold`.
  - Fewer than 10 open scores → `usedDefaults === true`, values equal the imported defaults.
  - Fewer than 2 closure peaks → `usedDefaults === true`; exactly 2 → calibrated.
  - Empty arrays → `usedDefaults === true`.

  Property-based tests (fast-check, **full `[0, 1]` range** for both inputs — separation guard makes properties unconditional):
  - `openThreshold < blinkThreshold` for any input, no `usedDefaults` guard.
  - Both thresholds stay within `[0, 1]` for any input, no `usedDefaults` guard.
  - `blinkThreshold` lies between `openMean` and `closedMean` when `usedDefaults` is false.

  Additional fallback unit tests:
  - Insufficient separation (e.g. opens @ 0.48, peaks @ 0.53) → `usedDefaults === true`.
  - Sufficient separation (opens @ 0.2, peaks @ 0.4, separation = 0.2) → `usedDefaults === false`.

  **Completion check:** `npm run typecheck && npm test` both pass.

---

- [x] 5. Dev recorder

  Tree-shaken buffer that saves raw `(timestamp, score)` streams to `tests/recordings/` for offline replay tests.

  **Files to create:**
  - `src/input/vision/recorder.ts`
  - `tests/recordings/.gitkeep`

  **Implementation — `src/input/vision/recorder.ts`**

  ```typescript
  // No-op in production. Guarded by import.meta.env.VITE_RECORD_SESSION.
  export function recordSample(timestamp: number, score: number): void;
  export function downloadRecording(): void;
  ```

  - Guard every export with `if (import.meta.env.VITE_RECORD_SESSION === '1')` so the module is inert and tree-shaken in production builds.
  - `downloadRecording()` serialises the buffer as `JSON.stringify({ samples: [...] }, null, 2)`, creates a `Blob`, and triggers a download via a temporary `<a>` element. Filename: `recording-<ISO timestamp>.json`.
  - In `visionAdapter.ts`, call `recordSample(timestamp, score)` each detection cycle, also behind the env guard.
  - Add `tests/recordings/.gitkeep` so the directory exists in git.

  **Completion check:** `npm run typecheck && npm test` both pass. `npm run build` output chunks contain no `recorder` string.

---

- [x] 6. Wire `startVision()` into `src/main.ts` ⚠️ SHARED FILE

  > **Done by Samia (World lane), differently from the two lines prescribed below.** She wired `startVision()` through `startSenses()` in `main.ts` (called from the title screen's first key press, so the camera and mic start inside a user gesture) and the calibration screen (`src/ui/calibrationScreen.ts`), which runs the real `startCalibration()`. The instructions below are kept as the original plan.

  > **`src/main.ts` is shared with Person B (World). Coordinate before merging.**

  **Files to modify:**
  - `src/main.ts` ← shared file; minimum possible change

  **Implementation**

  Add exactly these two lines after `initKeyboardFallback()`:
  ```typescript
  // Existing line (do not remove):
  initKeyboardFallback();

  // Add:
  startVision().catch((err: unknown) => {
    console.warn('[vision] startVision failed, keyboard fallback active:', err);
  });
  ```

  Add the import at the top of the file:
  ```typescript
  import { startVision } from './input/vision/visionAdapter';
  ```

  Do not alter any other line. Do not remove `initKeyboardFallback()`. Do not change the game loop, scene setup, or event bus wiring.

  **Verification**
  - `npm run typecheck && npm test` pass.
  - `npm run dev` → with camera: ghouls respond to real blinks. Without camera or on deny: keyboard fallback works unchanged.
  - DevTools Network: `/models/face_landmarker.task` fetched once. No video frames in network traffic.

  **Completion check:** `npm run typecheck && npm test` both pass. Manual smoke test with and without camera confirmed.