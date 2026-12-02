/**
 * Spell Hints — src/input/voice/spellHints.ts
 *
 * Pure: lists the words a player can speak, taken from the spell config, so a
 * new spell in src/config/spells.ts shows up on screen with no other change.
 * No DOM, no eventBus.
 */
import type { SpellConfig } from '../../config/spells';
import type { SpellId } from '../events';

/** One lowercase word per spell (its `label`), ordered by its keyboard `key`. */
export function spellHintWords(spells: Readonly<Record<SpellId, SpellConfig>>): readonly string[] {
  const configs = Object.values(spells);
  configs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return configs.map((spell) => spell.label.toLowerCase());
}
