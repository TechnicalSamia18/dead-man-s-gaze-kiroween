/**
 * Tests for src/input/voice/voiceStartPlan.ts
 * Pure logic only: which adapters startVoice() (re)starts.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { planVoiceStart } from '../src/input/voice/voiceStartPlan';
import type { MicState, SpeechState } from '../src/input/voice/voiceStartPlan';

const MIC_STATES: MicState[] = ['idle', 'starting', 'running', 'suspended', 'failed'];
const SPEECH_STATES: SpeechState[] = ['idle', 'running', 'failed', 'unsupported'];
const micState = fc.constantFrom(...MIC_STATES);
const speechState = fc.constantFrom(...SPEECH_STATES);

describe('planVoiceStart — unit cases', () => {
  it('starts both adapters on the first call', () => {
    expect(planVoiceStart(false, 'idle', 'idle')).toEqual({ startMic: true, resumeMic: false, startSpeech: true });
  });

  it('is a no-op when already started and everything is healthy', () => {
    expect(planVoiceStart(true, 'running', 'running')).toEqual({ startMic: false, resumeMic: false, startSpeech: false });
  });

  it('restarts only speech after a fatal speech error', () => {
    expect(planVoiceStart(true, 'running', 'failed')).toEqual({ startMic: false, resumeMic: false, startSpeech: true });
  });

  it('restarts only the mic after the mic failed', () => {
    expect(planVoiceStart(true, 'failed', 'running')).toEqual({ startMic: true, resumeMic: false, startSpeech: false });
  });

  it('restarts both when both failed (e.g. permission denied, then granted)', () => {
    expect(planVoiceStart(true, 'failed', 'failed')).toEqual({ startMic: true, resumeMic: false, startSpeech: true });
  });

  it('does not retry speech when the browser has no SpeechRecognition', () => {
    expect(planVoiceStart(true, 'running', 'unsupported')).toEqual({ startMic: false, resumeMic: false, startSpeech: false });
  });

  it('resumes a suspended mic instead of restarting it', () => {
    expect(planVoiceStart(true, 'suspended', 'running')).toEqual({ startMic: false, resumeMic: true, startSpeech: false });
  });

  it('resumes a suspended mic and restarts failed speech in the same call', () => {
    expect(planVoiceStart(true, 'suspended', 'failed')).toEqual({ startMic: false, resumeMic: true, startSpeech: true });
  });

  it('does not start a second mic while the first is still starting', () => {
    expect(planVoiceStart(true, 'starting', 'idle')).toEqual({ startMic: false, resumeMic: false, startSpeech: false });
  });
});

describe('planVoiceStart — properties', () => {
  it('never both restarts and resumes the mic', () => {
    fc.assert(
      fc.property(fc.boolean(), micState, speechState, (started, mic, speech) => {
        const plan = planVoiceStart(started, mic, speech);
        return !(plan.startMic && plan.resumeMic);
      }),
    );
  });

  it('never restarts an adapter that has not failed once voice is started', () => {
    fc.assert(
      fc.property(micState, speechState, (mic, speech) => {
        const plan = planVoiceStart(true, mic, speech);
        return (
          plan.startMic === (mic === 'failed') &&
          plan.resumeMic === (mic === 'suspended') &&
          plan.startSpeech === (speech === 'failed')
        );
      }),
    );
  });

  it('always starts both adapters when voice has not been started', () => {
    fc.assert(
      fc.property(micState, speechState, (mic, speech) => {
        const plan = planVoiceStart(false, mic, speech);
        return plan.startMic && !plan.resumeMic && plan.startSpeech;
      }),
    );
  });
});
