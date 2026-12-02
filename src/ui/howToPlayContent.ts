/**
 * src/ui/howToPlayContent.ts
 * The how-to-play guide's words, built from the game's own values: spells from
 * src/config/spells.ts, tuning from src/config/constants.ts and the exported
 * numbers in src/game/. Pure — no DOM, no eventBus, no side effects — so the
 * tests can check every rule against the code it describes.
 *
 * Where the design docs and the code disagree, this follows the code (see
 * .kiro/specs/how-to-play/requirements.md).
 */
import { SPELLS } from '../config/spells';
import type { SpellConfig } from '../config/spells';
import type { SpellId } from '../input/events';
import {
  DOUBLE_BLINK_WINDOW_MS,
  FEAR_MAX,
  FEAR_MIN,
  FEAR_SHOUT_SPIKE,
  FEAR_SILENCE_REDUCTION,
  FEAR_WHISPER_HOUND_THRESHOLD,
  GAZE_CONE_HALF_ANGLE_RAD,
  GHOUL_BLINK_STEP_BASE,
  GHOUL_BLINK_STEP_MAX,
  HEAD_YAW_MAX_RAD,
  LANTERN_FUEL_MAX,
  LANTERN_FUEL_REGEN_PER_SECOND,
  LANTERN_IGNITE_COST,
  LONG_CLOSE_THRESHOLD_MS,
  SPELL_COOLDOWN_MS,
} from '../config/constants';
import {
  BEGONE_PUSH,
  DECOY_SHRIEK_FEAR,
  GHOST_TOUCH_FEAR,
  IGNITE_RADIUS,
  IGNITE_STUN_MS,
  SILENCE_DURATION_MS,
  SPELL_RANGE,
} from '../game/stateMachine';
import { BRUTE_WOUNDS, GAZE_RANGE, isKiller } from '../game/ghoulAI';
import {
  BOSS_BEGONE_PUSH,
  BOSS_BIND_MS,
  BOSS_BLINKS_ALLOWED,
  BOSS_HOLD_MS,
  BOSS_IGNITE_PUSH,
  SUMMON_AT,
} from '../game/bossFight';
import { WALK_SPEED } from '../game/player';
import { ALTAR_TRIGGER_RADIUS, GEMS_TO_OPEN_ALTAR, SPAWNS, ZONES, zoneAt } from '../game/world';
import type { CreatureKind } from '../game/world';
import { GEM_BEARERS, GEM_COLORS } from '../game/gems';
import { WAIL_FUEL } from '../game/stateMachine';

export type SectionId =
  'goal' | 'eyes' | 'moving' | 'voice' | 'guardians' | 'dead' | 'keys' | 'privacy';

/** One line of the guide: an optional lead word (a spell or a creature), keys, and text. */
export interface GuideLine {
  readonly text: string;
  /** Shown first, emphasised; a spell word carries its colour. */
  readonly lead?: { readonly text: string; readonly color?: string };
  /** Keyboard keys, shown as <kbd>, in order. */
  readonly keys?: readonly string[];
}

export interface Section {
  readonly id: SectionId;
  readonly title: string;
  readonly lines: readonly GuideLine[];
}

type SpellRecord = Readonly<Record<SpellId, SpellConfig>>;

// ── Units ────────────────────────────────────────────────────────────────

/** Milliseconds as seconds: 15000 → '15 s', 1500 → '1.5 s'. */
export function seconds(ms: number): string {
  return `${Number((ms / 1000).toFixed(1))} s`;
}

/** Radians as whole degrees: 0.698 → '40°'. */
export function degrees(rad: number): string {
  return `${Math.round((rad * 180) / Math.PI)}°`;
}

/** Metres to one decimal: 8 → '8 m', 2.4 → '2.4 m'. */
export function metres(m: number): string {
  return `${Number(m.toFixed(1))} m`;
}

/** A fraction of the dawn meter: ⅓ / ⅔ / ½ where they fit, else a percentage. */
function fraction(f: number): string {
  const named: readonly [number, string][] = [
    [1 / 3, '⅓'],
    [2 / 3, '⅔'],
    [1 / 2, '½'],
    [1 / 4, '¼'],
    [3 / 4, '¾'],
  ];
  const hit = named.find(([v]) => Math.abs(v - f) < 0.005);
  return hit === undefined ? `${Math.round(f * 100)}%` : hit[1];
}

function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}

const word = (id: SpellId): string => SPELLS[id].label.toLowerCase();

// ── Spells ───────────────────────────────────────────────────────────────

/**
 * What each known spell does, written from stateMachine.ts. spells.ts `effect`
 * strings predate the free-roam game (REST still "seals a ward"), so they are
 * only the fallback for a spell this guide doesn't know yet.
 */
export const SPELL_GUIDE_TEXT: Partial<Record<SpellId, string>> = {
  begone: `Hurls the nearest thing in your gaze (within ${metres(SPELL_RANGE)}) ${metres(BEGONE_PUSH)} back. The ghost returns to her grave; a decoy dissolves.`,
  ignite: `The lantern flares: everything within ${metres(IGNITE_RADIUS)} is stunned for ${seconds(IGNITE_STUN_MS)}. Costs ${LANTERN_IGNITE_COST} fuel.`,
  silence: `Fear −${FEAR_SILENCE_REDUCTION}, and the Whisper-Hounds are deaf for ${seconds(SILENCE_DURATION_MS)}.`,
  reveal: `Outlines every true threat for ${seconds(SPELLS.reveal.durationMs)}. Decoys stay dark.`,
  rest: `Lays a stunned creature in your gaze to rest, for good. Stun it first with ${word('ignite')}.`,
};

/** One line per spell, in key order: word in its colour, its key, what it does. */
export function spellLines(spells: SpellRecord): readonly GuideLine[] {
  return Object.values(spells)
    .slice()
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((spell) => ({
      lead: { text: spell.label.toLowerCase(), color: spell.color },
      keys: [spell.key],
      text: SPELL_GUIDE_TEXT[spell.id] ?? spell.effect,
    }));
}

// ── Privacy (the README's Privacy section, verbatim as plain text) ──────────

export const PRIVACY_LINES: readonly string[] = [
  'Camera: face tracking (MediaPipe) runs entirely in your browser. No video frames leave your device. The MediaPipe runtime and face model are served by the game itself, not a CDN.',
  "No telemetry: MediaPipe's built-in usage logging (a request to odml.pa.googleapis.com) is blocked on both detection paths. On the default path, face tracking runs in a Web Worker that refuses any request to another origin. If the worker can't start, tracking falls back to the page, where the Content Security Policy refuses connections to any origin but the game's own.",
  'Microphone loudness (whisper vs. shout) is measured in your browser.',
  "Spoken spells use the browser's Web Speech API. In Chrome and Edge the browser sends your speech audio to its vendor's speech service (Google or Microsoft) to turn it into text. That is the browser's own feature, not a request from the game. Play with the keyboard (1–5) if you'd rather not use it.",
];

// ── Sections ─────────────────────────────────────────────────────────────

function goal(): Section {
  return {
    id: 'goal',
    title: 'Goal',
    lines: [
      { text: 'Walk north through the graveyard to the altar, and live until dawn.' },
      { text: `The way: ${ZONES.map((z) => z.name).join(' → ')}.` },
      {
        text: `The altar is sealed. You need ${GEMS_TO_OPEN_ALTAR} gemstones to enter: ${GEM_BEARERS.length} guardians on the way each carry a different one. Lay each to rest and take its stone.`,
      },
      {
        text: `With all ${GEMS_TO_OPEN_ALTAR}, come within ${metres(ALTAR_TRIGGER_RADIUS)} of the altar and your body is no longer yours. It walks you to the stone.`,
      },
      {
        text: 'Something giant climbs out of the earth. While you hold it in your gaze it cannot move, and the dawn meter fills.',
      },
      {
        text: `Do not blink. ${BOSS_BLINKS_ALLOWED === 1 ? 'Your first blink breaks your ward and it is on you' : `It forgives ${BOSS_BLINKS_ALLOWED} blinks`}; the next takes you. Look away and it circles behind you. At ${joinAnd(SUMMON_AT.map(fraction))} of the meter it calls crawlers.`,
      },
      {
        text: `Fill the meter (${seconds(BOSS_HOLD_MS)} of gaze in all) and dawn binds it. Say ${word('rest')} within ${seconds(BOSS_BIND_MS)} to lay it in the earth, and you win. Wait, and it tears free.`,
      },
      {
        text: 'You lose if anything that kills reaches you, or the thing at the altar does. On the end screen, double-blink or press Enter to play again.',
      },
    ],
  };
}

function eyes(): Section {
  return {
    id: 'eyes',
    title: 'Your eyes',
    lines: [
      {
        text: `Whatever you hold in your gaze cannot move: anything within ${degrees(GAZE_CONE_HALF_ANGLE_RAD)} of where you look, up to ${metres(GAZE_RANGE)} away, while your eyes are open.`,
      },
      {
        lead: { text: 'Blink' },
        text: 'Every waking thing gets its move. Stones step closer, crawlers lunge, she appears nearer. Fear rises a little.',
      },
      {
        lead: { text: 'Grave Sight' },
        text: `Keep your eyes closed for ${seconds(LONG_CLOSE_THRESHOLD_MS)}. True threats glow crimson and decoys vanish. But you are blind, and everything closes in.`,
      },
      {
        lead: { text: 'Double blink' },
        text: `Two blinks within ${seconds(DOUBLE_BLINK_WINDOW_MS)}: play again from the end screen. In play it counts as a blink.`,
      },
      {
        lead: { text: 'Turn your head' },
        text: `Glance up to ${degrees(HEAD_YAW_MAX_RAD)} left or right, on top of where your body faces.`,
      },
      { text: 'No webcam? A / D turn your body instead. The keyboard cannot glance.' },
    ],
  };
}

function moving(): Section {
  return {
    id: 'moving',
    title: 'Moving',
    lines: [
      {
        keys: ['↑', '↓'],
        text: `Walk forward and back (${metres(WALK_SPEED)} a second; backwards is slower).`,
      },
      { keys: ['←', '→'], text: 'Step sideways.' },
      { keys: ['A', 'D'], text: 'Turn.' },
      { text: 'Graves, trees and walls block you. You slide along them.' },
      { text: 'Everything sleeps where it was buried until you come near.' },
      { text: 'At the altar your feet are held: you can only turn and glance.' },
    ],
  };
}

function voice(spells: SpellRecord): Section {
  return {
    id: 'voice',
    title: 'Your voice',
    lines: [
      ...spellLines(spells),
      {
        text: `Spells need ${seconds(SPELL_COOLDOWN_MS)} between them. If nothing happens, the reason appears in grey.`,
      },
      {
        text: `Whisper them. A shout (or Shift) adds ${FEAR_SHOUT_SPIKE} fear and brings the Whisper-Hounds running. It does not make the spell stronger.`,
      },
      {
        text: "What you say appears faintly at the bottom, tinted in the spell's colour when it is heard. The words you can speak are listed bottom-right. Spoken spells work in Chrome and Edge.",
      },
    ],
  };
}

// ── The guardians and their gemstones ─────────────────────────────────────

/** Display names of the gem-bearing guardians. */
export const GUARDIAN_NAMES: Readonly<Partial<Record<CreatureKind, string>>> = {
  SHADE: 'Shade',
  MOURNER: 'Mourner',
  HOWLER: 'Howler',
  POCONG: 'Pocong',
  BRUTE: 'Brute',
};

/** How each guardian hunts and how to deal with it, written from ghoulAI.ts. */
const GUARDIAN_TEXT: Readonly<Partial<Record<CreatureKind, string>>> = {
  SHADE: `Unseen: it drifts toward you whether you watch or not, until ${word('reveal')} shows it. Then your gaze holds it.`,
  MOURNER: `Keeps her distance; while you look away she hurls her wail (fear, and lantern fuel). ${capital(word('silence'))} stops her voice.`,
  HOWLER:
    'Rushes you when you look away, lunges on every blink, and howls to wake everything near it.',
  POCONG: `Hops: once on every blink, and on while you look away. ${capital(word('begone'))} cannot move it.`,
  BRUTE: `Your gaze means nothing to it; it never stops walking. It takes ${BRUTE_WOUNDS} × ${word('rest')}.`,
};

function guardianZone(kind: CreatureKind): string {
  const spawn = SPAWNS.find((s) => s.kind === kind);
  const id = spawn === undefined ? null : zoneAt(spawn.at);
  return ZONES.find((z) => z.id === id)?.name ?? 'On the way';
}

/** One line per gem-bearing guardian, in the order you meet them, in its gem's colour. */
export function guardianLines(): readonly GuideLine[] {
  return GEM_BEARERS.map((kind) => {
    const color = GEM_COLORS[kind];
    const name = GUARDIAN_NAMES[kind] ?? capital(kind.toLowerCase());
    const kills = isKiller(kind) ? 'Kills.' : 'Cannot kill.';
    return {
      lead: color === undefined ? { text: name } : { text: name, color },
      text: `${guardianZone(kind)}. ${kills} ${GUARDIAN_TEXT[kind] ?? 'Carries a gemstone.'}`,
    };
  });
}

function guardians(): Section {
  return {
    id: 'guardians',
    title: 'The guardians',
    lines: [
      {
        text: `${GEM_BEARERS.length} guardians wait on the way, each carrying a different gemstone. Stun one with ${word('ignite')}, then ${word('rest')} it: its stone falls where it lay. Walk over it to take it. You need ${GEMS_TO_OPEN_ALTAR}.`,
      },
      ...guardianLines(),
    ],
  };
}

function dead(): Section {
  return {
    id: 'dead',
    title: 'The dead',
    lines: [
      {
        lead: { text: 'Weeping Stone' },
        text: `Kills. Steps closer every time you blink, ${metres(GHOUL_BLINK_STEP_BASE)} to ${metres(GHOUL_BLINK_STEP_MAX)}, further the more afraid you are. Holds still while you watch it.`,
      },
      {
        lead: { text: 'Crawler' },
        text: 'Kills. Rushes you, faster than you walk, whenever you are not looking at it. Keep it in your gaze.',
      },
      {
        lead: { text: 'Whisper-Hound' },
        text: `Kills. Blind; hunts by sound. Every spell draws it, a shout brings it running. Prowls when your eyes are shut or fear passes ${FEAR_WHISPER_HOUND_THRESHOLD}. ${capital(word('silence'))} stops it.`,
      },
      {
        lead: { text: 'Wailing Ghost' },
        text: `Cannot kill. Each blink she is closer, right in front of you. Her touch: +${GHOST_TOUCH_FEAR} fear. ${capital(word('begone'))} sends her home.`,
      },
      {
        lead: { text: 'Hollow Decoy' },
        text: `Cannot kill. Looks like a Weeping Stone, but its eyes flicker. Grave Sight hides it; ${word('reveal')} leaves it dark. Up close it shrieks: +${DECOY_SHRIEK_FEAR} fear.`,
      },
      {
        lead: { text: 'The thing beneath the altar' },
        text: `Hold it in your gaze. ${capital(word('ignite'))} stuns it and drives it back ${metres(BOSS_IGNITE_PUSH)}; ${word('begone')} shoves it ${metres(BOSS_BEGONE_PUSH)}.`,
      },
      {
        lead: { text: 'Fear' },
        text: `${FEAR_MIN}–${FEAR_MAX}. Blinking, shouting and things close by raise it; it drains while you stay calm. The more afraid you are, the further stones step.`,
      },
      {
        lead: { text: 'Lantern' },
        text: `${LANTERN_FUEL_MAX} fuel, refilling ${LANTERN_FUEL_REGEN_PER_SECOND} a second. ${capital(word('ignite'))} burns ${LANTERN_IGNITE_COST}; a Mourner's wail takes ${WAIL_FUEL}.`,
      },
    ],
  };
}

// ── Keys ─────────────────────────────────────────────────────────────────

/** A key the guide documents: its KeyboardEvent.code, its label, and what it does. */
export interface GuideKey {
  readonly code: string;
  readonly label: string;
  readonly action: string;
}

/**
 * Every key the game reacts to (keyboardFallback.ts, movementKeys.ts) plus the
 * guide's own keys. tests/howToPlayKeys.test.ts drives the real listeners and
 * fails if a bound key is missing here.
 */
export function guideKeys(spells: SpellRecord = SPELLS): readonly GuideKey[] {
  const spellKeys = Object.values(spells)
    .slice()
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((s) => ({ code: `Digit${s.key}`, label: s.key, action: `Cast ${s.label.toLowerCase()}` }));
  return [
    { code: 'Space', label: 'Space', action: 'Blink' },
    { code: 'KeyC', label: 'C', action: 'Grave Sight (hold)' },
    { code: 'Enter', label: 'Enter', action: 'Start; double blink' },
    ...spellKeys,
    { code: 'ShiftLeft', label: 'Shift', action: 'Run; with a spell key, shout' },
    { code: 'ShiftRight', label: 'Shift', action: 'Run; with a spell key, shout' },
    { code: 'ArrowUp', label: '↑', action: 'Walk forward' },
    { code: 'ArrowDown', label: '↓', action: 'Walk back' },
    { code: 'ArrowLeft', label: '←', action: 'Step left' },
    { code: 'ArrowRight', label: '→', action: 'Step right' },

    { code: 'KeyA', label: 'A', action: 'Turn left' },
    { code: 'KeyD', label: 'D', action: 'Turn right' },
    { code: 'KeyH', label: 'H', action: 'How to play' },
    { code: 'Escape', label: 'Esc', action: 'Close the guide' },
  ];
}

export const GUIDE_KEYS: readonly GuideKey[] = guideKeys();

function keys(spells: SpellRecord): Section {
  const all = guideKeys(spells);
  const label = (code: string): string => all.find((k) => k.code === code)?.label ?? code;
  const digits = all.filter((k) => k.code.startsWith('Digit')).map((k) => k.label);
  const words = joinAnd(spellLines(spells).map((l) => l.lead?.text ?? ''));
  return {
    id: 'keys',
    title: 'Keys',
    lines: [
      { lead: { text: 'Blink' }, keys: [label('Space')], text: 'Close your eyes for a moment.' },
      {
        lead: { text: 'Grave Sight' },
        keys: [label('KeyC')],
        text: `Hold for ${seconds(LONG_CLOSE_THRESHOLD_MS)}; let go to open your eyes.`,
      },
      {
        lead: { text: 'Double blink' },
        keys: [label('Enter')],
        text: 'Start from the title; play again from the end screen.',
      },
      { lead: { text: 'Spells' }, keys: digits, text: `Whisper ${words}.` },
      {
        lead: { text: 'Run / shout' },
        keys: [label('ShiftLeft')],
        text: 'Hold it while walking forward to run, until your breath runs out. Hold it with a spell key to shout.',
      },
      {
        lead: { text: 'Walk' },
        keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map(label),
        text: 'Forward, back, and step sideways.',
      },
      { lead: { text: 'Turn' }, keys: [label('KeyA'), label('KeyD')], text: 'Left and right.' },
      {
        lead: { text: 'This guide' },
        keys: [label('KeyH'), label('Escape')],
        text: 'Open it on the title screen; close it again. ← → change the section.',
      },
    ],
  };
}

function privacy(): Section {
  return { id: 'privacy', title: 'Privacy', lines: PRIVACY_LINES.map((text) => ({ text })) };
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The whole guide, in reading order. */
export function buildGuide(spells: SpellRecord = SPELLS): readonly Section[] {
  return [goal(), eyes(), moving(), voice(spells), guardians(), dead(), keys(spells), privacy()];
}
