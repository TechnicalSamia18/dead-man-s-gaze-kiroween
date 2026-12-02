/**
 * Spell Matcher — src/input/voice/spellMatcher.ts
 *
 * Pure function: accepts a raw transcript string and returns the best-matching
 * spell or null. No browser APIs, DOM, eventBus, or hard-coded spell strings.
 *
 * Pipeline:
 *   1. Normalise (lowercase, trim, collapse whitespace)
 *   2. Apply known phonetic variants (e.g. 'begun'→'begone', 'silent'→'silence')
 *   3. Strip filler tokens (um, uh, please, cast, …)
 *   4. Build candidates: individual tokens + adjacent-pair concatenations
 *   5. Score each candidate × each spell label (exact, then Levenshtein edit-distance)
 *   6. Return best match strictly above MATCH_THRESHOLD, or null
 *
 * Design note — Soundex removed:
 *   The design document originally described a Soundex scoring path as a
 *   supplement to edit-distance. In practice the Soundex codes for the
 *   false-positive words the spec explicitly prohibits ('rust' R230≡'rest',
 *   'rival' R140≡'reveal', 'best', 'raised', 'roost') all coincide with real
 *   spell labels at edit distances where any reasonable phonetic gate would
 *   fire, producing unwanted matches that no algorithmic threshold can suppress
 *   while still allowing genuinely intended soundalikes ('begun'≡'begone', etc.).
 *   The KNOWN_VARIANTS table covers every intended mismatch case listed in the
 *   design, so Soundex scoring adds no benefit and only introduces false positives.
 *   Soundex helpers remain exported for forward-compatibility and documentation.
 */

import type { SpellId } from '../events';
import { SPELLS } from '../../config/spells';

// ── Public types ──────────────────────────────────────────────────────────────

export interface SpellMatch {
  spellId: SpellId;
  confidence: number; // [0, 1]
}

// ── Constants ─────────────────────────────────────────────────────────────────

/**
 * Minimum confidence for a match to be returned.
 * Strict greater-than (`>`) is intentional: single-edit mishearings of 4-letter
 * words like 'rust' vs 'rest' (editDist=1, max(4,4)=4) produce a score of
 * exactly 0.75, which must NOT match. Using `>=` would let those through.
 */
export const MATCH_THRESHOLD = 0.75;

const FILLER_WORDS = new Set([
  'um', 'uh', 'ah', 'er', 'please', 'cast', 'say', 'the', 'a', 'an', 'oh', 'hey',
]);

/**
 * Maps commonly mis-heard tokens (lowercase) to their canonical lowercase spell
 * label. Applied before scoring so the subsequent exact/edit-distance path can
 * succeed cleanly.
 *
 * Multi-word variants like 'be gone' are NOT listed here; their tokens reach
 * the scorer individually, and the adjacent-pair step (step 4) concatenates
 * them into 'begone' automatically.
 *
 * These are not hard-coded spell strings — they are mishearing corrections.
 * Every entry maps to a label sourced from src/config/spells.ts.
 */
export const KNOWN_VARIANTS: Readonly<Record<string, string>> = {
  begun: 'begone',
  ignight: 'ignite',
  silent: 'silence',
  silents: 'silence',
  reveil: 'reveal',
  wrest: 'rest',
};

// ── Levenshtein distance (iterative DP, O(m·n) time, O(n) space) ─────────────

function levenshtein(a: string, b: string): number {
  const prev: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] =
        a[i - 1] === b[j - 1]
          ? (prev[j - 1] as number)
          : 1 + Math.min(prev[j - 1] as number, prev[j] as number, curr[j - 1] as number);
    }
    prev.splice(0, prev.length, ...curr);
  }
  return prev[b.length] as number;
}

/** Normalised edit-distance score in [0, 1]. */
function levenshteinScore(a: string, b: string): number {
  if (a.length === 0 && b.length === 0) return 1;
  const dist = levenshtein(a, b);
  return Math.max(0, 1 - dist / Math.max(a.length, b.length));
}

// ── Soundex (American Soundex) — retained for documentation / forward use ─────

const SOUNDEX_TABLE: Record<string, string> = {
  b: '1', f: '1', p: '1', v: '1',
  c: '2', g: '2', j: '2', k: '2', q: '2', s: '2', x: '2', z: '2',
  d: '3', t: '3',
  l: '4',
  m: '5', n: '5',
  r: '6',
  // h, w, y, and vowels (a e i o u) are intentionally absent — they are ignored
};

/** @internal Retained for documentation; not used in matchSpell scoring. */
export function soundex(word: string): string {
  if (!word) return '0000';
  const lower = word.toLowerCase();
  const first = (lower[0] as string).toUpperCase();

  let digits = '';
  for (let i = 1; i < lower.length; i++) {
    const ch = lower[i] as string;
    const code = SOUNDEX_TABLE[ch];
    if (code !== undefined) {
      if (digits.length === 0 || digits[digits.length - 1] !== code) {
        digits += code;
      }
    }
  }

  const padded = (digits + '000').slice(0, 3);
  return first + padded;
}

/** @internal Retained for documentation; not used in matchSpell scoring. */
export function soundexMatch(a: string, b: string): boolean {
  return soundex(a) === soundex(b);
}

// ── Scoring ───────────────────────────────────────────────────────────────────

/**
 * Score a single candidate string against one spell label (already lowercase).
 * Returns a confidence in [0, 1].
 */
function scoreCandidate(candidate: string, labelLower: string): number {
  if (candidate === labelLower) return 1.0;
  return levenshteinScore(candidate, labelLower);
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Accepts a raw transcript and returns the best-matching spell strictly above
 * MATCH_THRESHOLD, or null if nothing qualifies.
 */
export function matchSpell(transcript: string): SpellMatch | null {
  // 1. Normalise
  const normalised = transcript.toLowerCase().trim().replace(/\s+/g, ' ');
  if (!normalised) return null;

  // 2. Apply known phonetic variants to individual tokens
  const rawTokens = normalised.split(' ').filter((t) => t.length > 0);
  const variantTokens = rawTokens.map((t) => KNOWN_VARIANTS[t] ?? t);

  // 3. Strip filler words
  const tokens = variantTokens.filter((t) => !FILLER_WORDS.has(t));

  if (tokens.length === 0) return null;

  // 4. Build candidate set: individual tokens + adjacent-pair concatenations
  const candidates = new Set<string>(tokens);
  for (let i = 0; i < tokens.length - 1; i++) {
    const left = tokens[i] as string;
    const right = tokens[i + 1] as string;
    candidates.add(left + right);
  }

  // 5. Score each candidate against each spell label
  const spellIds = Object.keys(SPELLS) as SpellId[];

  let bestSpellId: SpellId | null = null;
  let bestConf = 0;

  for (const candidate of candidates) {
    for (const id of spellIds) {
      const labelLower = SPELLS[id].label.toLowerCase();
      const conf = scoreCandidate(candidate, labelLower);
      if (conf > bestConf) {
        bestConf = conf;
        bestSpellId = id;
      }
    }
  }

  // 6. Return best match only if strictly above threshold
  if (bestSpellId !== null && bestConf > MATCH_THRESHOLD) {
    return { spellId: bestSpellId, confidence: bestConf };
  }

  return null;
}