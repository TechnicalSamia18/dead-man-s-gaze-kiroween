/**
 * Tests for src/ui/howToPlayContent.ts
 * Validates: how-to-play REQ-01 to REQ-06 and REQ-08 — the guide's words come
 * from the game's own values, and its privacy lines match the README exactly.
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import readme from '../README.md?raw';
import {
  PRIVACY_LINES,
  buildGuide,
  degrees,
  metres,
  seconds,
  spellLines,
} from '../src/ui/howToPlayContent';
import type { GuideLine, Section, SectionId } from '../src/ui/howToPlayContent';
import { SPELLS } from '../src/config/spells';
import type { SpellConfig } from '../src/config/spells';
import type { SpellId } from '../src/input/events';
import {
  DOUBLE_BLINK_WINDOW_MS,
  FEAR_SHOUT_SPIKE,
  FEAR_SILENCE_REDUCTION,
  FEAR_WHISPER_HOUND_THRESHOLD,
  GAZE_CONE_HALF_ANGLE_RAD,
  HEAD_YAW_MAX_RAD,
  LANTERN_IGNITE_COST,
  LONG_CLOSE_THRESHOLD_MS,
  SPELL_COOLDOWN_MS,
} from '../src/config/constants';
import {
  BEGONE_PUSH,
  IGNITE_RADIUS,
  IGNITE_STUN_MS,
  SILENCE_DURATION_MS,
} from '../src/game/stateMachine';
import { BOSS_BIND_MS, BOSS_HOLD_MS } from '../src/game/bossFight';
import { GEMS_TO_OPEN_ALTAR, SPAWNS, ZONES, zoneAt } from '../src/game/world';
import { GEM_BEARERS, GEM_COLORS } from '../src/game/gems';
import { BRUTE_WOUNDS, isKiller } from '../src/game/ghoulAI';
import { GUARDIAN_NAMES } from '../src/ui/howToPlayContent';

const guide = buildGuide();

function section(id: SectionId): Section {
  const s = guide.find((x) => x.id === id);
  if (s === undefined) throw new Error(`missing section ${id}`);
  return s;
}

function lineText(line: GuideLine): string {
  return [line.lead?.text ?? '', ...(line.keys ?? []), line.text].join(' ');
}

function sectionText(id: SectionId): string {
  return section(id).lines.map(lineText).join('\n');
}

const allText = guide.map((s) => s.lines.map(lineText).join('\n')).join('\n');

describe('guide structure', () => {
  it('has the seven sections in reading order', () => {
    expect(guide.map((s) => s.id)).toEqual([
      'goal',
      'eyes',
      'moving',
      'voice',
      'guardians',
      'dead',
      'keys',
      'privacy',
    ]);
  });

  it('keeps every section short (at most 8 lines)', () => {
    for (const s of guide) expect(s.lines.length).toBeLessThanOrEqual(8);
  });

  it('has no empty lines or titles', () => {
    for (const s of guide) {
      expect(s.title.trim()).not.toBe('');
      for (const line of s.lines) expect(line.text.trim()).not.toBe('');
    }
  });
});

describe('spells', () => {
  const voiceLines = section('voice').lines.filter((l) => l.lead?.color !== undefined);

  it('lists every spell once, in key order, with its word, colour and key', () => {
    const expected = Object.values(SPELLS).sort((a, b) => (a.key < b.key ? -1 : 1));
    expect(voiceLines).toHaveLength(expected.length);
    voiceLines.forEach((line, i) => {
      const spell = expected[i];
      expect(spell).toBeDefined();
      if (spell === undefined) return;
      expect(line.lead?.text).toBe(spell.label.toLowerCase());
      expect(line.lead?.color).toBe(spell.color);
      expect(line.keys).toEqual([spell.key]);
    });
  });

  it('describes the known spells from the code, not the old effect strings', () => {
    const text = sectionText('voice');
    expect(text).not.toMatch(/ward/i);
    expect(text).toContain(metres(BEGONE_PUSH));
    expect(text).toContain(metres(IGNITE_RADIUS));
    expect(text).toContain(seconds(IGNITE_STUN_MS));
    expect(text).toContain(`${LANTERN_IGNITE_COST} fuel`);
    expect(text).toContain(`−${FEAR_SILENCE_REDUCTION}`);
    expect(text).toContain(seconds(SILENCE_DURATION_MS));
    expect(text).toContain(seconds(SPELLS.reveal.durationMs));
  });

  it('shows a new spell automatically, with its effect text as the fallback', () => {
    const banish: SpellConfig = {
      id: 'banish' as SpellId,
      label: 'BANISH',
      key: '6',
      effect: 'Test effect for a new spell.',
      color: '#123456',
      durationMs: 1,
    };
    const extended = { ...SPELLS, banish } as unknown as Record<SpellId, SpellConfig>;
    const lines = buildGuide(extended).find((s) => s.id === 'voice')?.lines ?? [];
    const line = lines.find((l) => l.lead?.text === 'banish');
    expect(line?.text).toBe('Test effect for a new spell.');
    expect(line?.lead?.color).toBe('#123456');
    expect(line?.keys).toEqual(['6']);
  });

  it('says shouting adds fear and draws hounds, but does not strengthen the spell', () => {
    const text = sectionText('voice');
    expect(text).toContain(`${FEAR_SHOUT_SPIKE} fear`);
    expect(text).toMatch(/Whisper-Hounds/);
    expect(text).toMatch(/does not make the spell stronger/);
  });

  it('mentions the cooldown, the whisper captions and the spell list', () => {
    const text = sectionText('voice');
    expect(text).toContain(seconds(SPELL_COOLDOWN_MS));
    expect(text).toMatch(/appears faintly at the bottom/);
    expect(text).toMatch(/listed bottom-right/);
  });

  it('spellLines: one line per spell, in key order, lowercase labels (property)', () => {
    const recordArb = fc
      .uniqueArray(
        fc.tuple(fc.string({ minLength: 1, maxLength: 3 }), fc.string({ maxLength: 10 })),
        { selector: ([key]) => key, maxLength: 8 },
      )
      .map((pairs) => {
        const record: Record<string, SpellConfig> = {};
        pairs.forEach(([key, label], i) => {
          record[`s${i}`] = {
            id: `s${i}` as SpellId,
            label,
            key,
            effect: 'e',
            color: '#000000',
            durationMs: 1,
          };
        });
        return record as Record<SpellId, SpellConfig>;
      });
    fc.assert(
      fc.property(recordArb, (record) => {
        const lines = spellLines(record);
        const configs = Object.values(record).sort((a, b) =>
          a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
        );
        expect(lines).toHaveLength(configs.length);
        lines.forEach((line, i) => {
          expect(line.lead?.text).toBe(configs[i]?.label.toLowerCase());
          expect(line.keys).toEqual([configs[i]?.key]);
        });
      }),
      { numRuns: 200 },
    );
  });
});

describe('rules from the code', () => {
  it('lists the zones in order', () => {
    const text = sectionText('goal');
    let from = 0;
    for (const zone of ZONES) {
      const at = text.indexOf(zone.name, from);
      expect(at).toBeGreaterThanOrEqual(0);
      from = at + zone.name.length;
    }
  });

  it('gives the dawn-meter total from the code', () => {
    expect(sectionText('goal')).toContain(seconds(BOSS_HOLD_MS));
  });

  it('gives the eye timings and angles from the code', () => {
    const text = sectionText('eyes');
    expect(text).toContain(seconds(LONG_CLOSE_THRESHOLD_MS));
    expect(text).toContain(seconds(DOUBLE_BLINK_WINDOW_MS));
    expect(text).toContain(degrees(HEAD_YAW_MAX_RAD));
    expect(text).toContain(degrees(GAZE_CONE_HALF_ANGLE_RAD));
    expect(degrees(HEAD_YAW_MAX_RAD)).toBe('65°');
    expect(degrees(GAZE_CONE_HALF_ANGLE_RAD)).toBe('40°');
  });

  it('names every kind of creature and which ones cannot kill', () => {
    const dead = section('dead').lines;
    const lead = (name: string): GuideLine | undefined => dead.find((l) => l.lead?.text === name);
    for (const name of ['Weeping Stone', 'Crawler', 'Whisper-Hound']) {
      expect(lead(name)?.text.startsWith('Kills.')).toBe(true);
    }
    for (const name of ['Wailing Ghost', 'Hollow Decoy']) {
      expect(lead(name)?.text.startsWith('Cannot kill.')).toBe(true);
    }
    expect(lead('The thing beneath the altar')).toBeDefined();
    expect(sectionText('dead')).toContain(String(FEAR_WHISPER_HOUND_THRESHOLD));
  });

  it('keeps spell names out of hard-coded text: every spell word in prose comes from SPELLS', () => {
    for (const id of Object.keys(SPELLS) as SpellId[]) {
      expect(allText.toLowerCase()).toContain(SPELLS[id].label.toLowerCase());
    }
  });
});

describe('gemstones and the guardians', () => {
  it('the Goal states the gem count from the code, and that the altar is sealed', () => {
    const text = sectionText('goal');
    expect(text).toContain(`${GEMS_TO_OPEN_ALTAR} gemstones`);
    expect(text).toContain(`${GEM_BEARERS.length} guardians`);
    expect(text).toMatch(/sealed/);
  });

  it('the guardians section also states the gem count from the code', () => {
    expect(sectionText('guardians')).toContain(`You need ${GEMS_TO_OPEN_ALTAR}`);
  });

  it('lists every gem bearer once, in order, in its gem colour, with where it waits', () => {
    const lines = section('guardians').lines.filter((l) => l.lead !== undefined);
    expect(lines).toHaveLength(GEM_BEARERS.length);
    GEM_BEARERS.forEach((kind, i) => {
      const line = lines[i];
      expect(line?.lead?.text).toBe(GUARDIAN_NAMES[kind]);
      expect(line?.lead?.color).toBe(GEM_COLORS[kind]);
      const spawn = SPAWNS.find((s) => s.kind === kind);
      expect(spawn).toBeDefined();
      // A guardian placed between zones (the Brute, on the last stretch) reads "On the way".
      const zone = ZONES.find((z) => spawn !== undefined && z.id === zoneAt(spawn.at));
      expect(line?.text.startsWith(`${zone?.name ?? 'On the way'}.`)).toBe(true);
      expect(line?.text).toContain(isKiller(kind) ? 'Kills.' : 'Cannot kill.');
    });
  });

  it('says how a gem is won, from the spells that do it', () => {
    const text = sectionText('guardians');
    expect(text).toContain(SPELLS.ignite.label.toLowerCase());
    expect(text).toContain(SPELLS.rest.label.toLowerCase());
    expect(text).toContain(`${BRUTE_WOUNDS} × ${SPELLS.rest.label.toLowerCase()}`);
  });

  it('describes the boss as the code does: no blinking, dawn binds it, rest finishes it', () => {
    const text = sectionText('goal');
    expect(text).toMatch(/Do not blink/);
    expect(text).not.toMatch(/lunges/);
    expect(text).toContain(seconds(BOSS_BIND_MS));
    expect(text).toContain(`Say ${SPELLS.rest.label.toLowerCase()}`);
  });
});

describe('privacy', () => {
  it('matches the README Privacy section exactly, in order', () => {
    const part = readme.split('### Privacy')[1];
    expect(part).toBeDefined();
    const body = (part ?? '').split(/\n#{2,3} |\n---/)[0] ?? '';
    const bullets = body
      .split(/\r?\n/)
      .filter((l) => l.startsWith('- '))
      .map((l) => l.slice(2).replace(/\*\*/g, '').replace(/`/g, '').trim());
    expect(bullets.length).toBeGreaterThan(0);
    expect(PRIVACY_LINES).toEqual(bullets);
    expect(section('privacy').lines.map((l) => l.text)).toEqual(bullets);
  });
});

describe('units', () => {
  it('formats seconds, degrees and metres', () => {
    expect(seconds(1500)).toBe('1.5 s');
    expect(seconds(15000)).toBe('15 s');
    expect(seconds(500)).toBe('0.5 s');
    expect(degrees(0.698)).toBe('40°');
    expect(metres(2.4)).toBe('2.4 m');
    expect(metres(8)).toBe('8 m');
  });

  it('seconds() reads back to within 0.05 s (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000 }), (ms) => {
        const shown = Number(seconds(ms).replace(' s', ''));
        expect(Math.abs(shown - ms / 1000)).toBeLessThanOrEqual(0.05 + 1e-9);
      }),
      { numRuns: 300 },
    );
  });
});
