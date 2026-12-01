/**
 * src/audio/stateSounds.ts
 * Plays one-shot cues when the game state crosses a moment: the Warden
 * rising, his surge, dawn, defeat, a spell that fizzles.
 * Reads state only — compares this frame with the last.
 *
 * NOTE for the audio engine (Person A): fold these into the engine's API when
 * it lands (playBossRise / playBossSurge / playVictory / playDefeat / playSpellFizzle).
 */

import type { GameState } from '../game/stateMachine';
import { BOSS_RISE_MS } from '../game/bossFight';
import { playWardenRise, playWardenSurge, playDawn, playDefeat, playFizzle } from './sfx';

export function updateStateSounds(prev: GameState, next: GameState): void {
  if (prev.phase !== 'BOSS' && next.phase === 'BOSS') playWardenRise(BOSS_RISE_MS / 1000);
  if (next.bossSurgeAt !== prev.bossSurgeAt && next.bossSurgeAt > 0) playWardenSurge();
  if (prev.phase !== 'WIN' && next.phase === 'WIN') playDawn();
  if (prev.phase !== 'DEFEAT' && next.phase === 'DEFEAT') playDefeat();
  if (next.spellFizzleAt !== prev.spellFizzleAt && next.spellFizzleAt > 0) playFizzle();
}
