/**
 * Voice Controller — src/input/voice/voiceController.ts
 *
 * Single lifecycle entry point for voice input. Starts the mic first (so
 * getLatestRms() is live), then speech recognition. Both adapters report their
 * own failures as SENSOR_LOST and never throw, so startVoice() always resolves
 * and the keyboard fallback (started elsewhere) stays active.
 *
 * Calling startVoice() again recovers after a real failure: whichever adapter
 * a fatal error stopped is restarted, a suspended mic AudioContext is resumed,
 * and healthy adapters are left alone.
 */

import { getLatestRms, getMicState, resumeMic, startMic, stopMic } from './micAdapter';
import { getSpeechState, startSpeech, stopSpeech } from './speechAdapter';
import { planVoiceStart } from './voiceStartPlan';

let started = false;

/**
 * Starts mic loudness tracking, then spell recognition. If voice is already
 * started, restarts only an adapter that a real failure stopped and resumes a
 * suspended mic; when everything is healthy this is a no-op.
 */
export async function startVoice(): Promise<void> {
  const plan = planVoiceStart(started, getMicState(), getSpeechState());
  started = true;
  // No await before startMic()/resumeMic(): both must touch the AudioContext
  // inside the caller's user gesture.
  if (plan.startMic) await startMic();
  else if (plan.resumeMic) await resumeMic();
  if (plan.startSpeech) startSpeech(getLatestRms);
}

/** Stops speech and mic and releases all browser resources. No-op if not started. */
export function stopVoice(): void {
  if (!started) return;
  stopSpeech();
  stopMic();
  started = false;
}
