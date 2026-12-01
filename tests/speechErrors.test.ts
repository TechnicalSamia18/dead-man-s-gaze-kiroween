/**
 * Tests for src/input/voice/speechErrors.ts
 * Pure logic only: which SpeechRecognition error codes count as a lost mic.
 */

import { describe, expect, it } from 'vitest';
import { FATAL_SPEECH_ERRORS, isFatalSpeechError } from '../src/input/voice/speechErrors';

describe('isFatalSpeechError', () => {
  it.each(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported'])(
    'treats "%s" as a real failure (SENSOR_LOST)',
    (code) => {
      expect(isFatalSpeechError(code)).toBe(true);
    },
  );

  it.each(['no-speech', 'aborted'])(
    'ignores routine "%s" so onend can auto-restart',
    (code) => {
      expect(isFatalSpeechError(code)).toBe(false);
    },
  );

  it('ignores unknown or empty codes', () => {
    expect(isFatalSpeechError('')).toBe(false);
    expect(isFatalSpeechError('something-new')).toBe(false);
  });

  it('is case-sensitive, matching the exact codes Chrome reports', () => {
    expect(isFatalSpeechError('NOT-ALLOWED')).toBe(false);
  });

  it('has exactly the five fatal codes', () => {
    expect([...FATAL_SPEECH_ERRORS].sort()).toEqual(
      ['audio-capture', 'language-not-supported', 'network', 'not-allowed', 'service-not-allowed'],
    );
  });
});
