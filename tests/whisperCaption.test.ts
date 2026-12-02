/**
 * Tests for src/input/voice/whisperCaption.ts
 * Validates: spell-feedback requirements REQ-01 to REQ-06 (pure caption logic).
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  ANNOUNCE_PENDING_MS,
  NO_ANNOUNCE,
  WHISPER_MAX_CHARS,
  WHISPER_TIMING,
  reduceAnnouncement,
  formatWhisper,
  normaliseHeard,
  reduceWhisper,
  whisperPhase,
} from '../src/input/voice/whisperCaption';
import type { WhisperCaption, WhisperInput } from '../src/input/voice/whisperCaption';
import { SPELLS } from '../src/config/spells';
import type { SpellId } from '../src/input/events';

const SPELL_IDS = Object.keys(SPELLS) as SpellId[];
const BIG = Number.MAX_SAFE_INTEGER;

function input(overrides: Partial<WhisperInput> = {}): WhisperInput {
  return { transcript: 'hello', isFinal: false, match: null, alreadyCast: false, ...overrides };
}

function cpLen(text: string): number {
  return Array.from(text).length;
}

// ── Generators ────────────────────────────────────────────────────────────────

const spellIdArb = fc.constantFrom(...SPELL_IDS);
const anyText = fc.string({ unit: 'binary', maxLength: 160 });
const wordsText = fc
  .array(fc.constantFrom('be', 'gone', 'Ignite!', 'SILENCE', 'rest,', "don't", 'um', 'x', '  '), {
    maxLength: 30,
  })
  .map((parts) => parts.join(' '));
const transcriptArb = fc.oneof(anyText, wordsText);
const inputArb: fc.Arbitrary<WhisperInput> = fc.record({
  transcript: transcriptArb,
  isFinal: fc.boolean(),
  match: fc.option(
    spellIdArb.map((spellId) => ({ spellId })),
    { nil: null },
  ),
  alreadyCast: fc.boolean(),
});

// ── normaliseHeard ────────────────────────────────────────────────────────────

describe('normaliseHeard', () => {
  it('lowercases and strips punctuation', () => {
    expect(normaliseHeard('Be GONE!', WHISPER_MAX_CHARS)).toBe('be gone');
  });

  it('collapses whitespace and trims', () => {
    expect(normaliseHeard('  hello,   world  ', WHISPER_MAX_CHARS)).toBe('hello world');
  });

  it('keeps straight apostrophes and turns curly ones straight', () => {
    expect(normaliseHeard("don't", WHISPER_MAX_CHARS)).toBe("don't");
    expect(normaliseHeard('don\u2019t', WHISPER_MAX_CHARS)).toBe("don't");
  });

  it('keeps the newest words when the text is too long', () => {
    const sentence = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
    const result = normaliseHeard(sentence, WHISPER_MAX_CHARS);
    expect(cpLen(result)).toBeLessThanOrEqual(WHISPER_MAX_CHARS);
    expect(sentence.endsWith(result)).toBe(true);
    expect(
      sentence.length - result.length === 0 ||
        sentence[sentence.length - result.length - 1] === ' ',
    ).toBe(true);
    expect(result.endsWith('word19')).toBe(true);
  });

  it('keeps the end of a single over-long word', () => {
    const word = 'a'.repeat(40) + 'b'.repeat(40);
    expect(normaliseHeard(word, WHISPER_MAX_CHARS)).toBe(word.slice(-WHISPER_MAX_CHARS));
  });

  it('returns an empty string for punctuation only, and for a limit below 1', () => {
    expect(normaliseHeard('?!... ,', WHISPER_MAX_CHARS)).toBe('');
    expect(normaliseHeard('hello', 0)).toBe('');
  });

  it('result is clean for any text (property)', () => {
    fc.assert(
      fc.property(transcriptArb, fc.integer({ min: 1, max: 80 }), (raw, max) => {
        const out = normaliseHeard(raw, max);
        expect(out).toBe(out.toLowerCase());
        expect(out).toBe(out.trim());
        expect(out.includes('  ')).toBe(false);
        expect(/^[\p{L}\p{N}\p{M}' ]*$/u.test(out)).toBe(true);
        expect(cpLen(out)).toBeLessThanOrEqual(max);
      }),
      { numRuns: 300 },
    );
  });

  it('is idempotent (property)', () => {
    fc.assert(
      fc.property(transcriptArb, fc.integer({ min: 1, max: 80 }), (raw, max) => {
        const once = normaliseHeard(raw, max);
        expect(normaliseHeard(once, max)).toBe(once);
      }),
      { numRuns: 300 },
    );
  });

  it('keeps a suffix of the full text, so the newest words survive (property)', () => {
    fc.assert(
      fc.property(transcriptArb, fc.integer({ min: 1, max: 80 }), (raw, max) => {
        const full = normaliseHeard(raw, BIG);
        const cut = normaliseHeard(raw, max);
        expect(full.endsWith(cut)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

describe('formatWhisper', () => {
  it('wraps in ellipses', () => {
    expect(formatWhisper('be gone')).toBe('\u2026be gone\u2026');
  });

  it('gives an empty string for empty text', () => {
    expect(formatWhisper('')).toBe('');
  });
});

// ── reduceWhisper: which caption shows ────────────────────────────────────────

describe('reduceWhisper', () => {
  it('shows an interim result without a match as a faint "heard" caption', () => {
    const c = reduceWhisper(null, input({ transcript: 'Hello There' }), 1000);
    expect(c).not.toBeNull();
    expect(c?.kind).toBe('heard');
    expect(c?.text).toBe('\u2026hello there\u2026');
    expect(c?.opacity).toBe(0.45);
    expect(c?.color).toBeNull();
    expect(c?.shownAt).toBe(1000);
  });

  it('shows a final result without a match as a dim, quick "unmatched" caption', () => {
    const c = reduceWhisper(null, input({ isFinal: true }), 0);
    expect(c?.kind).toBe('unmatched');
    expect(c?.opacity).toBe(0.22);
    expect(c?.color).toBeNull();
  });

  it('tints the heard words on a match and does not show the spell name', () => {
    const c = reduceWhisper(
      null,
      input({ transcript: 'Be gone!', match: { spellId: 'begone' } }),
      50,
    );
    expect(c?.kind).toBe('matched');
    expect(c?.text).toBe('\u2026be gone\u2026');
    expect(c?.text).not.toContain(SPELLS.begone.label.toLowerCase());
    expect(c?.color).toBe(SPELLS.begone.color);
    expect(c?.opacity).toBe(1);
  });

  it('uses each spell\u2019s own colour and never injects its label', () => {
    for (const id of SPELL_IDS) {
      const c = reduceWhisper(null, input({ transcript: 'mumble', match: { spellId: id } }), 0);
      expect(c?.color).toBe(SPELLS[id].color);
      expect(c?.text).toBe('\u2026mumble\u2026');
    }
  });

  it('replaces an older caption with the newest result, interim updates included', () => {
    const first = reduceWhisper(null, input({ transcript: 'be' }), 0);
    const second = reduceWhisper(first, input({ transcript: 'be gone' }), 200);
    expect(second?.text).toBe('\u2026be gone\u2026');
    expect(second?.seq).toBe((first?.seq ?? 0) + 1);
    expect(second?.shownAt).toBe(200);
  });

  it('ignores a result that already cast a spell, even over a matched caption', () => {
    const matched = reduceWhisper(
      null,
      input({ transcript: 'ignite', match: { spellId: 'ignite' } }),
      0,
    );
    const after = reduceWhisper(
      matched,
      input({ transcript: 'ignite now', alreadyCast: true }),
      300,
    );
    expect(after).toBe(matched);
  });

  it('leaves the caption alone for empty, blank or punctuation-only text', () => {
    const base = reduceWhisper(null, input({ transcript: 'hello' }), 0);
    for (const transcript of ['', '   ', '?!.,']) {
      expect(reduceWhisper(base, input({ transcript }), 10)).toBe(base);
      expect(reduceWhisper(base, input({ transcript, match: { spellId: 'rest' } }), 10)).toBe(base);
    }
    expect(reduceWhisper(null, input({ transcript: '' }), 10)).toBeNull();
  });

  it('upgrades an interim caption to "unmatched" when the final result matches nothing', () => {
    const interim = reduceWhisper(null, input({ transcript: 'mumble' }), 0);
    const final = reduceWhisper(interim, input({ transcript: 'mumble', isFinal: true }), 400);
    expect(final?.kind).toBe('unmatched');
  });
});

describe('reduceWhisper properties', () => {
  it('the final caption comes from the last result that was neither alreadyCast nor empty', () => {
    fc.assert(
      fc.property(fc.array(inputArb, { maxLength: 12 }), (inputs) => {
        let caption: WhisperCaption | null = null;
        let lastIndex = -1;
        for (let i = 0; i < inputs.length; i += 1) {
          const heard = inputs[i];
          if (heard === undefined) continue;
          caption = reduceWhisper(caption, heard, i * 100);
          if (!heard.alreadyCast && normaliseHeard(heard.transcript, WHISPER_MAX_CHARS) !== '') {
            lastIndex = i;
          }
        }
        if (lastIndex === -1) {
          expect(caption).toBeNull();
          return;
        }
        const last = inputs[lastIndex];
        expect(caption).not.toBeNull();
        expect(caption?.shownAt).toBe(lastIndex * 100);
        expect(caption?.text).toBe(
          formatWhisper(normaliseHeard(last?.transcript ?? '', WHISPER_MAX_CHARS)),
        );
      }),
      { numRuns: 200 },
    );
  });

  it('a result with alreadyCast returns the previous caption itself', () => {
    fc.assert(
      fc.property(fc.option(inputArb, { nil: null }), inputArb, (seed, heard) => {
        const prev = seed === null ? null : reduceWhisper(null, { ...seed, alreadyCast: false }, 5);
        expect(reduceWhisper(prev, { ...heard, alreadyCast: true }, 99)).toBe(prev);
      }),
      { numRuns: 200 },
    );
  });

  it('a matched caption has the same text as an unmatched one and the spell colour', () => {
    fc.assert(
      fc.property(spellIdArb, transcriptArb, fc.boolean(), (id, transcript, isFinal) => {
        fc.pre(normaliseHeard(transcript, WHISPER_MAX_CHARS) !== '');
        const matched = reduceWhisper(
          null,
          { transcript, isFinal, match: { spellId: id }, alreadyCast: false },
          0,
        );
        const plain = reduceWhisper(
          null,
          { transcript, isFinal, match: null, alreadyCast: false },
          0,
        );
        expect(matched?.kind).toBe('matched');
        expect(matched?.color).toBe(SPELLS[id].color);
        expect(matched?.text).toBe(formatWhisper(normaliseHeard(transcript, WHISPER_MAX_CHARS)));
        expect(matched?.text).toBe(plain?.text);
      }),
      { numRuns: 200 },
    );
  });

  it('seq grows by one on every replacement and is kept otherwise', () => {
    fc.assert(
      fc.property(fc.array(inputArb, { maxLength: 15 }), (inputs) => {
        let caption: WhisperCaption | null = null;
        for (const heard of inputs) {
          const next: WhisperCaption | null = reduceWhisper(caption, heard, 0);
          if (next === caption) continue;
          expect(next?.seq).toBe((caption?.seq ?? 0) + 1);
          caption = next;
        }
      }),
      { numRuns: 200 },
    );
  });

  it('an unmatched caption is quicker and dimmer than a heard one', () => {
    const quick = WHISPER_TIMING.unmatched;
    const slow = WHISPER_TIMING.heard;
    expect(quick.holdMs + quick.fadeMs).toBeLessThan(slow.holdMs + slow.fadeMs);
    expect(quick.opacity).toBeLessThan(slow.opacity);
    expect(WHISPER_TIMING.matched.opacity).toBeGreaterThan(slow.opacity);
    fc.assert(
      fc.property(transcriptArb, (transcript) => {
        fc.pre(normaliseHeard(transcript, WHISPER_MAX_CHARS) !== '');
        const heard = reduceWhisper(
          null,
          { transcript, isFinal: false, match: null, alreadyCast: false },
          0,
        );
        const unmatched = reduceWhisper(
          null,
          { transcript, isFinal: true, match: null, alreadyCast: false },
          0,
        );
        expect((unmatched?.holdMs ?? 0) + (unmatched?.fadeMs ?? 0)).toBeLessThan(
          (heard?.holdMs ?? 0) + (heard?.fadeMs ?? 0),
        );
        expect(unmatched?.opacity ?? 1).toBeLessThan(heard?.opacity ?? 0);
      }),
      { numRuns: 100 },
    );
  });
});

// ── whisperPhase ──────────────────────────────────────────────────────────────

describe('whisperPhase', () => {
  const caption = (shownAt: number): WhisperCaption => ({
    seq: 1,
    kind: 'heard',
    text: '\u2026x\u2026',
    color: null,
    opacity: 0.45,
    holdMs: 2000,
    fadeMs: 600,
    shownAt,
  });

  it('treats null as gone', () => {
    expect(whisperPhase(null, 0)).toBe('gone');
  });

  it('is visible during the hold, fading during the fade, then gone', () => {
    const c = caption(1000);
    expect(whisperPhase(c, 1000)).toBe('visible');
    expect(whisperPhase(c, 2999)).toBe('visible');
    expect(whisperPhase(c, 3000)).toBe('fading');
    expect(whisperPhase(c, 3599)).toBe('fading');
    expect(whisperPhase(c, 3600)).toBe('gone');
  });

  const captionArb: fc.Arbitrary<WhisperCaption> = fc.record({
    seq: fc.integer({ min: 1, max: 1000 }),
    kind: fc.constantFrom<WhisperCaption['kind']>('heard', 'matched', 'unmatched'),
    text: fc.constant('\u2026x\u2026'),
    color: fc.constant(null),
    opacity: fc.double({ min: 0, max: 1, noNaN: true }),
    holdMs: fc.integer({ min: 0, max: 5000 }),
    fadeMs: fc.integer({ min: 0, max: 5000 }),
    shownAt: fc.integer({ min: 0, max: 1_000_000 }),
  });
  const rank = { visible: 0, fading: 1, gone: 2 } as const;

  it('never goes backwards as time increases (property)', () => {
    fc.assert(
      fc.property(
        captionArb,
        fc.integer({ min: 0, max: 1_100_000 }),
        fc.integer({ min: 0, max: 20_000 }),
        (c, t1, dt) => {
          expect(rank[whisperPhase(c, t1 + dt)]).toBeGreaterThanOrEqual(rank[whisperPhase(c, t1)]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('is visible before hold ends and gone after hold + fade (property)', () => {
    fc.assert(
      fc.property(captionArb, fc.integer({ min: 0, max: 20_000 }), (c, offset) => {
        const hold = c.holdMs;
        if (hold > 0) {
          expect(whisperPhase(c, c.shownAt + Math.min(offset, hold - 1))).toBe('visible');
        }
        expect(whisperPhase(c, c.shownAt + c.holdMs + c.fadeMs + offset)).toBe('gone');
      }),
      { numRuns: 300 },
    );
  });
});

// ── reduceAnnouncement (screen-reader confirmation) ───────────────────────────

describe('reduceAnnouncement', () => {
  it('never announces an interim result', () => {
    const r = reduceAnnouncement(NO_ANNOUNCE, input({ transcript: 'be gone' }), 0);
    expect(r.text).toBeNull();
    const m = reduceAnnouncement(NO_ANNOUNCE, input({ match: { spellId: 'begone' } }), 0);
    expect(m.text).toBeNull();
    expect(m.state.spellId).toBe('begone');
  });

  it('announces the heard words on a final result with no spell', () => {
    const r = reduceAnnouncement(
      NO_ANNOUNCE,
      input({ transcript: 'Hello, There!', isFinal: true }),
      0,
    );
    expect(r.text).toBe('hello there');
    expect(r.state).toBe(NO_ANNOUNCE);
  });

  it('adds the spell name when the final result itself matched', () => {
    const r = reduceAnnouncement(
      NO_ANNOUNCE,
      input({ transcript: 'Be gone', isFinal: true, match: { spellId: 'begone' } }),
      0,
    );
    expect(r.text).toBe('be gone. Spell: begone.');
  });

  it('remembers a spell matched on an interim result until the final (alreadyCast) result', () => {
    const interim = reduceAnnouncement(
      NO_ANNOUNCE,
      input({ transcript: 'ignite', match: { spellId: 'ignite' } }),
      1000,
    );
    const final = reduceAnnouncement(
      interim.state,
      input({ transcript: 'ignite', isFinal: true, alreadyCast: true }),
      1800,
    );
    expect(final.text).toBe('ignite. Spell: ignite.');
    expect(final.state).toBe(NO_ANNOUNCE);
  });

  it('forgets a remembered spell after ANNOUNCE_PENDING_MS', () => {
    const interim = reduceAnnouncement(
      NO_ANNOUNCE,
      input({ transcript: 'rest', match: { spellId: 'rest' } }),
      0,
    );
    const late = reduceAnnouncement(
      interim.state,
      input({ transcript: 'something else', isFinal: true }),
      ANNOUNCE_PENDING_MS + 1,
    );
    expect(late.text).toBe('something else');
  });

  it('announces nothing for a final result with no words and no spell', () => {
    expect(
      reduceAnnouncement(NO_ANNOUNCE, input({ transcript: '?!', isFinal: true }), 0).text,
    ).toBeNull();
  });

  it('announces only the spell when the final words are empty (property: text mentions what happened)', () => {
    fc.assert(
      fc.property(spellIdArb, (id) => {
        const first = reduceAnnouncement(NO_ANNOUNCE, input({ match: { spellId: id } }), 0);
        const final = reduceAnnouncement(
          first.state,
          input({ transcript: '', isFinal: true, alreadyCast: true }),
          10,
        );
        expect(final.text).toBe(`Spell: ${SPELLS[id].label.toLowerCase()}.`);
      }),
    );
  });

  it('never announces on interim results and resets after every final (property)', () => {
    fc.assert(
      fc.property(fc.array(inputArb, { maxLength: 15 }), (inputs) => {
        let state = NO_ANNOUNCE;
        inputs.forEach((heard, i) => {
          const r = reduceAnnouncement(state, heard, i * 100);
          if (!heard.isFinal) expect(r.text).toBeNull();
          else expect(r.state).toBe(NO_ANNOUNCE);
          if (r.text !== null) {
            expect(r.text.length).toBeGreaterThan(0);
            expect(r.text.trim()).toBe(r.text);
          }
          state = r.state;
        });
      }),
      { numRuns: 200 },
    );
  });

  it('a final result that matched always names its spell (property)', () => {
    fc.assert(
      fc.property(spellIdArb, transcriptArb, (id, transcript) => {
        const r = reduceAnnouncement(
          NO_ANNOUNCE,
          { transcript, isFinal: true, match: { spellId: id }, alreadyCast: false },
          0,
        );
        expect(r.text).not.toBeNull();
        expect(r.text).toContain(`Spell: ${SPELLS[id].label.toLowerCase()}.`);
      }),
      { numRuns: 200 },
    );
  });
});
