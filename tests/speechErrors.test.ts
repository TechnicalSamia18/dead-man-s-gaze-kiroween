/**
 * Tests for src/input/voice/speechErrors.ts
 * Pure logic only: how SpeechRecognition error codes are classified, and the
 * backoff policy for transient ('network') failures.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  FATAL_SPEECH_ERRORS,
  MAX_TRANSIENT_FAILURES,
  TRANSIENT_RETRY_BASE_MS,
  classifySpeechError,
  decideTransientRetry,
  isFatalSpeechError,
  updateTransientFailures,
} from '../src/input/voice/speechErrors';

describe('classifySpeechError', () => {
  it.each(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'])(
    'treats "%s" as fatal (SENSOR_LOST, stop)',
    (code) => {
      expect(classifySpeechError(code)).toBe('fatal');
      expect(isFatalSpeechError(code)).toBe(true);
    },
  );

  it('treats "network" as transient (retry with backoff), not fatal', () => {
    expect(classifySpeechError('network')).toBe('transient');
    expect(isFatalSpeechError('network')).toBe(false);
  });

  it.each(['no-speech', 'aborted', '', 'something-new'])(
    'treats "%s" as routine so onend can auto-restart',
    (code) => {
      expect(classifySpeechError(code)).toBe('routine');
      expect(isFatalSpeechError(code)).toBe(false);
    },
  );

  it('is case-sensitive, matching the exact codes Chrome reports', () => {
    expect(classifySpeechError('NOT-ALLOWED')).toBe('routine');
    expect(classifySpeechError('NETWORK')).toBe('routine');
  });

  it('has exactly the four fatal codes', () => {
    expect([...FATAL_SPEECH_ERRORS].sort()).toEqual(
      ['audio-capture', 'language-not-supported', 'not-allowed', 'service-not-allowed'],
    );
  });
});

describe('decideTransientRetry', () => {
  it('retries after 1 s on the first failure and 2 s on the second', () => {
    expect(decideTransientRetry(1)).toEqual({ action: 'retry', delayMs: 1000 });
    expect(decideTransientRetry(2)).toEqual({ action: 'retry', delayMs: 2000 });
  });

  it('gives up on the third consecutive failure', () => {
    expect(MAX_TRANSIENT_FAILURES).toBe(3);
    expect(decideTransientRetry(3)).toEqual({ action: 'give-up' });
    expect(decideTransientRetry(10)).toEqual({ action: 'give-up' });
  });

  it('retries with doubling, positive delays below the limit and gives up at or above it', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), (n) => {
        const d = decideTransientRetry(n);
        if (n >= MAX_TRANSIENT_FAILURES) return d.action === 'give-up';
        return d.action === 'retry' && d.delayMs === TRANSIENT_RETRY_BASE_MS * 2 ** (n - 1) && d.delayMs > 0;
      }),
    );
  });
});

describe('updateTransientFailures', () => {
  it('counts consecutive network failures', () => {
    expect(updateTransientFailures(0, 'network')).toBe(1);
    expect(updateTransientFailures(2, 'network')).toBe(3);
  });

  it('resets on "no-speech", which proves the service is reachable', () => {
    expect(updateTransientFailures(2, 'no-speech')).toBe(0);
  });

  it('so network, no-speech, network, network never reaches the give-up count', () => {
    let n = 0;
    for (const code of ['network', 'no-speech', 'network', 'network']) {
      n = updateTransientFailures(n, code);
    }
    expect(n).toBe(2);
    expect(decideTransientRetry(n).action).toBe('retry');
  });

  it('leaves the count unchanged for other routine and fatal codes', () => {
    expect(updateTransientFailures(2, 'aborted')).toBe(2);
    expect(updateTransientFailures(2, 'something-new')).toBe(2);
    expect(updateTransientFailures(2, 'not-allowed')).toBe(2);
  });
});
