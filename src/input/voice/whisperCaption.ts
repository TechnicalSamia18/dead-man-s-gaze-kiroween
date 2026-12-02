/**
 * Whisper Caption — src/input/voice/whisperCaption.ts
 *
 * Pure decisions for the "what the mic heard" line: how heard words are
 * normalised, which caption shows, and how long it lives. No DOM, no eventBus,
 * no clock: the caller passes `now`. The HUD only applies the result.
 *
 * Rules:
 *   - One caption at a time. The newest heard result replaces the older one,
 *     interim updates included.
 *   - A result that already cast a spell (`alreadyCast`) never changes it, so
 *     the tail of a cast utterance cannot overwrite the tint of the spell.
 *   - A match keeps the heard words and tints them in the spell's colour. The
 *     spell's name is not shown here; the HUD's spell caption names it.
 *   - A final result that matched nothing fades quickly and dimly.
 */
import { SPELLS } from '../../config/spells';
import type { SpellId } from '../events';

export type WhisperKind = 'heard' | 'matched' | 'unmatched';

export interface WhisperCaption {
  /** Increases by one on every replacement; unchanged captions keep it. */
  readonly seq: number;
  readonly kind: WhisperKind;
  /** Already formatted, e.g. "…be gone…". */
  readonly text: string;
  /** The spell's colour for 'matched', otherwise null. */
  readonly color: string | null;
  /** Opacity (0–1) while visible. */
  readonly opacity: number;
  /** Milliseconds fully shown after `shownAt`. */
  readonly holdMs: number;
  /** Milliseconds fading out after the hold. */
  readonly fadeMs: number;
  /** The `now` the reducer was given when this caption was made. */
  readonly shownAt: number;
}

/** Structural subset of the speech adapter's HeardTranscript. */
export interface WhisperInput {
  readonly transcript: string;
  readonly isFinal: boolean;
  readonly match: { readonly spellId: SpellId } | null;
  readonly alreadyCast: boolean;
}

/** Longest caption, in characters (code points). Newest words are kept. */
export const WHISPER_MAX_CHARS = 48;

/**
 * Caption timings and brightness. They live here, not in src/config/constants.ts,
 * because that file is a shared contract between the two lanes and these values
 * belong to the voice feedback alone (the same arrangement as the default blink
 * thresholds in blinkReducer.ts). They stay here.
 */
export const WHISPER_TIMING = {
  heard: { opacity: 0.45, holdMs: 2000, fadeMs: 600 },
  matched: { opacity: 1, holdMs: 900, fadeMs: 700 },
  unmatched: { opacity: 0.22, holdMs: 400, fadeMs: 400 },
} as const;

const ELLIPSIS = '…';

function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

/**
 * Lowercase, keep only letters, digits, combining marks, apostrophes and
 * single spaces, trim. If longer than `maxChars` code points, whole words are
 * dropped from the start so the newest words stay; one over-long word keeps its
 * last `maxChars` code points. Idempotent.
 */
export function normaliseHeard(raw: string, maxChars: number): string {
  if (!(maxChars >= 1)) return '';
  const cleaned = raw
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[^\p{L}\p{N}\p{M}' ]/gu, ' ')
    .replace(/ +/g, ' ')
    .trim();
  if (codePointLength(cleaned) <= maxChars) return cleaned;

  const words = cleaned.split(' ');
  let start = 0;
  while (start < words.length - 1 && codePointLength(words.slice(start).join(' ')) > maxChars) {
    start += 1;
  }
  const kept = words.slice(start).join(' ');
  if (codePointLength(kept) <= maxChars) return kept;
  // A single word longer than the limit: keep its end.
  return Array.from(kept).slice(-maxChars).join('');
}

/** Wraps text in ellipses ("…text…"); empty text gives an empty string. */
export function formatWhisper(text: string): string {
  return text === '' ? '' : `${ELLIPSIS}${text}${ELLIPSIS}`;
}

/**
 * Decides the caption after one heard result. Returns `prev` itself (same
 * object) when nothing should change.
 */
export function reduceWhisper(
  prev: WhisperCaption | null,
  heard: WhisperInput,
  now: number,
): WhisperCaption | null {
  // The tail of an utterance that already cast a spell.
  if (heard.alreadyCast) return prev;
  const text = normaliseHeard(heard.transcript, WHISPER_MAX_CHARS);
  if (text === '') return prev;

  let kind: WhisperKind;
  let color: string | null;
  if (heard.match !== null) {
    kind = 'matched';
    color = SPELLS[heard.match.spellId].color;
  } else {
    kind = heard.isFinal ? 'unmatched' : 'heard';
    color = null;
  }
  const timing = WHISPER_TIMING[kind];
  return {
    seq: (prev === null ? 0 : prev.seq) + 1,
    kind,
    text: formatWhisper(text),
    color,
    opacity: timing.opacity,
    holdMs: timing.holdMs,
    fadeMs: timing.fadeMs,
    shownAt: now,
  };
}

// ── Screen-reader announcements ───────────────────────────────────────────────
// The visible whisper line is aria-live="off" (interim updates would be read out
// over and over). A separate visually hidden live region is updated once per
// utterance, from the final result only.

/** How long a recognised spell is remembered while waiting for its final result. */
export const ANNOUNCE_PENDING_MS = 5000;
/** Longest announced transcript, in characters (code points). */
export const ANNOUNCE_MAX_CHARS = 120;

export interface AnnounceState {
  /** A spell recognised earlier in the current utterance, not yet announced. */
  readonly spellId: SpellId | null;
  /** When it was recognised (the reducer's `now`). */
  readonly at: number;
}

export const NO_ANNOUNCE: AnnounceState = { spellId: null, at: 0 };

export interface AnnounceResult {
  readonly state: AnnounceState;
  /** Text for the live region, or null when nothing should be announced now. */
  readonly text: string | null;
}

/**
 * Decides what a screen reader should hear. Interim results never announce.
 * A final result announces the normalised heard words, plus the spell name if a
 * spell was recognised in this utterance. A spell is usually recognised on an
 * interim result and the final result then arrives marked `alreadyCast`, so the
 * spell is remembered (for ANNOUNCE_PENDING_MS) until the final result.
 */
export function reduceAnnouncement(
  prev: AnnounceState,
  heard: WhisperInput,
  now: number,
): AnnounceResult {
  let spellId: SpellId | null =
    prev.spellId !== null && now - prev.at <= ANNOUNCE_PENDING_MS ? prev.spellId : null;
  let at = prev.at;
  if (heard.match !== null) {
    spellId = heard.match.spellId;
    at = now;
  }
  if (!heard.isFinal) {
    return { state: spellId === null ? NO_ANNOUNCE : { spellId, at }, text: null };
  }
  const words = normaliseHeard(heard.transcript, ANNOUNCE_MAX_CHARS);
  const spell = spellId === null ? '' : `Spell: ${SPELLS[spellId].label.toLowerCase()}.`;
  let text: string | null = null;
  if (words !== '' && spell !== '') text = `${words}. ${spell}`;
  else if (words !== '') text = words;
  else if (spell !== '') text = spell;
  return { state: NO_ANNOUNCE, text };
}

export type WhisperPhase = 'visible' | 'fading' | 'gone';

/** Where a caption is in its life at time `now`. `null` is 'gone'. */
export function whisperPhase(caption: WhisperCaption | null, now: number): WhisperPhase {
  if (caption === null) return 'gone';
  const elapsed = now - caption.shownAt;
  if (elapsed < caption.holdMs) return 'visible';
  if (elapsed < caption.holdMs + caption.fadeMs) return 'fading';
  return 'gone';
}
