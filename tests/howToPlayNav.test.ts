/**
 * Tests for src/ui/howToPlayNav.ts — how-to-play REQ-11.
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { guideAction, nextIndex } from '../src/ui/howToPlayNav';
import type { GuideAction } from '../src/ui/howToPlayNav';

const ACTIONS: readonly GuideAction[] = ['next', 'prev', 'first', 'last', 'close', 'none'];
const actionArb = fc.constantFrom(...ACTIONS);
const startArb = fc
  .integer({ min: 1, max: 20 })
  .chain((count) => fc.tuple(fc.constant(count), fc.integer({ min: 0, max: count - 1 })));

describe('guideAction', () => {
  it('maps the navigation keys', () => {
    expect(guideAction('ArrowRight')).toBe('next');
    expect(guideAction('PageDown')).toBe('next');
    expect(guideAction('ArrowLeft')).toBe('prev');
    expect(guideAction('PageUp')).toBe('prev');
    expect(guideAction('Home')).toBe('first');
    expect(guideAction('End')).toBe('last');
  });

  it('closes on Escape and H', () => {
    expect(guideAction('Escape')).toBe('close');
    expect(guideAction('h')).toBe('close');
    expect(guideAction('H')).toBe('close');
  });

  it('does nothing for other keys, including the game keys', () => {
    for (const key of [' ', 'Enter', '1', 'c', 'a', 'd', 'ArrowUp', 'ArrowDown', 'Tab', 'Shift']) {
      expect(guideAction(key)).toBe('none');
    }
  });
});

describe('nextIndex', () => {
  it('stays in range for any sequence of actions (property)', () => {
    fc.assert(
      fc.property(startArb, fc.array(actionArb, { maxLength: 40 }), ([count, start], actions) => {
        let i = start;
        for (const a of actions) {
          i = nextIndex(i, a, count);
          expect(i).toBeGreaterThanOrEqual(0);
          expect(i).toBeLessThanOrEqual(count - 1);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('next then prev returns to the start unless next hit the end (property)', () => {
    fc.assert(
      fc.property(startArb, ([count, start]) => {
        const after = nextIndex(start, 'next', count);
        if (after === start) return; // already on the last section
        expect(nextIndex(after, 'prev', count)).toBe(start);
      }),
      { numRuns: 300 },
    );
  });

  it('close and none never move (property)', () => {
    fc.assert(
      fc.property(startArb, fc.constantFrom<GuideAction>('close', 'none'), ([count, start], a) => {
        expect(nextIndex(start, a, count)).toBe(start);
      }),
      { numRuns: 200 },
    );
  });

  it('first and last jump to the ends (property)', () => {
    fc.assert(
      fc.property(startArb, ([count, start]) => {
        expect(nextIndex(start, 'first', count)).toBe(0);
        expect(nextIndex(start, 'last', count)).toBe(count - 1);
      }),
      { numRuns: 200 },
    );
  });

  it('clamps at both ends', () => {
    expect(nextIndex(0, 'prev', 7)).toBe(0);
    expect(nextIndex(6, 'next', 7)).toBe(6);
    expect(nextIndex(0, 'next', 0)).toBe(0);
  });
});
