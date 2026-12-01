/**
 * Tests for src/game/bossFight.ts — the Warden's staring contest.
 * Validates: FR-5.1 (boss after 5 wards), FR-5.2 (12 s no-blink countdown),
 * FR-5.3 (first blink breaks the shield, second is defeat, holding wins).
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { enterBoss, bossBlink, tickBoss, bossStage, BOSS_RISE_MS } from '../src/game/bossFight';
import { initialState } from '../src/game/stateMachine';
import type { GameState } from '../src/game/stateMachine';
import { BOSS_STARE_DURATION_MS } from '../src/config/constants';

const T0 = 1_000_000;
const STARE = T0 + BOSS_RISE_MS; // the moment the stare begins

function boss(): GameState {
  const playing: GameState = { ...initialState(), phase: 'PLAY', wardsSealed: 5 };
  return enterBoss(playing, T0);
}

describe('enterBoss', () => {
  it('clears the graveyard and starts the rise', () => {
    const withGhouls: GameState = {
      ...initialState(),
      phase: 'PLAY',
      graveSightActive: true,
      ghouls: [
        {
          id: 'g1',
          archetype: 'WEEPING_STONE',
          distance: 5,
          angleFromPlayer: 0,
          isSignalBearer: false,
          stunnedUntil: 0,
          silenced: false,
          silencedUntil: 0,
        },
      ],
    };
    const s = enterBoss(withGhouls, T0);
    expect(s.phase).toBe('BOSS');
    expect(s.ghouls).toHaveLength(0);
    expect(s.graveSightActive).toBe(false);
    expect(s.bossTimerStart).toBe(STARE);
    expect(s.bossTimerRemaining).toBe(BOSS_STARE_DURATION_MS);
    expect(s.bossBlinkCount).toBe(0);
    expect(bossStage(s, T0)).toBe('RISING');
    expect(bossStage(s, STARE)).toBe('STARE');
  });
});

describe('bossBlink', () => {
  it('forgives blinks while the Warden is rising', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: BOSS_RISE_MS - 1 }), (dt) => {
        const s = bossBlink(boss(), T0 + dt);
        expect(s.bossBlinkCount).toBe(0);
        expect(s.phase).toBe('BOSS');
      }),
    );
  });

  it('first blink in the stare breaks the shield and he surges — the run continues', () => {
    const s = bossBlink(boss(), STARE + 500);
    expect(s.bossBlinkCount).toBe(1);
    expect(s.bossSurgeAt).toBe(STARE + 500);
    expect(s.phase).toBe('BOSS');
    expect(s.isAlive).toBe(true);
  });

  it('second blink in the stare is defeat by the Warden', () => {
    const s = bossBlink(bossBlink(boss(), STARE + 500), STARE + 900);
    expect(s.phase).toBe('DEFEAT');
    expect(s.defeatCause).toBe('WARDEN');
    expect(s.isAlive).toBe(false);
    expect(s.endedAt).toBe(STARE + 900);
  });

  it('the first blink does not reset the timer', () => {
    let s = tickBoss(boss(), STARE + 5000);
    const before = s.bossTimerRemaining;
    s = bossBlink(s, STARE + 5000);
    s = tickBoss(s, STARE + 5000);
    expect(s.bossTimerRemaining).toBe(before);
  });
});

describe('tickBoss', () => {
  it('holds the full timer while he rises', () => {
    const s = tickBoss(boss(), T0 + BOSS_RISE_MS / 2);
    expect(s.bossTimerRemaining).toBe(BOSS_STARE_DURATION_MS);
    expect(s.phase).toBe('BOSS');
  });

  it('counts down during the stare and never goes negative', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: BOSS_STARE_DURATION_MS * 3 }), (elapsed) => {
        const s = tickBoss(boss(), STARE + elapsed);
        expect(s.bossTimerRemaining).toBeGreaterThanOrEqual(0);
        expect(s.bossTimerRemaining).toBeLessThanOrEqual(BOSS_STARE_DURATION_MS);
      }),
    );
  });

  it('holding the stare to zero is a win at dawn', () => {
    const s = tickBoss(boss(), STARE + BOSS_STARE_DURATION_MS);
    expect(s.phase).toBe('WIN');
    expect(s.bossTimerRemaining).toBe(0);
    expect(s.endedAt).toBe(STARE + BOSS_STARE_DURATION_MS);
  });

  it('one forgiven slip (first blink) can still win', () => {
    let s = bossBlink(boss(), STARE + 3000);
    s = tickBoss(s, STARE + BOSS_STARE_DURATION_MS + 1);
    expect(s.phase).toBe('WIN');
  });

  it('any blink sequence during the stare: ≥2 blinks always ends in defeat, <2 never does', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: BOSS_STARE_DURATION_MS - 1 }), { maxLength: 6 }),
        (offsets) => {
          let s = boss();
          for (const o of [...offsets].sort((a, b) => a - b)) s = bossBlink(s, STARE + o);
          expect(s.phase === 'DEFEAT').toBe(offsets.length >= 2);
        },
      ),
    );
  });
});
