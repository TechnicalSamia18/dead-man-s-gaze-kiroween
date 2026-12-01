# Brief: vision-input (Senses lane)

## Goal
Detect blinks and head turns from the webcam and emit events on the existing
`eventBus` (src/input/events.ts). Runs entirely in the browser; no video leaves
the device. Code lives in `src/input/vision/` and `src/input/calibration/`.

## Must do
- Use MediaPipe FaceLandmarker (`@mediapipe/tasks-vision`, VIDEO mode, GPU
  delegate, CPU fallback) with the local model at `/models/face_landmarker.task`.
- Use the `eyeBlinkLeft` / `eyeBlinkRight` blendshape scores (average of both eyes).
- Hysteresis: two thresholds (close and open) derived from calibration.
- Timing comes from `src/config/constants.ts` (BLINK_MIN_MS, BLINK_MAX_MS,
  DOUBLE_BLINK_WINDOW_MS, LONG_CLOSE_THRESHOLD_MS). Never hard-code them.
- Emit exactly the payloads defined in `src/input/events.ts`:
  - `BLINK { durationMs, timestamp }` for closures between BLINK_MIN_MS and BLINK_MAX_MS.
  - `LONG_CLOSE { active: true, durationMs }` once a closure passes
    LONG_CLOSE_THRESHOLD_MS, then `LONG_CLOSE { active: false, durationMs }`
    when the eyes open again (same semantics as holding C in keyboardFallback.ts).
  - `DOUBLE_BLINK { timestamp }` when two BLINKs are within DOUBLE_BLINK_WINDOW_MS.
  - `HEAD_YAW { angleRad }` from the facial transformation matrix, smoothed
    (low-pass), clamped to HEAD_YAW_MIN_RAD..HEAD_YAW_MAX_RAD.
  - `CALIBRATION_DONE { blinkThreshold, noiseFloor }` after ~5 s of calibration
    measuring open-eye and closed-eye scores.
  - `SENSOR_LOST { sensor: 'camera', reason }` if the camera fails or no face is
    seen for 1 second.
- Ignore closures shorter than BLINK_MIN_MS (noise).
- Detection at most ~30 times per second; must not block 60 fps rendering.
- Expose `startVision()`, `stopVision()` and `startCalibration()`; keyboard
  fallback must keep working when vision is off or lost.

## Design constraints
- The blink detector is a pure function / reducer of (score, timestamp, state)
  with no DOM, MediaPipe or Three.js imports, so it can be tested without a webcam.
- A dev-only recorder saves (timestamp, score) sequences as JSON in
  `tests/recordings/` for replay tests.

## Correctness properties (property-based tests with fast-check)
- For any score sequence, BLINK is never emitted without a preceding close.
- No event is emitted for closures shorter than BLINK_MIN_MS.
- Each closure produces either one BLINK or one LONG_CLOSE pair, never both.
- Every `LONG_CLOSE active:true` is followed by exactly one `active:false`
  before the next closure starts.
- DOUBLE_BLINK is only emitted when two BLINKs are within DOUBLE_BLINK_WINDOW_MS.
- HEAD_YAW angleRad always stays within the configured min/max.

## Out of scope
Gaze direction tracking, winks, multiple faces, voice (separate spec).
