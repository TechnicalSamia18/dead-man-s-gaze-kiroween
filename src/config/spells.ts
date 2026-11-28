/**
 * Spell Configuration — src/config/spells.ts
 * DO NOT rename spell keys without agreement from both team members.
 */

import type { SpellId } from '../input/events';

export interface SpellConfig {
  id: SpellId;
  /** Display name shown in HUD captions */
  label: string;
  /** Keyboard fallback key (1–5) */
  key: string;
  /** Short description of the in-game effect */
  effect: string;
  /** Visual effect color (hex) */
  color: string;
  /** How long the spell effect lasts in ms */
  durationMs: number;
}

export const SPELL_COOLDOWN_MS = 1500;

export const SPELLS: Record<SpellId, SpellConfig> = {
  begone: {
    id: 'begone',
    label: 'BEGONE',
    key: '1',
    effect: 'Banishes the nearest ghoul within your gaze cone.',
    color: '#f43f5e',
    durationMs: 800,
  },
  ignite: {
    id: 'ignite',
    label: 'IGNITE',
    key: '2',
    effect: 'Flares the lantern for 4s, stunning shadow-stalkers and burning back fog.',
    color: '#ff9d42',
    durationMs: 4000,
  },
  silence: {
    id: 'silence',
    label: 'SILENCE',
    key: '3',
    effect: 'Suppresses whispers and reduces Fear Meter by 25%.',
    color: '#6ee7b7',
    durationMs: 1000,
  },
  reveal: {
    id: 'reveal',
    label: 'REVEAL',
    key: '4',
    effect: 'Sends a sonar pulse outlining all nearby ghouls for 3s.',
    color: '#818cf8',
    durationMs: 3000,
  },
  rest: {
    id: 'rest',
    label: 'REST',
    key: '5',
    effect: 'Seals an active cursed ward on a stunned sigil-bearing ghoul.',
    color: '#a3e635',
    durationMs: 1200,
  },
};
