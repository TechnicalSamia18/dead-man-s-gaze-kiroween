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
import { onCalibrationSample } from '../calibration/calibration';

// ── CDN path for MediaPipe WASM runtime ───────────────────────────────────────
const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';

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

/** Timestamp (ms) when the face was last detected. null = face is currently present. */
let noFaceStartMs: number | null = null;
/** Whether SENSOR_LOST has already been emitted for the current absence gap. */
let noFaceLostEmitted = false;

/** Minimum interval between detection frames (≈30 Hz). */
const DETECTION_INTERVAL_MS = 33;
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

    const result = faceLandmarker.detectForVideo(video, now);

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
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);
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
    } catch {
      // GPU delegate failed — retry with CPU
      landmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { ...baseOptions, delegate: 'CPU' },
        ...sharedOptions,
      });
    }
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason });
    return;
  }
  // REQ-02 — Acquire camera stream
  let mediaStream: MediaStream;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ video: true });
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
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

  await video.play();

  // Commit state only after both resources are ready
  faceLandmarker = landmarker;
  stream = mediaStream;
  running = true;
  lastDetectionMs = 0;
  noFaceStartMs = null;
  noFaceLostEmitted = false;
  blinkState = makeInitialState();
  smoothedYaw = 0;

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

/** Latest averaged eyeBlink score in [0, 1]; 0 before the first face is seen. */
export function getLatestBlinkScore(): number {
  return latestBlinkScore;
}