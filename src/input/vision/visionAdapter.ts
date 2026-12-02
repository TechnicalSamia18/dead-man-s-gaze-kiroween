/**
 * MediaPipe vision adapter — owns the camera stream, the face detector and all
 * eventBus.emit() calls for vision events.
 *
 * Detection runs in a Web Worker (visionWorker.ts) so it doesn't block rendering;
 * if the worker can't start, it falls back to the FaceLandmarker on the main
 * thread. Either way the results go through processDetection(), so the blink
 * reducer, calibration, head yaw and every emit stay here, unchanged.
 * No Three.js, no game logic.
 *
 * Lane: Senses (src/input/vision/)
 */

import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { eventBus } from '../events';
import { averageBlinkScore } from './blinkScore';
import { blinkReducer, makeInitialState } from './blinkReducer';
import type { BlinkState } from './blinkReducer';
import { clamp, extractYaw, smoothYaw } from './headYaw';
import { recordSample } from './recorder';
import { onCalibrationSample, setCalibrationThresholdHandler } from '../calibration/calibration';
import type { FromVisionWorker, ToVisionWorker } from './visionWorkerProtocol';

// ── MediaPipe WASM runtime, served locally ───────────────────────────────────
// Copied from node_modules/@mediapipe/tasks-vision/wasm into public/mediapipe/wasm
// by `npm run copy-wasm` (runs before dev and build), so it always matches the
// installed package and nothing is fetched from a CDN (privacy, offline use).
const WASM_PATH = '/mediapipe/wasm';
const MODEL_PATH = '/models/face_landmarker.task';

// ── No-face timeout (ms) — 3 continuous seconds triggers SENSOR_LOST ─────────
const NO_FACE_TIMEOUT_MS = 3000;

/** How long the worker may take to load the model before we fall back. */
const WORKER_INIT_TIMEOUT_MS = 30_000;

/**
 * Dev/diagnostics switch: `?visionWorker=0` in the page URL forces main-thread
 * detection (used for before/after measurements). The worker is the default.
 */
const URL_PARAMS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const WORKER_DISABLED = URL_PARAMS?.get('visionWorker') === '0';
/**
 * Delegate for the worker's FaceLandmarker. CPU (XNNPACK) by default: on the
 * integrated GPU of the target laptop the GPU delegate queued behind the game's
 * rendering (~140 ms per detection in the worker vs ~78 ms on CPU, see
 * docs/PERFORMANCE_AUDIT.md). `?visionDelegate=GPU` switches it for testing; if
 * GPU fails the worker falls back to CPU. The main-thread fallback keeps GPU first.
 */
const WORKER_DELEGATE: 'GPU' | 'CPU' = URL_PARAMS?.get('visionDelegate') === 'GPU' ? 'GPU' : 'CPU';

// ── Module-level state ────────────────────────────────────────────────────────
let faceLandmarker: FaceLandmarker | null = null;
let worker: Worker | null = null;
/** True while a frame is with the worker; frames are never queued. */
let workerBusy = false;
/** Diagnostics: smoothed worker detectForVideo time and frame round trip (ms). */
let workerWorkMs = 0;
let workerRoundTripMs = 0;
let detector: 'worker' | 'main' | null = null;
let stream: MediaStream | null = null;
let videoEl: HTMLVideoElement | null = null;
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

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Handles the head-yaw pipeline: extract → smooth → clamp → emit.
 */
function handleYaw(matrix: Float32Array | number[]): void {
  const raw = extractYaw(matrix);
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

/** Reports the first detection error once (SENSOR_LOST), then keeps trying. */
function reportDetectionError(reason: string, err?: unknown): void {
  if (detectionErrorReported) return;
  detectionErrorReported = true;
  console.error('[vision] detection failed:', err ?? reason);
  eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: `detectForVideo: ${reason}` });
}

/**
 * One detection result, from either the worker or the main-thread detector.
 * Everything downstream (no-face timer, calibration, recorder, blink reducer,
 * head yaw, emits) runs here on the main thread, exactly as before.
 */
function processDetection(
  now: number,
  faceFound: boolean,
  score: number,
  matrix: Float32Array | number[] | null,
): void {
  if (!firstDetectionLogged) {
    firstDetectionLogged = true;
    const size = videoEl ? `${videoEl.videoWidth}x${videoEl.videoHeight}` : '?';
    console.info(`[vision] first detection result (${detector}): ${faceFound ? 1 : 0} face(s), video ${size}`);
  }
  if (faceFound !== lastFaceFound) {
    lastFaceFound = faceFound;
    console.info(`[vision] face found: ${faceFound ? 'yes' : 'no'}`);
  }

  if (!faceFound) {
    handleNoFace(now);
    return;
  }
  resetNoFaceTimer();

  // Blink score + reducer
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

  // Head yaw
  if (matrix !== null) handleYaw(matrix);
}

// ── Main-thread detector (fallback) ───────────────────────────────────────────

/** Loads FaceLandmarker on the main thread: GPU delegate, CPU fallback. Throws on failure. */
async function createMainThreadLandmarker(): Promise<FaceLandmarker> {
  console.info('[vision] loading WASM fileset from', WASM_PATH);
  const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
  console.info('[vision] fileset loaded');
  const shared = {
    runningMode: 'VIDEO' as const,
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  };
  try {
    const lm = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
      ...shared,
    });
    console.info('[vision] landmarker created with GPU delegate (main thread)');
    return lm;
  } catch (gpuErr: unknown) {
    // GPU delegate failed — retry with CPU
    console.info('[vision] GPU delegate failed, retrying with CPU:', gpuErr);
    const lm = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'CPU' },
      ...shared,
    });
    console.info('[vision] landmarker created with CPU delegate (main thread)');
    return lm;
  }
}

function detectOnMainThread(video: HTMLVideoElement, now: number): void {
  if (faceLandmarker === null) return;
  let result: ReturnType<FaceLandmarker['detectForVideo']>;
  try {
    result = faceLandmarker.detectForVideo(video, now);
  } catch (err: unknown) {
    reportDetectionError(errorText(err), err);
    return;
  }
  const shape = result.faceBlendshapes[0];
  const faceFound = shape !== undefined;
  const score = faceFound ? averageBlinkScore(shape.categories) : 0;
  const matrix = result.facialTransformationMatrixes[0]?.data ?? null;
  processDetection(now, faceFound, score, faceFound ? matrix : null);
}

// ── Worker detector ───────────────────────────────────────────────────────────

function sendToWorker(message: ToVisionWorker, transfer: Transferable[] = []): void {
  worker?.postMessage(message, transfer);
}

function terminateWorker(): void {
  if (worker === null) return;
  sendToWorker({ type: 'close' });
  worker.terminate();
  worker = null;
  workerBusy = false;
}

/**
 * Starts the worker and waits until its FaceLandmarker is ready. Resolves false
 * (and cleans up) if the worker can't be created, reports an init error, or
 * times out, so the caller can fall back to the main thread.
 */
function startWorker(): Promise<boolean> {
  return new Promise((resolve) => {
    let w: Worker;
    try {
      w = new Worker(new URL('./visionWorker.ts', import.meta.url), { type: 'module' });
    } catch (err: unknown) {
      console.info('[vision] worker could not be created:', err);
      resolve(false);
      return;
    }
    worker = w;
    let settled = false;
    const settle = (ok: boolean, why?: unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ok) {
        console.info('[vision] worker unavailable, using main-thread detection:', why);
        terminateWorker();
      }
      resolve(ok);
    };
    const timer = setTimeout(() => settle(false, 'init timeout'), WORKER_INIT_TIMEOUT_MS);

    w.onmessage = (event: MessageEvent<FromVisionWorker>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'ready':
          console.info(
            `[vision] worker ready: ${msg.delegate} delegate, ${msg.moduleWorker ? 'module' : 'classic'} worker`,
          );
          settle(true);
          break;
        case 'init-error':
          settle(false, msg.reason);
          break;
        case 'result':
          workerBusy = false;
          workerWorkMs = workerWorkMs === 0 ? msg.workMs : workerWorkMs * 0.9 + msg.workMs * 0.1;
          {
            const rt = performance.now() - msg.timestamp;
            workerRoundTripMs = workerRoundTripMs === 0 ? rt : workerRoundTripMs * 0.9 + rt * 0.1;
          }
          if (running && detector === 'worker') {
            processDetection(msg.timestamp, msg.faceFound, msg.score, msg.matrix);
            scheduleNextWorkerFrame();
          }
          break;
        case 'detect-error':
          workerBusy = false;
          if (running) reportDetectionError(msg.reason);
          break;
      }
    };
    w.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      if (!settled) {
        settle(false, event.message);
        return;
      }
      // The worker died while running: switch to the main-thread detector.
      console.info('[vision] worker crashed, switching to main-thread detection:', event.message);
      terminateWorker();
      void fallBackToMainThread();
    };

    sendToWorker({ type: 'init', wasmPath: WASM_PATH, modelPath: MODEL_PATH, delegate: WORKER_DELEGATE });
  });
}

/**
 * Sends the next frame as soon as the worker is free (still at least
 * DETECTION_INTERVAL_MS after the previous one), instead of waiting for the next
 * detection-loop tick, which added up to a rendered frame to every round trip.
 */
function scheduleNextWorkerFrame(): void {
  if (videoEl === null) return;
  const video = videoEl;
  const wait = DETECTION_INTERVAL_MS - (performance.now() - lastDetectionMs);
  const send = (): void => {
    if (!running || detector !== 'worker' || workerBusy) return;
    lastDetectionMs = performance.now();
    detectInWorker(video, lastDetectionMs);
  };
  if (wait <= 0) send();
  else setTimeout(send, wait);
}

/** Grabs the current video frame and hands it to the worker (never queued). */
function detectInWorker(video: HTMLVideoElement, now: number): void {
  if (worker === null || workerBusy || video.readyState < 2) return;
  workerBusy = true;
  const target = worker;
  createImageBitmap(video).then(
    (bitmap) => {
      if (!running || worker !== target) {
        bitmap.close();
        workerBusy = false;
        return;
      }
      sendToWorker({ type: 'frame', bitmap, timestamp: now }, [bitmap]);
    },
    (err: unknown) => {
      workerBusy = false;
      reportDetectionError(errorText(err), err);
    },
  );
}

/** Used when the worker crashes mid-session: load the main-thread detector. */
async function fallBackToMainThread(): Promise<void> {
  detector = null;
  try {
    const lm = await createMainThreadLandmarker();
    if (!running) {
      lm.close();
      return;
    }
    faceLandmarker = lm;
    detector = 'main';
  } catch (err: unknown) {
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: errorText(err) });
  }
}

// ── Detection loop ────────────────────────────────────────────────────────────

/**
 * Detection loop — at most once per DETECTION_INTERVAL_MS via the setTimeout +
 * rAF pattern. Never awaits; with the worker, a busy worker means the cycle is
 * skipped rather than queued.
 */
function detectionLoop(video: HTMLVideoElement): void {
  if (!running) return;

  const now = performance.now();
  if (now - lastDetectionMs >= DETECTION_INTERVAL_MS) {
    if (detector === 'worker') {
      if (!workerBusy) {
        lastDetectionMs = now;
        detectInWorker(video, now);
      }
    } else if (detector === 'main') {
      lastDetectionMs = now;
      detectOnMainThread(video, now);
    }
  }

  // Yield to the render loop, then schedule the next detection.
  setTimeout(() => requestAnimationFrame(() => detectionLoop(video)), 0);
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Loads the face detector (worker first, main thread as fallback), opens the
 * camera, and starts the detection loop.
 *
 * On any failure (model load or camera permission) emits SENSOR_LOST and returns
 * without throwing, leaving the keyboard fallback active.
 */
export async function startVision(): Promise<void> {
  if (running) return;

  // REQ-01/REQ-03 — face detector: worker first, main-thread fallback
  let mode: 'worker' | 'main';
  if (!WORKER_DISABLED && typeof Worker !== 'undefined' && (await startWorker())) {
    mode = 'worker';
  } else {
    try {
      faceLandmarker = await createMainThreadLandmarker();
      mode = 'main';
    } catch (err: unknown) {
      console.info('[vision] model load failed:', err);
      eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: errorText(err) });
      return;
    }
  }

  const releaseDetector = (): void => {
    terminateWorker();
    faceLandmarker?.close();
    faceLandmarker = null;
  };

  // REQ-02 — Acquire camera stream
  let mediaStream: MediaStream;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ video: CAMERA_CONSTRAINTS });
    console.info('[vision] camera stream started');
  } catch (err: unknown) {
    console.info('[vision] camera stream failed:', err);
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: errorText(err) });
    releaseDetector();
    return;
  }

  // Hidden video element: the frame source for both detectors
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
    console.info('[vision] video.play() failed:', err);
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'camera', reason: `video.play: ${errorText(err)}` });
    mediaStream.getTracks().forEach((track) => track.stop());
    video.remove();
    releaseDetector();
    return;
  }

  // Commit state only after the detector, camera and video are all ready
  detector = mode;
  stream = mediaStream;
  videoEl = video;
  running = true;
  lastDetectionMs = 0;
  workerBusy = false;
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
 * Stops all video tracks, the detector and the detection loop.
 */
export function stopVision(): void {
  running = false;
  detector = null;

  if (stream !== null) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  videoEl?.remove();
  videoEl = null;

  terminateWorker();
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

/** Dev diagnostics: smoothed worker timings (0 when the worker isn't used). */
export function getVisionWorkerTiming(): { workMs: number; roundTripMs: number } {
  return { workMs: workerWorkMs, roundTripMs: workerRoundTripMs };
}

/** Which detector is running: 'worker', 'main' (fallback) or null. For dev tools. */
export function getVisionDetector(): 'worker' | 'main' | null {
  return detector;
}
