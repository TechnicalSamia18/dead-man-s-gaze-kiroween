# Vision Input — Requirements
**Lane:** Senses (`src/input/vision/`, `src/input/calibration/`, `tests/`)
**Read-only contracts:** `src/input/events.ts`, `src/config/spells.ts`, `src/config/constants.ts`

---

## Glossary

| Term | Meaning |
|---|---|
| **score** | Average of `eyeBlinkLeft` and `eyeBlinkRight` blendshape values, range `[0.0, 1.0]`; 0 = fully open, 1 = fully closed |
| **close threshold** | Calibrated score above which an eye is considered closed |
| **open threshold** | Calibrated score below which an eye is considered open (always < close threshold, providing hysteresis) |
| **closure** | A continuous span of frames where score ≥ close threshold |
| **detection cycle** | One call to the MediaPipe FaceLandmarker, capped at 20 Hz (`DETECTION_INTERVAL_MS` = 50 ms) |
| **SENSOR_LOST** | `SensorLostEvent` with `sensor: 'camera'` as defined in `src/input/events.ts` |

---

## REQ-01 — MediaPipe Initialisation

**When** the browser loads and `startVision()` is called,
**the system shall** load the FaceLandmarker model from `/models/face_landmarker.task` using `@mediapipe/tasks-vision` in VIDEO mode with GPU delegate and automatic CPU fallback.

**The system shall** load the MediaPipe WASM runtime locally from `/mediapipe/wasm` (`FilesetResolver.forVisionTasks('/mediapipe/wasm')`), never from a CDN, for privacy and offline use. The files are copied from `node_modules/@mediapipe/tasks-vision/wasm` into `public/mediapipe/wasm` by `npm run copy-wasm`, which runs before `dev` and `build`, so the runtime always matches the installed package version. The copied files are generated, not committed (`.gitignore`).

**When** the model file cannot be fetched or FaceLandmarker construction throws,
**the system shall** emit `SENSOR_LOST { sensor: 'camera', reason: <error message> }` on `eventBus` and leave the keyboard fallback active.

---

## REQ-02 — Camera Acquisition

**When** `startVision()` is called and the user grants camera permission,
**the system shall** open a `getUserMedia` video stream, requesting 640×480 as `ideal` (not `exact`) constraints so cameras that do not offer it still open at their nearest size, and begin feeding frames to the FaceLandmarker at most 20 times per second without blocking the rendering loop.

**When** the user denies camera permission or `getUserMedia` rejects,
**the system shall** emit `SENSOR_LOST { sensor: 'camera', reason: <error message> }` and leave the keyboard fallback active.

**When** `stopVision()` is called,
**the system shall** stop all video tracks and cancel the detection loop.

---

## REQ-03 — Blink Score Extraction

**While** vision is running and a face is detected,
**the system shall** compute the blink score as the arithmetic mean of the `eyeBlinkLeft` and `eyeBlinkRight` blendshape scores returned by FaceLandmarker each detection cycle, then pass that score and the frame timestamp (milliseconds) to the blink reducer.

**The system shall** run FaceLandmarker in a Web Worker by default, so detection does not block rendering. Each detection cycle the main thread transfers the current video frame (`createImageBitmap`) to the worker, and the worker returns only whether a face was found, the averaged blink score (computed with the shared pure `averageBlinkScore` in `blinkScore.ts`) and the transformation matrix. **While** the worker is still processing a frame, the system shall skip the cycle rather than queue frames. The blink reducer, calibration, head yaw and all `eventBus` emits shall stay on the main thread, unchanged. **If** the worker cannot start (creation fails, init error, or no `ready` within 30 s) or crashes later, **the system shall** fall back automatically to main-thread detection, so vision keeps working.

---

## REQ-04 — Blink Detector (Pure Reducer)

**When** the blink reducer receives a score and timestamp,
**the system shall** track closure state using two calibrated thresholds (close and open) with hysteresis: a closure begins only when score ≥ close threshold and ends only when score falls below the open threshold.

**When** a closure ends and its duration is less than `BLINK_MIN_MS` (from `src/config/constants.ts`),
**the system shall** discard the event as sensor noise and emit nothing.

**When** a closure ends and its duration is between `BLINK_MIN_MS` (inclusive) and `BLINK_MAX_MS` (exclusive, from `src/config/constants.ts`),
**the system shall** output a `BlinkEvent { type: 'BLINK', durationMs, timestamp }` for the MediaPipe adapter to emit on `eventBus`.

**When** a closure ends that previously triggered a `LONG_CLOSE { active: true }`,
**the system shall** output a `LongCloseEvent { type: 'LONG_CLOSE', active: false, durationMs }` and not output a `BLINK` for the same closure.

**The system shall never** output both a `BLINK` and a `LONG_CLOSE` pair for the same closure.

---

## REQ-05 — Long Close

**When** a closure is ongoing and its elapsed duration reaches `LONG_CLOSE_THRESHOLD_MS` (from `src/config/constants.ts`),
**the system shall** output `LongCloseEvent { type: 'LONG_CLOSE', active: true, durationMs: LONG_CLOSE_THRESHOLD_MS }` exactly once for that closure — matching the semantics of holding `C` in `src/input/keyboardFallback.ts`.

**When** that closure subsequently ends,
**the system shall** output `LongCloseEvent { type: 'LONG_CLOSE', active: false, durationMs: <total closure duration> }` exactly once — matching the `keyup` C release in `src/input/keyboardFallback.ts`.

**The system shall never** emit a second `LONG_CLOSE { active: true }` for the same closure or allow a new closure to start while `active: true` is unresolved.

---

## REQ-06 — Double Blink

**When** a `BLINK` event is produced and a previous `BLINK` occurred within the last `DOUBLE_BLINK_WINDOW_MS` milliseconds (from `src/config/constants.ts`),
**the system shall** output both `BLINK` events (one per closure, in order) **and then** a `DoubleBinkEvent { type: 'DOUBLE_BLINK', timestamp }` immediately after the second `BLINK` — so the game receives two `BLINK` events (each of which advances ghouls) plus one `DOUBLE_BLINK` for the menu/selection action.

**The system shall** only count normal `BLINK` events (not `LONG_CLOSE` closures) toward the double-blink window.

---

## REQ-07 — Head Yaw

**While** vision is running and a face is detected,
**the system shall** derive the yaw angle in radians from the facial transformation matrix provided by FaceLandmarker each detection cycle.

**The system shall** apply a low-pass filter to the raw yaw angle across consecutive frames to remove jitter.

**The system shall** clamp the smoothed angle to the range `[HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD]` (from `src/config/constants.ts`) before emitting.

**The system shall** emit `HeadYawEvent { type: 'HEAD_YAW', angleRad }` with the clamped, smoothed value each detection cycle while a face is present.

---

## REQ-08 — SENSOR_LOST on Face Absence

**When** no face has been detected for a continuous period of 3 seconds while vision is running,
**the system shall** emit `SENSOR_LOST { sensor: 'camera', reason: 'No face detected for 3 s' }` on `eventBus` exactly once per loss event.

Absences shorter than 3 seconds (glancing away, briefly covering the face) are normal and shall produce no event.

**When** a face is subsequently detected after a loss,
**the system shall** resume normal event emission. A new 3-second countdown begins only if the face disappears again.

---

## REQ-09 — Pre-Calibration Default Thresholds

**When** the blink reducer is first instantiated (before any `CALIBRATION_DONE` event),
**the system shall** initialise `closeThreshold` and `openThreshold` from the constants defined in `src/input/vision/blinkReducer.ts` — specifically `DEFAULT_CLOSE_THRESHOLD = 0.5` and `DEFAULT_OPEN_THRESHOLD = 0.25`. These values shall not be sourced from `src/config/constants.ts` (which has no suitable blendshape-score constants) and shall not be hard-coded anywhere outside `blinkReducer.ts`.

**When** `CALIBRATION_DONE` is received, the adapter shall replace both thresholds in the live reducer state with the calibrated values, and all subsequent detections shall use the calibrated thresholds.

---

## REQ-10 — Calibration

**When** `startCalibration()` is called,
**the system shall** run a ~6-second calibration routine (open phase 3 s, so the vision worker's ~8 detections/s still yields well over the 10-sample minimum; closed phase 3 s) that collects blink scores while guiding the user to look normally (open phase) and then blink deliberately (closed phase).

**When** calibration completes,
**the system shall** derive `blinkThreshold` (the close threshold, midpoint between mean open and mean closed scores) and `noiseFloor` (the mean open-eye score) from the collected samples, then emit `CalibrationDoneEvent { type: 'CALIBRATION_DONE', blinkThreshold, noiseFloor }` on `eventBus` with the two values.

**The system shall** set the open threshold to `noiseFloor + (blinkThreshold - noiseFloor) * 0.4` to provide hysteresis, and pass both thresholds to the blink reducer for all subsequent detections.

**While** in the closed (blink) phase, **the system shall** detect closures relative to the player's own measured open baseline, not the default threshold: a closure starts when the score rises above `openMean + MIN_CALIBRATION_SEPARATION` and ends when it falls back below that level, and the peak score of each closure is recorded. (Detecting with `DEFAULT_CLOSE_THRESHOLD` made calibration depend on the default it replaces: a player whose blinks peak around 0.5 had most blinks missed and fell back to that default.)

**When** calibration cannot gather sufficient samples (fewer than 10 open-eye readings or fewer than 2 closure peaks; the player is asked for 3 blinks, so one may be missed),
**the system shall** fall back to `DEFAULT_CLOSE_THRESHOLD` and `DEFAULT_OPEN_THRESHOLD` (from `blinkReducer.ts`) and still emit `CALIBRATION_DONE`.

---

## REQ-11 — Detection Rate & Performance Budget

**While** vision is running,
**the system shall** request a new detection at most once per `DETECTION_INTERVAL_MS` (50 ms, 20 Hz; was 33 ms), scheduled via `requestAnimationFrame` or a `setTimeout`-backed loop, so that vision processing never starves the rendering loop.

Blink sampling at this rate: any closure of at least 2 × `DETECTION_INTERVAL_MS` (100 ms) is guaranteed ≥ 2 samples and is always detected; a closure of exactly `BLINK_MIN_MS` (60 ms) can get only 1 sample and may be missed (guaranteeing 2 samples for 60 ms would need an interval ≤ 30 ms; the previous 33 ms interval had the same limit). Natural blinks are ~100–400 ms. Detection also runs at most once per rendered frame, so when the game renders below 20 FPS the real interval is the frame time (e.g. ~90 ms at 11 FPS, guaranteeing 2 samples only from ~180 ms). Covered by `tests/detectionRate.test.ts`.

**The system shall** perform all score-to-event logic synchronously within each detection callback; no async work shall run inside the render path.

---

## REQ-12 — Pure Reducer Isolation

**The blink reducer module** (`src/input/vision/blinkReducer.ts`) **shall** import nothing from the DOM, MediaPipe, Three.js, or `eventBus`; it shall be a pure function `(state: BlinkState, score: number, timestamp: number) => { state: BlinkState; events: GameEvent[] }` whose output is fully determined by its inputs.

**The MediaPipe adapter** (`src/input/vision/visionAdapter.ts`) **shall** be the only module that calls `eventBus.emit()` for vision events; it feeds scores from MediaPipe into the reducer and emits whatever the reducer returns.

---

## REQ-13 — Dev Recorder

**When** the `VITE_RECORD_SESSION` environment variable is set to `'1'` at build time,
**the system shall** write each `{ timestamp, score }` sample to an in-memory buffer during a session, and expose a `downloadRecording()` function that serialises the buffer to JSON and triggers a browser download into `tests/recordings/`.

**The recorder shall** be tree-shaken out of production builds (guarded by `import.meta.env.VITE_RECORD_SESSION`).

---

## REQ-14 — Keyboard Fallback Preservation

**When** `startVision()` has not been called, or `SENSOR_LOST` has been emitted and not recovered,
**the system shall** leave `initKeyboardFallback()` active so the game remains fully playable without a webcam.

**The system shall not** call `stopVision()` or interfere with keyboard events from within the vision module.
