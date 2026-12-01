/**
 * Calibration orchestrator — runs a ~6 s measurement routine and emits CALIBRATION_DONE.
 *
 * Phases:
 *   IDLE                 Initial state; calibration has never run.
 *   OPEN_EYES  (0–2 s)   Player holds eyes open; collect open-eye scores.
 *   BLINK_NOW  (2–5 s)   Player blinks slowly 3×; collect closure peaks.
 *   DONE       (>5 s)    Thresholds computed, CALIBRATION_DONE emitted.
 *
 * Lane: Senses (src/input/calibration/)
 * No Three.js, no game logic, no DOM beyond performance.now().
 */

import { eventBus } from '../events';
import { DEFAULT_CLOSE_THRESHOLD, DEFAULT_OPEN_THRESHOLD } from '../vision/blinkReducer';
import { setThresholds } from '../vision/visionAdapter';

// ── Phase durations (ms) ──────────────────────────────────────────────────────
const PHASE_1_END_MS = 2000; // 0–2 s: open eyes
const PHASE_2_END_MS = 5000; // 2–5 s: deliberate blinks (3 s window)
// Phase 3 fires after PHASE_2_END_MS; purely computed, no score collection

// ── Minimum sample counts for valid calibration ───────────────────────────────
const MIN_OPEN_SAMPLES = 10;
const MIN_CLOSED_PEAKS = 3; // player asked to blink 3 times

// ── Minimum signal separation to trust computed thresholds ───────────────────
// If closedMean - openMean is below this value (glasses glare, dim light,
// half-hearted blinks) the formula collapses and we fall back to defaults.
const MIN_CALIBRATION_SEPARATION = 0.15;

// ── Phase label exposed to the World lane's calibration screen ────────────────
// IDLE is the initial state, so a calibration screen can't mistake "never ran" for DONE.
export type CalibrationPhase = 'IDLE' | 'OPEN_EYES' | 'BLINK_NOW' | 'DONE';

// ── Module-level state ────────────────────────────────────────────────────────
let calibrating = false;
let startMs = 0;
let currentPhase: CalibrationPhase = 'IDLE';

/** Phase 1 raw scores collected during the open-eye window. */
const openScores: number[] = [];

/** Phase 2: peak blink score currently in progress (null = eye is open). */
let currentClosurePeak: number | null = null;

/** Phase 2: peak score of each completed closure. */
const closurePeaks: number[] = [];

// ── Pure threshold computation ────────────────────────────────────────────────

export interface ThresholdResult {
  blinkThreshold: number;
  noiseFloor: number;
  openThreshold: number;
  usedDefaults: boolean;
}

/**
 * Pure function — computes calibrated thresholds from collected samples.
 * Falls back to defaults when either array is too short.
 * Exported so it can be unit-tested without running the full routine.
 */
export function computeThresholds(
  openScoresSample: number[],
  closedPeaksSample: number[],
): ThresholdResult {
  if (openScoresSample.length < MIN_OPEN_SAMPLES || closedPeaksSample.length < MIN_CLOSED_PEAKS) {
    return {
      blinkThreshold: DEFAULT_CLOSE_THRESHOLD,
      noiseFloor: DEFAULT_OPEN_THRESHOLD,
      openThreshold: DEFAULT_OPEN_THRESHOLD,
      usedDefaults: true,
    };
  }

  const openMean = mean(openScoresSample);
  const closedMean = mean(closedPeaksSample);

  if (closedMean - openMean < MIN_CALIBRATION_SEPARATION) {
    // Insufficient signal separation — fall back to defaults
    return {
      blinkThreshold: DEFAULT_CLOSE_THRESHOLD,
      noiseFloor: DEFAULT_OPEN_THRESHOLD,
      openThreshold: DEFAULT_OPEN_THRESHOLD,
      usedDefaults: true,
    };
  }

  const blinkThreshold = (openMean + closedMean) / 2;
  const noiseFloor = openMean;
  const openThreshold = noiseFloor + (blinkThreshold - noiseFloor) * 0.4;

  return { blinkThreshold, noiseFloor, openThreshold, usedDefaults: false };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function resetState(): void {
  calibrating = false;
  startMs = 0;
  currentPhase = 'IDLE';
  openScores.length = 0;
  closurePeaks.length = 0;
  currentClosurePeak = null;
}

function finishCalibration(): void {
  calibrating = false;
  currentPhase = 'DONE';

  const result = computeThresholds(openScores, closurePeaks);
  setThresholds(result.blinkThreshold, result.openThreshold);
  eventBus.emit({ type: 'CALIBRATION_DONE', blinkThreshold: result.blinkThreshold, noiseFloor: result.noiseFloor });
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns the current calibration phase so the World lane's UI can show the right prompt.
 * Returns 'IDLE' before calibration has ever run and 'DONE' once it has finished.
 */
export function getCalibrationPhase(): CalibrationPhase {
  return currentPhase;
}

/** The running calibration, so a second call can wait on it instead of resolving early. */
let inFlight: Promise<void> | null = null;

/**
 * Starts the calibration routine. Resolves after ~5 s, once CALIBRATION_DONE has been emitted.
 * A second call while already running does not start a new routine; it returns the same
 * promise, so it also resolves only after CALIBRATION_DONE. (Previously it resolved
 * immediately, which let callers report "finished" before any CALIBRATION_DONE.)
 */
export function startCalibration(): Promise<void> {
  if (inFlight !== null) return inFlight;

  resetState();
  calibrating = true;
  startMs = performance.now();
  currentPhase = 'OPEN_EYES';

  inFlight = new Promise<void>((resolve, reject) => {
    const intervalId = setInterval(() => {
      const elapsed = performance.now() - startMs;

      // Transition to BLINK_NOW when Phase 1 ends
      if (elapsed >= PHASE_1_END_MS && currentPhase === 'OPEN_EYES') {
        currentPhase = 'BLINK_NOW';
      }

      // Finalise when Phase 2 ends
      if (elapsed >= PHASE_2_END_MS && currentPhase === 'BLINK_NOW') {
        clearInterval(intervalId);
        try {
          finishCalibration();
          resolve();
        } catch (err: unknown) {
          // Never resolve without CALIBRATION_DONE having been emitted.
          reject(err instanceof Error ? err : new Error(String(err)));
        } finally {
          inFlight = null;
        }
      }
    }, 50);
  });
  return inFlight;
}

/**
 * Receives a blink score for the current frame from the vision adapter.
 * Must be called by visionAdapter each detection cycle while calibration is running.
 * No-ops when calibration is not running.
 */
export function onCalibrationSample(score: number): void {
  if (!calibrating) return;

  const elapsed = performance.now() - startMs;

  if (elapsed < PHASE_1_END_MS) {
    // Phase 1 — collect open-eye scores
    openScores.push(score);
  } else if (elapsed < PHASE_2_END_MS) {
    // Phase 2 — detect closures using the provisional threshold and track peaks
    if (score >= DEFAULT_CLOSE_THRESHOLD) {
      // Eye provisionally closed — extend peak for this closure
      if (currentClosurePeak === null || score > currentClosurePeak) {
        currentClosurePeak = score;
      }
    } else {
      // Eye provisionally open — close out any in-progress closure
      if (currentClosurePeak !== null) {
        closurePeaks.push(currentClosurePeak);
        currentClosurePeak = null;
      }
    }
  }
  // Phase 3 (elapsed >= PHASE_2_END_MS): no score collection; timer handles finalisation
}
