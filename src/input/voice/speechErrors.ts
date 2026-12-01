/**
 * Speech error classification — src/input/voice/speechErrors.ts
 *
 * Pure: decides what a SpeechRecognition `onerror` code means and how to react.
 * - routine:   Chrome reports normal conditions as errors too ('no-speech' after
 *              silence, 'aborted' when recognition restarts). onend restarts.
 * - transient: 'network'. Web Speech runs on the vendor's servers, so a brief
 *              network blip is common; retry with backoff before giving up.
 * - fatal:     speech input is genuinely unavailable; emit SENSOR_LOST and stop.
 * No browser APIs, so it can be tested without a microphone.
 */

export type SpeechErrorKind = 'routine' | 'transient' | 'fatal';

/** Error codes that mean speech input is genuinely unavailable. */
export const FATAL_SPEECH_ERRORS: ReadonlySet<string> = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  // Recognition can never work for this session; restarting would just loop.
  'language-not-supported',
]);

/** Error codes worth retrying with backoff before reporting SENSOR_LOST. */
export const TRANSIENT_SPEECH_ERRORS: ReadonlySet<string> = new Set(['network']);

/** Consecutive transient failures allowed; the next one reports SENSOR_LOST and stops. */
export const MAX_TRANSIENT_FAILURES = 3;
/** Backoff before retry n (1-based): BASE × 2^(n−1), i.e. 1 s, 2 s, 4 s, … */
export const TRANSIENT_RETRY_BASE_MS = 1000;

export function classifySpeechError(error: string): SpeechErrorKind {
  if (FATAL_SPEECH_ERRORS.has(error)) return 'fatal';
  if (TRANSIENT_SPEECH_ERRORS.has(error)) return 'transient';
  return 'routine';
}

/** True if this code should emit SENSOR_LOST immediately and stop recognition. */
export function isFatalSpeechError(error: string): boolean {
  return classifySpeechError(error) === 'fatal';
}

/**
 * Error codes that prove the speech service was reachable (so they reset the
 * consecutive transient-failure count): 'no-speech' means the service listened
 * and heard nothing.
 */
export const SERVICE_REACHABLE_ERRORS: ReadonlySet<string> = new Set(['no-speech']);

/**
 * Consecutive transient-failure count after an onerror with this code:
 * transient codes add one, codes that prove the service is reachable reset it
 * to 0, and anything else leaves it unchanged. (A recognition result also
 * resets it to 0; that happens in the adapter's onresult.)
 */
export function updateTransientFailures(current: number, error: string): number {
  if (classifySpeechError(error) === 'transient') return current + 1;
  if (SERVICE_REACHABLE_ERRORS.has(error)) return 0;
  return current;
}

export type TransientRetryDecision =
  | { action: 'retry'; delayMs: number }
  | { action: 'give-up' };

/**
 * What to do after the `consecutiveFailures`-th transient failure in a row
 * (1-based; reset to 0 by any successful result). Failures 1 … MAX−1 retry after
 * BASE × 2^(n−1) ms; failure MAX (and beyond) gives up.
 */
export function decideTransientRetry(consecutiveFailures: number): TransientRetryDecision {
  if (consecutiveFailures >= MAX_TRANSIENT_FAILURES) return { action: 'give-up' };
  const n = Math.max(1, Math.floor(consecutiveFailures));
  return { action: 'retry', delayMs: TRANSIENT_RETRY_BASE_MS * 2 ** (n - 1) };
}
