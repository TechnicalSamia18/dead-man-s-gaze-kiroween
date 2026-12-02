/**
 * Voice Controller — src/input/voice/voiceController.ts
 *
 * Single lifecycle entry point for voice input. Starts the mic first (so its
 * rms history is filling), then speech recognition. Both adapters report their
 * own failures as SENSOR_LOST and never throw, so startVoice() always resolves
 * and the keyboard fallback (started elsewhere) stays active.
 *
 * Calling startVoice() again recovers after a real failure: whichever adapter
 * a fatal error stopped is restarted, a suspended mic AudioContext is resumed,
 * and healthy adapters are left alone.
 */

import { getMicState, getPeakRms, resumeMic, startMic, stopMic } from './micAdapter';
import { getSpeechState, onHeard, startSpeech, stopSpeech } from './speechAdapter';
import type { HeardTranscript } from './speechAdapter';
import { planVoiceStart } from './voiceStartPlan';

export type { HeardTranscript } from './speechAdapter';

let started = false;

/**
 * SPELL_SPOKEN.volume = peak mic rms over this window. Chrome finalises a result
 * after the speaker stops, so the latest rms is ~0; ~1.5 s covers a spoken spell.
 */
const SPELL_VOLUME_WINDOW_MS = 1500;
const spellVolume = (): number => getPeakRms(SPELL_VOLUME_WINDOW_MS);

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
  if (plan.startSpeech) startSpeech(spellVolume);
}

/**
 * Calls `listener` with every speech recognition result (interim and final) and
 * how it matched. Any number of listeners; they are called in registration
 * order. Safe to call before `startVoice()`: nothing is delivered until
 * recognition runs. A listener that throws is logged and does not affect the
 * other listeners, recognition or SPELL_SPOKEN. Returns a function that removes
 * the listener (calling it again does nothing). Not part of the event contract.
 */
export function onSpeechHeard(listener: (heard: HeardTranscript) => void): () => void {
  return onHeard(listener);
}

/** Stops speech and mic and releases all browser resources. No-op if not started. */
export function stopVoice(): void {
  if (!started) return;
  stopSpeech();
  stopMic();
  started = false;
}
