/**
 * Voice start planning — src/input/voice/voiceStartPlan.ts
 *
 * Pure: decides which adapters startVoice() must (re)start, given whether
 * voice is already marked started and each adapter's current state. Lets
 * startVoice() recover after a fatal error without restarting anything that
 * is healthy. No browser APIs, so it can be tested without a microphone.
 */

/**
 * Mic adapter lifecycle. 'failed' = getUserMedia was rejected.
 * 'suspended' = mic is running but its AudioContext is suspended (reads zeros).
 */
export type MicState = 'idle' | 'starting' | 'running' | 'suspended' | 'failed';

/**
 * Speech adapter lifecycle. 'failed' = stopped by a fatal onerror code.
 * 'unsupported' = no SpeechRecognition in this browser; retrying cannot help.
 */
export type SpeechState = 'idle' | 'running' | 'failed' | 'unsupported';

export interface VoiceStartPlan {
  startMic: boolean;
  /** Call resume() on the existing, suspended AudioContext. */
  resumeMic: boolean;
  startSpeech: boolean;
}

export function planVoiceStart(
  started: boolean,
  mic: MicState,
  speech: SpeechState,
): VoiceStartPlan {
  if (!started) return { startMic: true, resumeMic: false, startSpeech: true };
  // Already started: restart only what a real failure stopped, and resume a
  // suspended mic. Healthy, starting or unsupported adapters are left alone,
  // so a second call on a healthy voice system is a no-op.
  return {
    startMic: mic === 'failed',
    resumeMic: mic === 'suspended',
    startSpeech: speech === 'failed',
  };
}
