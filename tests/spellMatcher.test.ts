/**
 * Tests for src/input/voice/spellMatcher.ts
 * No DOM, MediaPipe, Three.js, or browser APIs — pure logic only.
 *
 * Covers unit cases (1.1) and property-based tests (1.2, 1.3, 1.4).
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { matchSpell } from '../src/input/voice/spellMatcher';
import { SPELLS } from '../src/config/spells';
import type { SpellId } from '../src/input/events';

// ── 1.1 Unit tests ─────────────────────────────────────────────────────────────

describe('matchSpell — exact matches', () => {
  it('matches "begone" with confidence 1.0', () => {
    const result = matchSpell('begone');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('begone');
    expect(result!.confidence).toBe(1.0);
  });

  it('matches "ignite" with confidence 1.0', () => {
    const result = matchSpell('ignite');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('ignite');
    expect(result!.confidence).toBe(1.0);
  });

  it('matches "silence" with confidence 1.0', () => {
    const result = matchSpell('silence');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('silence');
    expect(result!.confidence).toBe(1.0);
  });

  it('matches "reveal" with confidence 1.0', () => {
    const result = matchSpell('reveal');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('reveal');
    expect(result!.confidence).toBe(1.0);
  });

  it('matches "rest" with confidence 1.0', () => {
    const result = matchSpell('rest');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('rest');
    expect(result!.confidence).toBe(1.0);
  });

  it('matches uppercase "BEGONE" with confidence 1.0', () => {
    const result = matchSpell('BEGONE');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('begone');
    expect(result!.confidence).toBe(1.0);
  });

  it('matches label with leading/trailing whitespace', () => {
    const result = matchSpell('  rest  ');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('rest');
    expect(result!.confidence).toBe(1.0);
  });
});

describe('matchSpell — filler word stripping', () => {
  it('matches "please begone" (filler prefix)', () => {
    const result = matchSpell('please begone');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('begone');
  });

  it('matches "cast silence please" (filler wrap)', () => {
    const result = matchSpell('cast silence please');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('silence');
  });
});

describe('matchSpell — adjacent-pair concatenation', () => {
  it('matches "be gone" → begone', () => {
    const result = matchSpell('be gone');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('begone');
  });
});

describe('matchSpell — known phonetic variants', () => {
  it('matches "begun" → begone', () => {
    const result = matchSpell('begun');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('begone');
  });

  it('matches "ignight" → ignite', () => {
    const result = matchSpell('ignight');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('ignite');
  });

  it('matches "silent" → silence', () => {
    const result = matchSpell('silent');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('silence');
  });

  it('matches "reveil" → reveal', () => {
    const result = matchSpell('reveil');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('reveal');
  });

  it('matches "wrest" → rest', () => {
    const result = matchSpell('wrest');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('rest');
  });
});

describe('matchSpell — fuzzy edit distance', () => {
  it('matches "begonne" (one edit away) → begone with confidence < 1.0', () => {
    const result = matchSpell('begonne');
    expect(result).not.toBeNull();
    expect(result!.spellId).toBe('begone');
    expect(result!.confidence).toBeLessThan(1.0);
    expect(result!.confidence).toBeGreaterThan(0.75);
  });
});

describe('matchSpell — multiple spell words', () => {
  it('returns a match with confidence 1.0 when transcript contains two spell words', () => {
    const result = matchSpell('begone ignite');
    // Both have confidence 1.0 — the matcher should return one of them
    expect(result).not.toBeNull();
    expect(result!.confidence).toBe(1.0);
    expect(['begone', 'ignite']).toContain(result!.spellId);
  });
});

describe('matchSpell — null cases', () => {
  it('returns null for empty string', () => {
    expect(matchSpell('')).toBeNull();
  });

  it('returns null for "hello" (unrelated word)', () => {
    expect(matchSpell('hello')).toBeNull();
  });

  it('returns null for a string of 15+ digits', () => {
    expect(matchSpell('123456789012345')).toBeNull();
  });

  it('returns null for "rust" (Soundex matches rest but would exceed threshold — blocked by strict >)', () => {
    // levenshtein('rust','rest')=1, max=4, editScore=0.75
    // 0.75 is NOT strictly > MATCH_THRESHOLD(0.75) → null
    expect(matchSpell('rust')).toBeNull();
  });

  it('returns null for "roost" (Soundex matches rest but edit score too low)', () => {
    expect(matchSpell('roost')).toBeNull();
  });

  it('returns null for "raised" (Soundex matches rest but edit score too low)', () => {
    expect(matchSpell('raised')).toBeNull();
  });

  it('returns null for "rival" (Soundex matches reveal but edit score too low without variant mapping)', () => {
    expect(matchSpell('rival')).toBeNull();
  });

  it('returns null for "best" (edit score vs rest/begone at or below threshold)', () => {
    // levenshtein('best','rest')=1, max=4, editScore=0.75 → NOT > 0.75 → null
    expect(matchSpell('best')).toBeNull();
  });
});

// ── 1.2 Property: every spell label matches itself with full confidence ────────

describe('Property 1 — label self-match (Validates: Requirements 6.1)', () => {
  it('every spell label matches itself with spellId and confidence === 1.0', () => {
    fc.assert(
      fc.property(fc.constantFrom(...(Object.keys(SPELLS) as SpellId[])), (id) => {
        const result = matchSpell(SPELLS[id].label);
        return result !== null && result.spellId === id && result.confidence === 1.0;
      }),
      { numRuns: 100 },
    );
  });
});

// ── 1.3 Property: strings far from every spell label never match ───────────────

describe('Property 2 — distant strings never match (Validates: Requirements 6.2)', () => {
  it('random lowercase strings of length ≥ 12 always return null', () => {
    fc.assert(
      fc.property(
        fc.string({
          minLength: 12,
          maxLength: 40,
          unit: fc.constantFrom(...('abcdefghijklmnopqrstuvwxyz'.split('') as [string, ...string[]])),
        }),
        (s: string) => matchSpell(s) === null,
      ),
      { numRuns: 1000 },
    );
  });
});

// ── 1.4 Property: filler and casing do not prevent a correct match ─────────────

describe('Property 3 — filler and casing tolerance (Validates: Requirements 6.3)', () => {
  it('spell label surrounded by filler words in any case always matches the correct spell', () => {
    const FILLER = ['um', 'uh', 'please', 'cast', 'say', 'the', 'oh', 'hey'];
    fc.assert(
      fc.property(
        fc.constantFrom(...(Object.keys(SPELLS) as SpellId[])),
        fc.array(fc.constantFrom(...FILLER), { maxLength: 3 }),
        fc.array(fc.constantFrom(...FILLER), { maxLength: 3 }),
        fc.boolean(),
        (id, prefix, suffix, upperCase) => {
          const label = upperCase
            ? SPELLS[id].label.toUpperCase()
            : SPELLS[id].label.toLowerCase();
          const transcript = [...prefix, label, ...suffix].join(' ');
          const result = matchSpell(transcript);
          return result !== null && result.spellId === id;
        },
      ),
      { numRuns: 500 },
    );
  });
});
