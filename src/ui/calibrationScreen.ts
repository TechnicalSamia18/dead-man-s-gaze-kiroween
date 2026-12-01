/**
 * src/ui/calibrationScreen.ts
 * The calibration, told as part of the story: the gate has slammed, and a
 * whisper tells you to stand still and let your eyes adjust. Underneath, the
 * Senses lane's startCalibration() is measuring your open-eye and blink scores.
 *
 * If the camera never came up (denied, missing, no face), there is nothing to
 * measure: one line of text, then the game starts on keyboard.
 * Either way CALIBRATION_DONE reaches the event bus and the vigil begins.
 */

import { eventBus } from '../input/events';
import { startCalibration, getCalibrationPhase } from '../input/calibration/calibration';
import type { CalibrationPhase } from '../input/calibration/calibration';

const LINES: Record<CalibrationPhase, string> = {
  IDLE: 'The gate is sealed.',
  OPEN_EYES: 'Stand still. Keep your eyes open… let them adjust to the dark.',
  BLINK_NOW: 'Now blink. Slowly. Three times.',
  DONE: 'They are already watching.',
};
const NO_CAMERA_LINE = 'Your senses fail you. You must rely on instinct.';
const NO_CAMERA_HOLD_MS = 2600;
const DONE_HOLD_MS = 1600;

/**
 * Runs once, after the gate slams. `cameraAvailable` is checked at the start:
 * the camera prompt was shown while the gate was opening.
 */
export async function runCalibration(root: HTMLElement, cameraAvailable: boolean): Promise<void> {
  const el = document.createElement('div');
  el.className = 'calibration-whisper';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  root.appendChild(el);
  const show = (text: string): void => {
    if (el.textContent === text) return;
    el.classList.remove('show');
    void el.offsetWidth; // restart the fade
    el.textContent = text;
    el.classList.add('show');
  };

  try {
    if (!cameraAvailable) {
      show(NO_CAMERA_LINE);
      await wait(NO_CAMERA_HOLD_MS);
      eventBus.emit({ type: 'CALIBRATION_DONE', blinkThreshold: 0.5, noiseFloor: 0.25 });
      return;
    }

    show(LINES.IDLE);
    const finished = startCalibration();
    const ticker = window.setInterval(() => show(LINES[getCalibrationPhase()]), 100);
    try {
      await finished; // emits CALIBRATION_DONE itself
    } finally {
      window.clearInterval(ticker);
    }
    show(LINES.DONE);
    await wait(DONE_HOLD_MS);
  } catch {
    // Calibration failed outright — never leave the player stuck at the gate.
    eventBus.emit({ type: 'CALIBRATION_DONE', blinkThreshold: 0.5, noiseFloor: 0.25 });
  } finally {
    el.classList.add('gone');
    window.setTimeout(() => el.remove(), 1500);
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
