/**
 * Speech Adapter — src/input/voice/speechAdapter.ts
 *
 * Owns the Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`).
 * Feeds the newest result's top transcript to the pure spell matcher and emits
 * SPELL_SPOKEN, deduplicated per result index so interim updates of one
 * utterance cast the spell only once. Emits SENSOR_LOST on failure.
 *
 * Chrome/Edge only. Note: Web Speech sends audio to the browser vendor's
 * speech servers; it does not run on-device.
 */

import { eventBus } from '../events';
import { matchSpell } from './spellMatcher';
import type { SpellMatch } from './spellMatcher';
import { isFatalSpeechError } from './speechErrors';
import type { SpeechState } from './voiceStartPlan';

// Minimal local typings: the Web Speech API is not reliably present in the
// DOM lib, and webkitSpeechRecognition never is.
interface SpeechAlternativeLike {
  readonly transcript: string;
}
interface SpeechResultLike {
  readonly [index: number]: SpeechAlternativeLike | undefined;
  readonly isFinal?: boolean;
}
interface SpeechResultEventLike {
  readonly resultIndex: number;
  readonly results: { readonly [index: number]: SpeechResultLike | undefined };
}
interface SpeechErrorEventLike {
  readonly error: string;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: SpeechErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
interface SpeechWindow {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

let recognition: SpeechRecognitionLike | null = null;
/** Set by stopSpeech() or a fatal error to suppress auto-restart in onend. */
let stopping = false;
/** Result indices that have already produced a SPELL_SPOKEN emission (this session). */
const emittedIndices = new Set<number>();
let state: SpeechState = 'idle';

// ── Dev-only transcript tap (not part of the eventBus contract) ──────────────

/** One speech recognition result as heard, for tuning KNOWN_VARIANTS. */
export interface HeardTranscript {
  transcript: string;
  isFinal: boolean;
  /** The spell it matched, or null. Always null when alreadyCast is true. */
  match: SpellMatch | null;
  /** True if this result index already cast a spell, so it was not re-matched. */
  alreadyCast: boolean;
}

let transcriptListener: ((heard: HeardTranscript) => void) | null = null;

/**
 * Dev tools only: receive every recognition result (interim and final) with its
 * match outcome. Pass null to remove. Does not affect SPELL_SPOKEN emission.
 */
export function setTranscriptListener(listener: ((heard: HeardTranscript) => void) | null): void {
  transcriptListener = listener;
}

/** Current lifecycle state; voiceController uses it to recover after a fatal error. */
export function getSpeechState(): SpeechState {
  return state;
}

/**
 * Starts continuous speech recognition. `getSpellVolume` supplies the loudness
 * attached to each SPELL_SPOKEN as `volume`: the controller passes the peak mic
 * rms over the utterance, since results arrive after the speaker has stopped.
 */
export function startSpeech(getSpellVolume: () => number): void {
  const speechWindow = window as unknown as SpeechWindow;
  const Ctor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
  if (!Ctor) {
    state = 'unsupported';
    eventBus.emit({
      type: 'SENSOR_LOST',
      sensor: 'mic',
      reason: 'SpeechRecognition not supported',
    });
    return;
  }

  stopping = false;
  // A new recognition session numbers its results from 0 again.
  emittedIndices.clear();
  const instance = new Ctor();
  instance.continuous = true;
  instance.interimResults = true;
  instance.lang = 'en-US';

  instance.onresult = (event) => {
    const result = event.results[event.resultIndex];
    const transcript = result?.[0]?.transcript;
    const isFinal = result?.isFinal === true;
    if (emittedIndices.has(event.resultIndex)) {
      // Already cast for this result: don't re-match (spec 3.2), just report it.
      if (transcript !== undefined) {
        transcriptListener?.({ transcript, isFinal, match: null, alreadyCast: true });
      }
      return;
    }
    if (transcript === undefined) return;
    const match = matchSpell(transcript);
    transcriptListener?.({ transcript, isFinal, match, alreadyCast: false });
    if (match !== null) {
      emittedIndices.add(event.resultIndex);
      eventBus.emit({
        type: 'SPELL_SPOKEN',
        spell: match.spellId,
        confidence: match.confidence,
        volume: getSpellVolume(),
      });
    }
  };

  instance.onerror = (event) => {
    // Routine codes ('no-speech' after silence, 'aborted' on restart) are not a
    // lost mic; onend fires next and auto-restarts recognition.
    if (!isFatalSpeechError(event.error)) return;
    if (recognition !== instance) return; // stale instance from an earlier session
    eventBus.emit({ type: 'SENSOR_LOST', sensor: 'mic', reason: event.error });
    // Restarting after a real failure (e.g. 'not-allowed') would just fail again
    // in a loop, emitting SENSOR_LOST each time. startVoice() can recover it.
    stopping = true;
    state = 'failed';
  };

  instance.onend = () => {
    // Only restart this instance, and only if it is still the current one; a
    // late onend from a replaced instance must not touch the new one.
    if (stopping || recognition !== instance) return;
    // Each restart is a new session whose result indices start at 0 again;
    // without this, spells at already-used indices would be silently dropped.
    emittedIndices.clear();
    instance.start();
  };

  recognition = instance;
  state = 'running';
  instance.start();
}

/** Stops recognition and resets deduplication state for a fresh session. */
export function stopSpeech(): void {
  stopping = true;
  emittedIndices.clear();
  recognition?.stop();
  recognition = null;
  state = 'idle';
}
