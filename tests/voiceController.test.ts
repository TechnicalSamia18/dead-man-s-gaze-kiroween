/**
 * Tests for the onSpeechHeard API in src/input/voice/voiceController.ts
 * Validates: spell-feedback requirement REQ-09 (supported API; works before startVoice).
 *
 * Delivery of real speech results needs a browser. Order, removal, re-entrancy and
 * error isolation are covered in listenerSet.test.ts; this file checks the public
 * API shape and that the module imports without browser globals.
 */
import { describe, it, expect } from 'vitest';
import { onSpeechHeard, startVoice, stopVoice } from '../src/input/voice/voiceController';
import type { HeardTranscript } from '../src/input/voice/voiceController';

describe('onSpeechHeard', () => {
  it('returns an unsubscribe function that can be called more than once', () => {
    const off = onSpeechHeard(() => {});
    expect(typeof off).toBe('function');
    expect(() => {
      off();
      off();
    }).not.toThrow();
  });

  it('accepts several listeners before startVoice() has run', () => {
    const received: HeardTranscript[] = [];
    const offA = onSpeechHeard((heard) => received.push(heard));
    const offB = onSpeechHeard((heard) => received.push(heard));
    expect(received).toEqual([]);
    offA();
    offB();
  });

  it('exports startVoice and stopVoice unchanged', () => {
    expect(typeof startVoice).toBe('function');
    expect(typeof stopVoice).toBe('function');
  });
});
