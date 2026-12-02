/**
 * Calibration orchestrator — runs a ~6 s measurement routine and emits CALIBRATION_DONE.
 *
 * Phases:
 *   IDLE                 Initial state; calibration has never run.
 *   OPEN_EYES  (0–3 s)   Player holds eyes open; collect open-eye scores.
 *   BLINK_NOW  (3–6 s)   Player blinks slowly 3×; collect closure peaks, detected
 *                        relative to the player's own open baseline.
 *   DONE       (>6 s)    Thresholds computed, CALIBRATION_DONE emitted.
 *
 * Lane: Senses (src/input/calibration/)
 * No Three.js, no game logic, no DOM beyond performance.now().
 */

import { eventBus } from '../events';
import { DEFAULT_CLOSE_THRESHOLD, DEFAULT_OPEN_THRESHOLD } from '../vision/blinkReducer';
// No import of visionAdapter: it imports this module (onCalibrationSample), so
// importing it back made a two-way cycle. The adapter registers a handler instead.

// ── Phase durations (ms) ──────────────────────────────────────────────────────
// OPEN_EYES is 3 s (was 2 s): the vision worker delivers ~8 detections/s, so 2 s
// gave only ~13 open samples against a minimum of 10, too close for slower machines.
export const PHASE_1_END_MS = 3000; // 0–3 s: open eyes
export const PHASE_2_END_MS = 6000; // 3–6 s: deliberate blinks (3 s window, unchanged)
// Phase 3 fires after PHASE_2_END_MS; purely computed, no score collection

// ── Minimum sample counts for valid calibration ───────────────────────────────
const MIN_OPEN_SAMPLES = 10;
// The player is asked to blink 3 times; allow one to be missed.
const MIN_CLOSED_PEAKS = 2;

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

/**
 * Phase 2 closure level: openMean + MIN_CALIBRATION_SEPARATION, fixed on the first
 * BLINK_NOW sample. null until then. Using the player's own baseline instead of
 * DEFAULT_CLOSE_THRESHOLD (0.5) matters: blinks that peak around 0.5 barely
 * crossed the default, so calibration missed them and fell back to that same default.
 */
let closureLevel: number | null = null;

/** Phase 2: peak blink score currently in progress (null = eye is open). */
let currentClosurePeak: number | null = null;

/** Phase 2: peak score of each completed closure. */
const closurePeaks: number[] = [];

/** Receives the new thresholds when calibration finishes (registered by visionAdapter). */
let thresholdHandler: ((closeThreshold: number, openThreshold: number) => void) | null = null;

/** Diagnostics from the last finished calibration; null until one has finished. */
let lastResult: CalibrationResult | null = null;

// ── Pure threshold computation ────────────────────────────────────────────────

/** Which fallback condition fired, if any. */
export type CalibrationFallback =
  | 'too-few-open-samples'
  | 'too-few-closure-peaks'
  | 'insufficient-separation';

export interface ThresholdResult {
  blinkThreshold: number;
  noiseFloor: number;
  openThreshold: number;
  usedDefaults: boolean;
  /** null when calibrated thresholds were used. */
  fallback: CalibrationFallback | null;
}

/** Diagnostics for the most recent calibration (not part of the event contract). */
export interface CalibrationResult extends ThresholdResult {
  openSampleCount: number;
  closurePeakCount: number;
  /** Mean open-eye score; NaN if no open samples were collected. */
  openMean: number;
  /** Mean closure peak; NaN if no closures were detected. */
  closedMean: number;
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
  if (openScoresSample.length < MIN_OPEN_SAMPLES) return defaults('too-few-open-samples');
  if (closedPeaksSample.length < MIN_CLOSED_PEAKS) return defaults('too-few-closure-peaks');

  const openMean = mean(openScoresSample);
  const closedMean = mean(closedPeaksSample);

  if (closedMean - openMean < MIN_CALIBRATION_SEPARATION) {
    // Insufficient signal separation — fall back to defaults
    return defaults('insufficient-separation');
  }

  const blinkThreshold = (openMean + closedMean) / 2;
  const noiseFloor = openMean;
  const openThreshold = noiseFloor + (blinkThreshold - noiseFloor) * 0.4;

  return { blinkThreshold, noiseFloor, openThreshold, usedDefaults: false, fallback: null };
}

function defaults(fallback: CalibrationFallback): ThresholdResult {
  return {
    blinkThreshold: DEFAULT_CLOSE_THRESHOLD,
    noiseFloor: DEFAULT_OPEN_THRESHOLD,
    openThreshold: DEFAULT_OPEN_THRESHOLD,
    usedDefaults: true,
    fallback,
  };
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
  closureLevel = null;
}

function finishCalibration(): void {
  calibrating = false;
  currentPhase = 'DONE';

  const result = computeThresholds(openScores, closurePeaks);
  lastResult = {
    ...result,
    openSampleCount: openScores.length,
    closurePeakCount: closurePeaks.length,
    openMean: openScores.length > 0 ? mean(openScores) : NaN,
    closedMean: closurePeaks.length > 0 ? mean(closurePeaks) : NaN,
  };
  console.info('[calibration] result', lastResult);
  thresholdHandler?.(result.blinkThreshold, result.openThreshold);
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

/**
 * Registers the function that applies new thresholds when calibration finishes
 * (visionAdapter passes its setThresholds). Replaces any previous handler; pass
 * null to clear it.
 */
export function setCalibrationThresholdHandler(
  handler: ((closeThreshold: number, openThreshold: number) => void) | null,
): void {
  thresholdHandler = handler;
}

/**
 * Diagnostics for the most recent finished calibration: sample counts, means and
 * which fallback condition fired (if any). null until a calibration has finished.
 * Does not change the CALIBRATION_DONE event contract.
 */
export function getLastCalibrationResult(): CalibrationResult | null {
  return lastResult;
}

/** The running calibration, so a second call can wait on it instead of resolving early. */
let inFlight: Promise<void> | null = null;

/**
 * Starts the calibration routine. Resolves after ~6 s, once CALIBRATION_DONE has been emitted.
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
    // Phase 2 — detect closures relative to the measured open baseline and track peaks.
    // With no open samples there is no baseline; computeThresholds will fall back
    // (too-few-open-samples) anyway, so the default is only a placeholder here.
    if (closureLevel === null) {
      closureLevel =
        openScores.length > 0 ? mean(openScores) + MIN_CALIBRATION_SEPARATION : DEFAULT_CLOSE_THRESHOLD;
    }
    if (score > closureLevel) {
      // Eye closed — start or extend this closure's peak
      if (currentClosurePeak === null || score > currentClosurePeak) {
        currentClosurePeak = score;
      }
    } else if (score < closureLevel && currentClosurePeak !== null) {
      // Eye back below the closure level — record the finished closure's peak
      closurePeaks.push(currentClosurePeak);
      currentClosurePeak = null;
    }
  }
  // Phase 3 (elapsed >= PHASE_2_END_MS): no score collection; timer handles finalisation
}
