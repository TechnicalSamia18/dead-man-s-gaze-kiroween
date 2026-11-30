/**
 * Voice Controller — src/input/voice/voiceController.ts
 *
 * Single lifecycle entry point for voice input. Starts the mic first (so
 * getLatestRms() is live), then speech recognition. Both adapters report their
 * own failures as SENSOR_LOST and never throw, so startVoice() always resolves
 * and the keyboard fallback (started elsewhere) stays active.
 */

import { getLatestRms, startMic, stopMic } from './micAdapter';
import { startSpeech, stopSpeech } from './speechAdapter';

let started = false;

/** Starts mic loudness tracking, then spell recognition. Second call is a no-op. */
export async function startVoice(): Promise<void> {
  if (started) return;
  started = true;
  await startMic();
  startSpeech(getLatestRms);
}

/** Stops speech and mic and releases all browser resources. No-op if not started. */
export function stopVoice(): void {
  if (!started) return;
  stopSpeech();
  stopMic();
  started = false;
}
