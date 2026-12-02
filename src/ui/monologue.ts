/**
 * src/ui/monologue.ts
 * The archivist's inner voice: short lines at the bottom of the screen at the
 * moments that matter — entering each part of the graveyard, the first time
 * something moves when you blink, the first time she appears, and the altar
 * taking your body. Each moment speaks once per night.
 *
 * Reads GameState only, comparing this frame with the last (like stateSounds).
 */

import type { GameState } from '../game/stateMachine';
import type { GhoulArchetype } from '../game/ghoulAI';
import type { ZoneId } from '../game/world';
import { distanceTo } from '../game/ghoulAI';
import { LANTERN_IGNITE_COST } from '../config/constants';

const LINE_MS = 4200;
const GAP_MS = 400;

const ZONE_LINES: Partial<Record<ZoneId, string>> = {
  CHAPEL: 'The chapel… its roof is gone. Something is breathing in there.',
  ROULETTE: 'A ring of black stone. And the thing at its centre has horns.',
  FOREST: 'The trees lean in. Something in the roots is listening… I must keep my voice down.',
  CRYPTS: 'So many crypts. Every one of them open.',
  ALTAR: 'There — red light between the trees. The altar.',
};

const WAKE_LINES: Record<GhoulArchetype, string> = {
  WEEPING_STONE: 'That statue… was it facing me before?',
  HOLLOW_DECOY: 'Another one… why does its light flicker like that?',
  CRAWLER: "Don't look away. Whatever happens — don't look away from it.",
  WHISPER_HOUND: "It has no eyes. It's hunting by sound.",
  WAILING_GHOST: "Who's there? …A girl? Out here?",
};

interface Voice {
  el: HTMLElement;
  queue: string[];
  showingUntil: number;
  spoken: Set<string>;
  prev: GameState | null;
}

let _v: Voice | null = null;

export function initMonologue(parent: HTMLElement): () => void {
  const el = document.createElement('div');
  el.className = 'monologue';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  parent.appendChild(el);
  _v = { el, queue: [], showingUntil: 0, spoken: new Set(), prev: null };
  return () => {
    el.remove();
    _v = null;
  };
}

export function updateMonologue(state: GameState): void {
  const v = _v;
  if (v === null) return;
  const prev = v.prev;
  v.prev = state;
  const now = Date.now();

  // A new night (restart): everything may be said again.
  if (
    prev !== null &&
    (prev.phase === 'WIN' || prev.phase === 'DEFEAT') &&
    state.phase === 'PLAY'
  ) {
    v.spoken.clear();
    v.queue.length = 0;
  }
  if (prev !== null) listen(v, prev, state, now);

  // Show the next line when the current one has had its time.
  if (now >= v.showingUntil) {
    v.el.classList.remove('show');
    const next = v.queue.shift();
    if (next !== undefined && now >= v.showingUntil + GAP_MS) {
      v.el.textContent = next;
      void v.el.offsetWidth; // restart the fade
      v.el.classList.add('show');
      v.showingUntil = now + LINE_MS;
    }
  }
}

/** Say a line — once per night unless `again` is true. Urgent lines jump the queue. */
function say(v: Voice, key: string, line: string, urgent = false): void {
  if (v.spoken.has(key)) return;
  v.spoken.add(key);
  if (urgent) {
    v.queue.unshift(line);
    v.showingUntil = 0; // interrupt whatever is showing
  } else {
    v.queue.push(line);
  }
}

function listen(v: Voice, prev: GameState, s: GameState, now: number): void {
  // The vigil begins
  if (
    prev.phase !== 'PLAY' &&
    s.phase === 'PLAY' &&
    prev.phase !== 'WIN' &&
    prev.phase !== 'DEFEAT'
  ) {
    say(
      v,
      'start',
      "The gate's shut behind me. The only way out is through… north, past the old chapel.",
    );
  }

  // Entering each part of the graveyard
  if (s.zone !== prev.zone && s.zone !== null) {
    const line = ZONE_LINES[s.zone];
    if (line !== undefined) say(v, `zone:${s.zone}`, line);
  }

  // Something wakes up near you
  for (const g of s.ghouls) {
    if (!g.awake) continue;
    const before = prev.ghouls.find((p) => p.id === g.id);
    if (before !== undefined && !before.awake) {
      say(v, `wake:${g.archetype}`, WAKE_LINES[g.archetype]);
    }
  }

  // The first blink that moves something
  if (s.lastBlinkAt !== prev.lastBlinkAt) {
    const moved = s.ghouls.some((g) => {
      const b = prev.ghouls.find((p) => p.id === g.id);
      return b !== undefined && g.awake && (b.x !== g.x || b.z !== g.z);
    });
    if (moved) say(v, 'blink-moved', "It moved. I'm sure it moved when I blinked.", true);
  }

  // She is suddenly right there
  if (
    s.ghouls.some(
      (g) =>
        g.archetype === 'WAILING_GHOST' &&
        g.startledAt === s.lastBlinkAt &&
        distanceTo(g, s.player) < 8,
    )
  ) {
    say(v, 'ghost-near', "She wasn't there a second ago.", true);
  }
  if (s.ghostTouchAt !== prev.ghostTouchAt)
    say(v, 'ghost-touch', "Her hand — like ice. I can't breathe—", true);
  if (s.decoyShriekAt !== prev.decoyShriekAt)
    say(v, 'decoy', '…Nothing. It was nothing. Just shadow and smoke.', true);

  // Your own body
  if (s.fearLevel >= 75 && prev.fearLevel < 75)
    say(v, 'panic', 'My heart is hammering. Breathe. Calm down. Breathe.');
  if (s.graveSightActive && !prev.graveSightActive) {
    say(v, 'gravesight', 'With my eyes shut… I can see them. Burning red through the dark.');
  }
  if (s.spellFizzle === 'NO_FUEL' && s.spellFizzleAt !== prev.spellFizzleAt) {
    say(v, 'fuel', 'The lantern is running dry…');
  } else if (s.lanternFuel < LANTERN_IGNITE_COST && prev.lanternFuel >= LANTERN_IGNITE_COST) {
    say(v, 'fuel-low', 'The flame is so low. I have to make it last.');
  }

  // The altar takes you
  if (s.phase === 'TRAPPED' && prev.phase !== 'TRAPPED') {
    say(v, 'trap-1', "What— I can't stop. My legs are moving on their own!", true);
    say(v, 'trap-2', "I'm trapped… I can't control my body. It's walking me to the stone.");
  }
  if (s.phase === 'BOSS' && prev.phase !== 'BOSS') {
    say(v, 'boss-rise', 'The ground is breaking open. Something is climbing out.', true);
  }
  if (
    s.phase === 'BOSS' &&
    s.bossTimerStart !== null &&
    now >= s.bossTimerStart &&
    (prev.bossTimerStart === null || now - 50 < s.bossTimerStart + 200)
  ) {
    say(v, 'boss-rule', 'If I look away it moves. I have to hold its eyes until dawn.');
  }
  if (s.bossSummons > prev.bossSummons)
    say(v, `summon:${s.bossSummons}`, 'More of them — behind me!', true);
  if (s.phase === 'BOSS' && s.bossDistance < 5 && prev.bossDistance >= 5) {
    say(
      v,
      `boss-close:${Math.round(now / 10000)}`,
      "It's right in front of me. Don't blink. Don't blink.",
      true,
    );
  }
}
