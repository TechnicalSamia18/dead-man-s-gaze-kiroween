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
import { GEMS_TO_OPEN_ALTAR } from '../game/world';
import { distanceTo } from '../game/ghoulAI';
import { LANTERN_IGNITE_COST } from '../config/constants';
import { introStage } from '../render/intro';
import type { IntroStage } from '../render/intro';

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
  POCONG: "Wrapped like a corpse… and it hops. Every time I blink, it's closer.",
  SHADE: "Something cold just moved past me. I can't see it… I have to reveal it.",
  MOURNER: 'A woman, far off, wailing. Her scream — it\'s coming for me.',
  HOWLER: "If that thing howls, everything here wakes. Don't take your eyes off it.",
  BRUTE: "It doesn't care that I'm watching. It just keeps coming.",
};

/** The gate, before the vigil begins: what you think as the graveyard takes you in. */
const INTRO_LINES: Partial<Record<IntroStage, [string, string]>> = {
  OPENING: ['gate-open', "The gate… it's opening on its own."],
  WALKING: ['gate-pull', "Something in there is pulling me in — my feet won't stop."],
};

interface Voice {
  el: HTMLElement;
  queue: string[];
  showingUntil: number;
  spoken: Set<string>;
  prev: GameState | null;
  intro: IntroStage;
}

let _v: Voice | null = null;

export function initMonologue(parent: HTMLElement): () => void {
  const el = document.createElement('div');
  el.className = 'monologue';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  parent.appendChild(el);
  _v = { el, queue: [], showingUntil: 0, spoken: new Set(), prev: null, intro: introStage() };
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
  // The gate opening by itself, and the pull through it.
  const stage = introStage();
  if (stage !== v.intro) {
    v.intro = stage;
    const line = INTRO_LINES[stage];
    if (line !== undefined) say(v, line[0], line[1], true);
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

  // Something wakes up near you — or is suddenly there, already awake
  for (const g of s.ghouls) {
    if (!g.awake) continue;
    const before = prev.ghouls.find((p) => p.id === g.id);
    if (before === undefined || !before.awake) {
      if (before === undefined && g.wanderer) {
        say(v, 'ambush', "Where did that come from? It wasn't there a moment ago.", true);
      }
      say(v, `wake:${g.archetype}`, WAKE_LINES[g.archetype]);
    }
  }

  // Laid to rest — and nothing left behind
  if (s.restNoGemAt !== prev.restNoGemAt && s.restNoGemAt > 0) {
    say(v, 'no-gem', 'Ohh… so not all of them have a gemstone.', true);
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
  if (s.spellFizzle === 'UNMOVED' && s.spellFizzleAt !== prev.spellFizzleAt) {
    say(v, 'unmoved', "It won't move. The word just slides off its shroud.");
  }
  if (s.exhausted && !prev.exhausted) say(v, 'winded', "I can't breathe… I have to stop running.");

  // The things they do to you from afar
  if (s.wailHitAt !== prev.wailHitAt)
    say(v, 'wail-hit', "Her scream went right through me— the lantern's guttering.", true);
  if (s.howlAt !== prev.howlAt) say(v, 'howl', 'That howl… everything out there heard it.', true);

  // The gemstones, and the altar that wants them
  if (s.gems.length > prev.gems.length) {
    if (s.gems.length === 1) {
      say(
        v,
        'gem-1',
        `A stone, still warm… glowing. The altar wants these. I need ${spoken(GEMS_TO_OPEN_ALTAR)}.`,
      );
    }
    if (s.gems.length === GEMS_TO_OPEN_ALTAR) {
      say(v, 'gem-all', 'Five. The stones are singing. The altar will let me in now.', true);
    }
  }
  if (s.sealTouchedAt !== prev.sealTouchedAt && s.gems.length < GEMS_TO_OPEN_ALTAR) {
    say(
      v,
      `seal:${s.gems.length}`,
      s.gems.length === 0
        ? `Why can't I get to the altar? It wants the stones… ${spoken(GEMS_TO_OPEN_ALTAR)} of them.`
        : `Why can't I get to the altar? I have ${spoken(s.gems.length)} of the stones… I need ${spoken(GEMS_TO_OPEN_ALTAR)}.`,
      true, // shown the moment you hit the seal, ahead of the zone and creature lines
    );
  }

  // Back from the dark, where the last guardian fell
  if (s.respawnedAt !== prev.respawnedAt && s.respawnedAt !== 0) {
    v.spoken.delete('respawn'); // every time you come back
    say(v, 'respawn', "I'm back… where I laid it to rest. The stones are still with me.", true);
  }

  // The altar takes you
  if (s.phase === 'TRAPPED' && prev.phase !== 'TRAPPED') {
    say(v, 'trap-gate', 'The gate slammed shut behind me. Nothing gets in… and I can’t get out.', true);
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
    say(v, 'boss-rule', "If I look away it moves. Hold its eyes until dawn — and don't blink.");
  }
  if (s.phase === 'BOSS' && s.bossBlinkCount > prev.bossBlinkCount && s.bossBlinkCount === 1) {
    say(v, 'ward', "I blinked— it's on me. I can't blink again. I can't.", true);
  }
  if (s.phase === 'BOSS' && s.bossBoundAt > 0 && prev.bossBoundAt === 0) {
    say(v, `bound:${s.bossBoundAt}`, "Dawn has it — it can't move! The last word… Rest!", true);
  }
  if (s.phase === 'BOSS' && s.bossBoundAt === 0 && prev.bossBoundAt > 0) {
    say(v, `free:${prev.bossBoundAt}`, "Too slow — it's tearing free!", true);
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

/** The inner voice says numbers as words ("five", not "5"). */
function spoken(n: number): string {
  const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  return words[n] ?? String(n);
}
