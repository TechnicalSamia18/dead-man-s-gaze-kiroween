/**
 * Tests for src/input/voice/spellHints.ts
 * Validates: spell-feedback requirement REQ-08 (hint words come from the config).
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { spellHintWords } from '../src/input/voice/spellHints';
import { SPELLS } from '../src/config/spells';
import type { SpellConfig } from '../src/config/spells';
import type { SpellId } from '../src/input/events';

function makeConfig(id: string, label: string, key: string): SpellConfig {
  return {
    id: id as SpellId,
    label,
    key,
    effect: 'test',
    color: '#ffffff',
    durationMs: 1,
  };
}

describe('spellHintWords', () => {
  it('lists the real spells in key order, lowercase', () => {
    expect(spellHintWords(SPELLS)).toEqual(['begone', 'ignite', 'silence', 'reveal', 'rest']);
  });

  it('shows a new spell with no change to the function', () => {
    const extended = {
      ...SPELLS,
      banish: makeConfig('banish', 'BANISH', '6'),
    } as unknown as Record<SpellId, SpellConfig>;
    expect(spellHintWords(extended)).toEqual([
      'begone',
      'ignite',
      'silence',
      'reveal',
      'rest',
      'banish',
    ]);
  });

  it('places a new spell by its key, not by insertion order', () => {
    const extended = { zero: makeConfig('zero', 'ZERO', '0'), ...SPELLS } as unknown as Record<
      SpellId,
      SpellConfig
    >;
    expect(spellHintWords(extended)[0]).toBe('zero');
  });

  it('does not change the spell record', () => {
    const before = Object.keys(SPELLS).join(',');
    spellHintWords(SPELLS);
    expect(Object.keys(SPELLS).join(',')).toBe(before);
  });

  // Distinct keys, arbitrary labels.
  const configsArb = fc
    .uniqueArray(
      fc.tuple(fc.string({ minLength: 1, maxLength: 3 }), fc.string({ maxLength: 12 })),
      {
        selector: ([key]) => key,
        maxLength: 10,
      },
    )
    .map((pairs) => pairs.map(([key, label], i) => makeConfig(`spell${i}`, label, key)));

  function toRecord(configs: readonly SpellConfig[]): Record<SpellId, SpellConfig> {
    const record: Record<string, SpellConfig> = {};
    for (const config of configs) record[config.id] = config;
    return record as Record<SpellId, SpellConfig>;
  }

  it('gives one lowercase label per spell, ordered by key (property)', () => {
    fc.assert(
      fc.property(configsArb, (configs) => {
        const words = spellHintWords(toRecord(configs));
        expect(words).toHaveLength(configs.length);
        const expected = [...configs]
          .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
          .map((c) => c.label.toLowerCase());
        expect(words).toEqual(expected);
        for (const word of words) expect(word).toBe(word.toLowerCase());
      }),
      { numRuns: 200 },
    );
  });

  it('does not depend on the record\u2019s insertion order (property)', () => {
    fc.assert(
      fc.property(
        configsArb.chain((configs) =>
          fc.tuple(
            fc.constant(configs),
            fc.shuffledSubarray(configs, { minLength: configs.length }),
          ),
        ),
        ([configs, shuffled]) => {
          expect(spellHintWords(toRecord(shuffled))).toEqual(spellHintWords(toRecord(configs)));
        },
      ),
      { numRuns: 200 },
    );
  });
});
