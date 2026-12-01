/**
 * MediaPipe vision adapter — owns the camera stream, the FaceLandmarker instance,
 * and all eventBus.emit() calls for vision events.
 *
 * Delegates blink classification to blinkReducer and yaw computation to headYaw.
 * No Three.js, no game logic.
 *
 * Lane: Senses (src/input/vision/)
 */

import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Classifications, Matrix } from '@mediapipe/tasks-vision';
import { eventBus } from '../events';
import { blinkReducer, makeInitialState } from './blinkReducer';
import type { BlinkState } from './blinkReducer';
import { clamp, extractYaw, smoothYaw } from './headYaw';
import { recordSample } from './recorder';
import { onCalibrationSample, setCalibrationThresholdHandler } from '../calibration/calibration';

// ── MediaPipe WASM runtime, served locally ───────────────────────────────────
// Copied from node_modules/@mediapipe/tasks-vision/wasm into public/mediapipe/wasm
// by `npm run copy-wasm` (runs before dev and build), so it always matches the
// installed package and nothing is fetched from a CDN (privacy, offline use).
const WASM_PATH = '/mediapipe/wasm';

// ── No-face timeout (ms) — 3 continuous seconds triggers SENSOR_LOST ─────────
const NO_FACE_TIMEOUT_MS = 3000;

// ── Module-level state ────────────────────────────────────────────────────────
let faceLandmarker: FaceLandmarker | null = null;
let stream: MediaStream | null = null;
let running = false;
let blinkState: BlinkState = makeInitialState();
let smoothedYaw = 0;
/** Most recent averaged eyeBlink score, for dev tools. */
let latestBlinkScore = 0;

// ── Diagnostics (console only) ────────────────────────────────────────────────
let firstDetectionLogged = false;
/** null = no detection yet; logs only when face presence changes. */
let lastFaceFound: boolean | null = null;
let detectionErrorReported = false;

/** Timestamp (ms) when the face was last detected. null = face is currently present. */
let noFaceStartMs: number | null = null;
/** Whether SENSOR_LOST has already been emitted for the current absence gap. */
let noFaceLostEmitted = false;

/**
 * Minimum interval between detection frames: 50 ms = 20 detections/s (was 33 ms).
 * Detection runs at most once per rendered frame, so this only saves work when the
 * game renders above 20 FPS (see docs/PERFORMANCE_AUDIT.md). Any closure of at
 * least 2 × this (100 ms) gets ≥ 2 samples and is always detected; see
 * tests/detectionRate.test.ts.
 */
export const DETECTION_INTERVAL_MS = 50;

/**
 * Camera resolution requested from getUserMedia. `ideal`, not `exact`, so cameras
 * that don't offer 640×480 still open at their nearest size. The face model doesn't
 * need 720p (MediaPipe downscales internally, so this saves camera bandwidth rather
 * than measurable detection time).
 */
const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 480 },
};
let lastDetectionMs = 0;

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Averages the eyeBlinkLeft and eyeBlinkRight blendshape scores.
 * Returns 0 if neither category is found.
 */
function avgBlink(classifications: Classifications): number {
  const cats = classifications.categories;
  let left = 0;
  let right = 0;
  let leftFound = false;
  let rightFound = false;

  for (const cat of cats) {
    if (cat.categoryName === 'eyeBlinkLeft') {
      left = cat.score;
      leftFound = true;
    } else if (cat.categoryName === 'eyeBlinkRight') {
      right = cat.score;
      rightFound = true;
    }
    if (leftFound && rightFound) break;
  }

  if (leftFound && rightFound) return (left + right) / 2;
  if (leftFound) return left;
  if (rightFound) return right;
  return 0;
}

/**
 * Handles the head-yaw pipeline: extract → smooth → clamp → emit.
 */
function handleYaw(matrix: Matrix): void {
  const raw = extractYaw(matrix.data);
  smoothedYaw = smoothYaw(smoothedYaw, raw);
  const angleRad = clamp(smoothedYaw);
  eventBus.emit({ type: 'HEAD_YAW', angleRad });
}

/**
 * Called each detection cycle when no face is present.
 * Tracks elapsed no-face time and emits SENSOR_LOST exactly once per gap.
 */
function handleNoFace(now: number): void {
  if (noFaceStartMs === null) {
    // First frame without a face in this gap
    noFaceStartMs = now;
  }

  if (!noFaceLostEmitted && now - noFaceStartMs >= NO_FACE_TIMEOUT_MS) {
    eventBus.emit({
      type: 'SENSOR_LOST',
      sensor: 'camera',
      reason: 'No face detected for 3 s',
    });
    noFaceLostEmitted = true;
  }
}

/**
 * Resets the no-face timeout when a face returns after an absence.
 */
function resetNoFaceTimer(): void {
  noFaceStartMs = null;
  noFaceLostEmitted = false;
}

// ── Detection loop ────────────────────────────────────────────────────────────

/**
 * Core detection loop — runs at ≤30 Hz via the setTimeout + rAF pattern.
 * Never awaits inside the loop; all classification is synchronous.
 */
function detectionLoop(video: HTMLVideoElement): void {
  if (!running || faceLandmarker === null) return;

  const now = performance.now();

  // Enforce minimum interval (≤30 Hz)
  if (now - lastDetectionMs >= DETECTION_INTERVAL_MS) {
    lastDetectionMs = now;

    let result: ReturnType<FaceLandmarker['detectForVideo']>;
    try {
      result = faceLandmarker.detectForVideo(video, now);
    } catch (err: unknown) {
      // Without this catch, one throw would skip the reschedule below and
      // silently kill the loop. Report once, keep trying.
      if (!detectionErrorReported) {
        detectionErrorReported = true;
        const reason = err instanceof Error ? err.message : String(err);
        console.error('[vision] detectForVideo threw:', err);
        eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: `detectForVideo: ${reason}` });
      }
      setTimeout(() => requestAnimationFrame(() => detectionLoop(video)), 0);
      return;
    }

    if (!firstDetectionLogged) {
      firstDetectionLogged = true;
      console.info(
        `[vision] first detection result: ${result.faceBlendshapes.length} face(s), video ${video.videoWidth}x${video.videoHeight}`,
      );
    }
    const faceFound = result.faceBlendshapes.length > 0;
    if (faceFound !== lastFaceFound) {
      lastFaceFound = faceFound;
      console.info(`[vision] face found: ${faceFound ? 'yes' : 'no'}`);
    }

    if (result.faceBlendshapes.length === 0) {
      handleNoFace(now);
    } else {
      resetNoFaceTimer();

      // Blink score extraction + reducer
      const firstShape = result.faceBlendshapes[0];
      if (firstShape !== undefined) {
        const score = avgBlink(firstShape);
        latestBlinkScore = score;
        // Feeds calibration while it is running; no-op otherwise.
        onCalibrationSample(score);
        // REQ-13 — dev recorder (tree-shaken in production)
        if (import.meta.env.VITE_RECORD_SESSION === '1') {
          recordSample(now, score);
        }
        const { state: next, events } = blinkReducer(blinkState, score, now);
        blinkState = next;
        events.forEach((e) => eventBus.emit(e));
      }

      // Head yaw
      const matrix = result.facialTransformationMatrixes[0];
      if (matrix !== undefined) {
        handleYaw(matrix);
      }
    }
  }

  // Yield to the render loop, then schedule the next detection.
  // setTimeout(0) releases the main thread so the 60 fps renderer gets its frame,
  // then rAF re-enters the detection loop on the next animation frame.
  setTimeout(() => requestAnimationFrame(() => detectionLoop(video)), 0);
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Loads the FaceLandmarker model, opens the camera, and starts the detection loop.
 *
 * On any failure (model load or camera permission) emits SENSOR_LOST and returns
 * without throwing, leaving the keyboard fallback active.
 */
export async function startVision(): Promise<void> {
  if (running) return;

  // REQ-01 — Load FaceLandmarker
  // Try GPU first; fall back to CPU on failure before giving up.
  let landmarker: FaceLandmarker;
  try {
    console.info('[vision] loading WASM fileset from', WASM_PATH);
    const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
    console.info('[vision] fileset loaded');
    const baseOptions = {
      modelAssetPath: '/models/face_landmarker.task',
      delegate: 'GPU' as const,
    };
    const sharedOptions = {
      runningMode: 'VIDEO' as const,
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    };
    try {
      landmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions,
        ...sharedOptions,
      });
      console.info('[vision] landmarker created with GPU delegate');
    } catch (gpuErr: unknown) {
      // GPU delegate failed — retry with CPU
      console.info('[vision] GPU delegate failed, retrying with CPU:', gpuErr);
      landmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'CPU' },
        ...sharedOptions,
      });
      console.info('[vision] landmarker created with CPU delegate');
    }
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    console.info('[vision] model load failed:', err);
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason });
    return;
  }
  // REQ-02 — Acquire camera stream
  let mediaStream: MediaStream;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ video: CAMERA_CONSTRAINTS });
    console.info('[vision] camera stream started');
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    console.info('[vision] camera stream failed:', err);
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason });
    // Clean up the landmarker we just loaded
    landmarker.close();
    return;
  }

  // Wire up a hidden video element so detectForVideo has an HTMLVideoElement source
  const video = document.createElement('video');
  video.srcObject = mediaStream;
  video.playsInline = true;
  video.muted = true;
  // Keep the element off-screen but attached (required for some browsers to decode)
  video.style.position = 'fixed';
  video.style.top = '-9999px';
  video.style.left = '-9999px';
  document.body.appendChild(video);

  try {
    await video.play();
    console.info(`[vision] video playing (${video.videoWidth}x${video.videoHeight})`);
  } catch (err: unknown) {
    // Previously uncaught: startVision() would reject instead of emitting SENSOR_LOST.
    const reason = err instanceof Error ? err.message : String(err);
    console.info('[vision] video.play() failed:', err);
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: `video.play: ${reason}` });
    mediaStream.getTracks().forEach((track) => track.stop());
    video.remove();
    landmarker.close();
    return;
  }

  // Commit state only after both resources are ready
  faceLandmarker = landmarker;
  stream = mediaStream;
  running = true;
  lastDetectionMs = 0;
  noFaceStartMs = null;
  noFaceLostEmitted = false;
  blinkState = makeInitialState();
  smoothedYaw = 0;
  firstDetectionLogged = false;
  lastFaceFound = null;
  detectionErrorReported = false;

  // REQ-11 — Start detection loop
  requestAnimationFrame(() => detectionLoop(video));
}

/**
 * Stops all video tracks and cancels the detection loop.
 */
export function stopVision(): void {
  running = false;

  if (stream !== null) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  if (faceLandmarker !== null) {
    faceLandmarker.close();
    faceLandmarker = null;
  }
}

/**
 * Replaces the live blink thresholds. Called by calibration.ts after CALIBRATION_DONE.
 *
 * Uses makeInitialState so the phase is reset cleanly; the previous closure-in-progress
 * (if any) is abandoned, which is the safe choice during calibration handoff.
 */
export function setThresholds(closeThreshold: number, openThreshold: number): void {
  blinkState = makeInitialState(closeThreshold, openThreshold);
}

// Calibration applies its thresholds through this handler (one-way dependency:
// this module imports calibration, never the reverse).
setCalibrationThresholdHandler(setThresholds);

/** Latest averaged eyeBlink score in [0, 1]; 0 before the first face is seen. */
export function getLatestBlinkScore(): number {
  return latestBlinkScore;
}