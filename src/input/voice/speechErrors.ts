/**
 * Speech error classification — src/input/voice/speechErrors.ts
 *
 * Pure: decides whether a SpeechRecognition `onerror` code means the mic is
 * really lost. Chrome reports routine conditions as errors too ('no-speech'
 * after a stretch of silence, 'aborted' when recognition restarts); those must
 * not surface as SENSOR_LOST, and onend's auto-restart handles them.
 * No browser APIs, so it can be tested without a microphone.
 */

/** Error codes that mean speech input is genuinely unavailable. */
export const FATAL_SPEECH_ERRORS: ReadonlySet<string> = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  'network',
  // Recognition can never work for this session; restarting would just loop.
  'language-not-supported',
]);

/** True if this `SpeechRecognitionErrorEvent.error` code should emit SENSOR_LOST. */
export function isFatalSpeechError(error: string): boolean {
  return FATAL_SPEECH_ERRORS.has(error);
}
