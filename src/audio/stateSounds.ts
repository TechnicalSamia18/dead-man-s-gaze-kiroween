/**
 * src/audio/stateSounds.ts
 * Plays one-shot cues when the game state crosses a moment: the boss rising,
 * its surge, dawn, defeat, a spell that fizzles, a gemstone taken, the altar's
 * seal breaking, a Mourner's wail let go and reaching you, a Howler's howl.
 * Reads state only — compares this frame with the last.
 *
 * NOTE for the audio engine (Person A): fold these into the engine's API when
 * it lands (playBossRise / playBossSurge / playVictory / playDefeat / playSpellFizzle …).
 */

import type { GameState } from '../game/stateMachine';
import { BOSS_RISE_MS } from '../game/bossFight';
import {
  playWardenRise,
  playWardenSurge,
  playDawn,
  playDefeat,
  playFizzle,
  playGemChime,
  playSealBreak,
  playWail,
  playWailHit,
  playHowl,
  playAmbush,
  playGateSlam,
} from './sfx';

export function updateStateSounds(prev: GameState, next: GameState): void {
  // Trapped: the iron gate behind you slams shut.
  if (prev.phase !== 'TRAPPED' && next.phase === 'TRAPPED') playGateSlam();
  if (prev.phase !== 'BOSS' && next.phase === 'BOSS') playWardenRise(BOSS_RISE_MS / 1000);
  if (next.bossSurgeAt !== prev.bossSurgeAt && next.bossSurgeAt > 0) playWardenSurge();
  if (prev.phase !== 'WIN' && next.phase === 'WIN') playDawn();
  if (prev.phase !== 'DEFEAT' && next.phase === 'DEFEAT') playDefeat();
  if (next.spellFizzleAt !== prev.spellFizzleAt && next.spellFizzleAt > 0) playFizzle();

  if (next.gemPickedAt !== prev.gemPickedAt && next.gemPickedAt > 0) playGemChime();
  if (next.altarOpenedAt !== prev.altarOpenedAt && next.altarOpenedAt > 0) playSealBreak();
  // The dawn takes hold of it: the same deep toll as the seal breaking.
  if (next.bossBoundAt > 0 && prev.bossBoundAt === 0) playSealBreak();

  // Something appearing out of nowhere, somewhere behind you.
  if (next.lastAmbushAt !== prev.lastAmbushAt && next.lastAmbushAt > 0) playAmbush();

  const known = new Set(prev.wails.map((w) => w.id));
  if (next.wails.some((w) => !known.has(w.id))) playWail();
  if (next.wailHitAt !== prev.wailHitAt && next.wailHitAt > 0) playWailHit();
  if (next.howlAt !== prev.howlAt && next.howlAt > 0) playHowl();
}
