/**
 * src/ui/hud.ts
 * Minimal heads-up display: where you are, eye state, fear, lantern fuel,
 * spell captions, what the mic heard, and the boss's dawn meter.
 * Reads GameState only. DOM is touched only when a displayed value changes.
 */

import './hud.css';
import type { GameState, FizzleReason } from '../game/stateMachine';
import { SPELLS } from '../config/spells';
import { FEAR_MAX, LANTERN_FUEL_MAX } from '../config/constants';
import { BOSS_HOLD_MS, bossStage } from '../game/bossFight';
import { ZONES, GEMS_TO_OPEN_ALTAR } from '../game/world';
import type { ZoneId } from '../game/world';
import { GEM_BEARERS, GEM_COLORS } from '../game/gems';
import { STAMINA_MAX } from '../game/player';
import { dangerLevel } from '../game/fearSystem';
import { NO_ANNOUNCE, reduceAnnouncement, reduceWhisper } from '../input/voice/whisperCaption';
import type { AnnounceState, WhisperCaption } from '../input/voice/whisperCaption';
import { spellHintWords } from '../input/voice/spellHints';
import type { HeardTranscript } from '../input/voice/voiceController';

const BLINK_FLASH_MS = 180;
/**
 * One of the player's two eyes, mirroring their own: open, shut for a blink,
 * or shut and glowing while held closed (Grave Sight).
 */
const EYE_SVGS = `
  <span class="eye">
    <svg class="eye-open" viewBox="0 0 56 30">
      <path d="M3 15 Q28 -6 53 15 Q28 36 3 15 Z" />
      <circle cx="28" cy="15" r="6" />
    </svg>
    <svg class="eye-closed" viewBox="0 0 56 30">
      <path d="M3 13 Q28 30 53 13" />
      <path d="M14 20 L11 26 M28 23 L28 29 M42 20 L45 26" />
    </svg>
    <svg class="eye-sight" viewBox="0 0 56 30">
      <path d="M3 13 Q28 30 53 13" />
      <path d="M14 20 L11 26 M28 23 L28 29 M42 20 L45 26" />
    </svg>
  </span>`;
const PANIC_FEAR = 60;
const RING_RADIUS = 36;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
/** A little red at the edges — never more than this. */
const DANGER_MAX_OPACITY = 0.65;
/** Above this much danger the red throbs like a pulse. */
const DANGER_PULSE = 0.7;

interface Hud {
  root: HTMLElement;
  danger: HTMLElement;
  zone: HTMLElement;
  gems: HTMLElement;
  gemSlots: HTMLElement[];
  eye: HTMLElement;
  fear: HTMLElement;
  fearFill: HTMLElement;
  fuelFill: HTMLElement;
  breath: HTMLElement;
  breathFill: HTMLElement;
  caption: HTMLElement;
  heard: HTMLElement;
  announce: HTMLElement;
  boss: HTMLElement;
  bossRing: SVGCircleElement;
  bossSecs: HTMLElement;
  bossShield: HTMLElement;
}

/** Last values written to the DOM — skip writes when nothing changed. */
const last = {
  zone: '',
  eye: '',
  fear: -1,
  panic: false,
  fuel: -1,
  spellAt: 0,
  bossActive: false,
  bossSecs: -1,
  bossRing: -1,

  bossShield: '',
  fizzleAt: 0,
  hidden: false,
  danger: -1,
  dangerPulse: false,
  gems: -1,
  gemsSpent: false,
  breath: -1,
  breathShown: false,
  winded: false,
};

let _hud: Hud | null = null;

export function initHud(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="hud-danger" aria-hidden="true"><div class="hud-danger-pulse"></div></div>
    <div class="hud-zone" aria-live="polite"></div>
    <div class="hud-gems" title="Gemstones — the altar opens for ${GEMS_TO_OPEN_ALTAR}">
      ${GEM_BEARERS.map(() => '<span class="hud-gem">◆</span>').join('')}
    </div>

    <div class="hud-hint">H how to play · I gemstones</div>
    <div class="hud-eye" data-eye="open" aria-hidden="true">
      ${['left', 'right'].map(() => EYE_SVGS).join('')}
    </div>

    <div class="hud-fear">
      <div class="hud-fear-track"><div class="hud-fear-fill"></div></div>
      <span>FEAR</span>
    </div>

    <div class="hud-fuel">
      <span>LANTERN</span>
      <div class="hud-fuel-track"><div class="hud-fuel-fill"></div></div>
    </div>

    <div class="hud-breath">
      <span>BREATH</span>
      <div class="hud-breath-track"><div class="hud-breath-fill"></div></div>
    </div>

    <div class="hud-caption" role="status" aria-live="polite"></div>
    <div class="hud-heard" aria-live="off"></div>
    <div class="hud-sr" aria-live="polite" aria-atomic="true"></div>
    <ul class="hud-spells" aria-label="Spells you can speak"></ul>

    <div class="hud-boss" aria-live="polite">
      <svg viewBox="0 0 84 84">
        <circle class="hud-boss-track" cx="42" cy="42" r="${RING_RADIUS}" />
        <circle class="hud-boss-ring" cx="42" cy="42" r="${RING_RADIUS}"
          stroke-dasharray="${RING_LENGTH}" stroke-dashoffset="0" />
      </svg>
      <div class="hud-boss-secs"></div>
      <div class="hud-boss-shield"></div>
    </div>

  `;

  _hud = {
    root,
    danger: query(root, '.hud-danger'),
    zone: query(root, '.hud-zone'),
    gems: query(root, '.hud-gems'),
    gemSlots: Array.from(root.querySelectorAll<HTMLElement>('.hud-gem')),
    eye: query(root, '.hud-eye'),
    fear: query(root, '.hud-fear'),
    fearFill: query(root, '.hud-fear-fill'),
    fuelFill: query(root, '.hud-fuel-fill'),
    breath: query(root, '.hud-breath'),
    breathFill: query(root, '.hud-breath-fill'),
    caption: query(root, '.hud-caption'),
    heard: query(root, '.hud-heard'),
    announce: query(root, '.hud-sr'),
    boss: query(root, '.hud-boss'),
    bossRing: queryRing(root),
    bossSecs: query(root, '.hud-boss-secs'),
    bossShield: query(root, '.hud-boss-shield'),
  };

  // The spell words, from the config, built once.
  const hints = query(root, '.hud-spells');
  for (const word of spellHintWords(SPELLS)) {
    const item = document.createElement('li');
    item.textContent = word;
    hints.appendChild(item);
  }

  resetCache();
  return () => {
    window.clearTimeout(_heardTimer);
    _whisper = null;
    _announce = NO_ANNOUNCE;
    root.innerHTML = '';
    _hud = null;
  };
}

export function updateHud(state: GameState): void {
  if (_hud === null) return;
  const h = _hud;
  const now = Date.now();

  // Nothing on screen until you are inside the gate
  const hidden =
    state.phase === 'TITLE' ||
    state.phase === 'CALIBRATION' ||
    state.phase === 'WIN' ||
    state.phase === 'DEFEAT';
  if (hidden !== last.hidden) {
    h.root.classList.toggle('hud-hidden', hidden);
    last.hidden = hidden;
  }

  // Where you are — announced as you enter each part of the graveyard
  const zone =
    state.phase === 'BOSS' || state.phase === 'TRAPPED' ? 'The Altar' : zoneName(state.zone);
  if (zone !== last.zone) {
    h.zone.textContent = zone;
    h.zone.classList.remove('arrive');
    void h.zone.offsetWidth; // restart the fade
    if (zone !== '') h.zone.classList.add('arrive');
    last.zone = zone;
  }

  // Eye state — brief closed flash on every blink
  const eye = state.graveSightActive
    ? 'sight'
    : now - state.lastBlinkAt < BLINK_FLASH_MS
      ? 'closed'
      : 'open';
  if (eye !== last.eye) {
    h.eye.dataset['eye'] = eye;
    last.eye = eye;
  }

  // Fear
  const fear = Math.round(state.fearLevel);
  if (fear !== last.fear) {
    h.fearFill.style.transform = `scaleY(${fear / FEAR_MAX})`;
    last.fear = fear;
  }
  const panic = state.fearLevel >= PANIC_FEAR;
  if (panic !== last.panic) {
    h.fear.classList.toggle('panic', panic);
    last.panic = panic;
  }

  // Lantern fuel
  const fuel = Math.round(state.lanternFuel);
  if (fuel !== last.fuel) {
    h.fuelFill.style.transform = `scaleX(${fuel / LANTERN_FUEL_MAX})`;
    last.fuel = fuel;
  }

  updateDanger(h, state);
  updateGems(h, state);
  updateBreath(h, state);

  // Spell caption — retrigger the fade on every new cast
  if (state.activeSpell !== null && state.activeSpellAt !== last.spellAt) {
    const spell = SPELLS[state.activeSpell];
    h.caption.textContent = spell.label;
    h.caption.style.color = spell.color;
    h.caption.style.textShadow = `0 0 18px ${spell.color}`;
    h.caption.classList.remove('show');
    void h.caption.offsetWidth; // restart the CSS animation
    h.caption.classList.add('show');
    last.spellAt = state.activeSpellAt;
  }

  // A spell that did nothing — say why, quietly, in grey
  if (state.spellFizzle !== null && state.spellFizzleAt !== last.fizzleAt) {
    h.caption.textContent = FIZZLE_TEXT[state.spellFizzle];
    h.caption.style.color = '#7b8494';
    h.caption.style.textShadow = 'none';
    h.caption.classList.remove('show');
    void h.caption.offsetWidth;
    h.caption.classList.add('show', 'fizzle');
    last.fizzleAt = state.spellFizzleAt;
  } else if (state.activeSpellAt === last.spellAt && state.spellFizzleAt !== last.fizzleAt) {
    h.caption.classList.remove('fizzle');
  }

  updateBoss(h, state);
}

const FIZZLE_TEXT: Record<FizzleReason, string> = {
  COOLDOWN: 'the words catch in your throat',
  NO_FUEL: 'the lantern only sputters',
  NO_TARGET: 'nothing answers',
  UNMOVED: 'bound in its shroud — the word cannot move it',
};

// ── Internals ──────────────────────────────────────────────────────────────

/** The edges of the screen redden as danger closes in, and throb when it is near. */
function updateDanger(h: Hud, state: GameState): void {
  const live = state.phase === 'PLAY' || state.phase === 'TRAPPED' || state.phase === 'BOSS';
  const danger = live ? Math.round(dangerLevel(state) * 50) / 50 : 0;
  if (danger !== last.danger) {
    h.danger.style.opacity = String(danger * DANGER_MAX_OPACITY);
    last.danger = danger;
  }
  const pulse = danger >= DANGER_PULSE;
  if (pulse !== last.dangerPulse) {
    h.danger.classList.toggle('pulse', pulse);
    last.dangerPulse = pulse;
  }
}

/** One slot per guardian's gemstone, lit in that gem's colour once you carry it. */
function updateGems(h: Hud, state: GameState): void {
  // At the altar the stones are spent: the boss's dawn meter takes their place.
  const spent = state.phase === 'TRAPPED' || state.phase === 'BOSS';
  if (spent !== last.gemsSpent) {
    h.gems.classList.toggle('spent', spent);
    last.gemsSpent = spent;
  }
  const count = state.gems.length;
  if (count === last.gems) return;
  h.gemSlots.forEach((slot, i) => {
    const kind = GEM_BEARERS[i];
    const held = kind !== undefined && state.gems.includes(kind);
    const color = kind === undefined ? undefined : GEM_COLORS[kind];
    slot.classList.toggle('held', held);
    slot.style.color = held && color !== undefined ? color : '';
    slot.style.textShadow = held && color !== undefined ? `0 0 10px ${color}` : '';
  });
  h.gems.classList.toggle('open', count >= GEMS_TO_OPEN_ALTAR);
  h.gems.classList.toggle('any', count > 0);
  if (count > last.gems && last.gems >= 0) {
    h.gems.classList.remove('took');
    void h.gems.offsetWidth; // restart the flash
    h.gems.classList.add('took');
  }
  last.gems = count;
}

/** Breath: shown only while it is being spent or coming back. */
function updateBreath(h: Hud, state: GameState): void {
  const breath = Math.round(state.stamina);
  if (breath !== last.breath) {
    h.breathFill.style.transform = `scaleX(${breath / STAMINA_MAX})`;
    last.breath = breath;
  }
  const shown = state.running || breath < STAMINA_MAX;
  if (shown !== last.breathShown) {
    h.breath.classList.toggle('shown', shown);
    last.breathShown = shown;
  }
  if (state.exhausted !== last.winded) {
    h.breath.classList.toggle('winded', state.exhausted);
    last.winded = state.exhausted;
  }
}

function updateBoss(h: Hud, state: GameState): void {
  const active = state.phase === 'BOSS';
  if (active !== last.bossActive) {
    h.boss.classList.toggle('active', active);
    last.bossActive = active;
  }
  if (!active) return;

  const secs = Math.ceil(state.bossTimerRemaining / 1000);
  if (secs !== last.bossSecs) {
    h.bossSecs.textContent = String(secs);
    last.bossSecs = secs;
  }

  // The dawn meter: the ring empties as you hold its gaze; quantised to avoid a write every frame
  const ring = Math.round((1 - state.bossTimerRemaining / BOSS_HOLD_MS) * 200);
  if (ring !== last.bossRing) {
    h.bossRing.setAttribute('stroke-dashoffset', String((ring / 200) * RING_LENGTH));
    last.bossRing = ring;
  }

  const now = Date.now();
  const stage = bossStage(state, now);
  const close = state.bossDistance < 5;
  const warded = state.bossBlinkCount === 0;
  const shield =
    stage === 'RISING'
      ? 'IT RISES — DO NOT LOOK AWAY'
      : stage === 'BOUND'
        ? 'DAWN HOLDS IT — SPEAK THE LAST WORD: REST'
        : !warded
          ? 'YOUR WARD IS BROKEN — DO NOT BLINK AGAIN'
          : close
            ? 'IT IS ON YOU — DO NOT BLINK'
            : 'HOLD IT IN YOUR GAZE UNTIL DAWN · DO NOT BLINK';
  if (shield !== last.bossShield) {
    h.bossShield.textContent = shield;
    h.bossShield.classList.toggle('broken', close || !warded);
    h.bossShield.classList.toggle('bound', stage === 'BOUND');
    last.bossShield = shield;
  }
}

function zoneName(id: ZoneId | null): string {
  return ZONES.find((z) => z.id === id)?.name ?? '';
}

function resetCache(): void {
  last.zone = '';
  last.eye = '';
  last.fear = -1;
  last.panic = false;
  last.fuel = -1;
  last.spellAt = 0;
  last.bossActive = false;
  last.bossSecs = -1;
  last.bossRing = -1;

  last.bossShield = '';
  last.fizzleAt = 0;
  last.hidden = false;
  last.danger = -1;
  last.dangerPulse = false;
  last.gems = -1;
  last.gemsSpent = false;
  last.breath = -1;
  last.breathShown = false;
  last.winded = false;
}

function query(root: HTMLElement, selector: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(selector);
  if (el === null) throw new Error(`HUD element missing: ${selector}`);
  return el;
}

function queryRing(root: HTMLElement): SVGCircleElement {
  const el = root.querySelector<SVGCircleElement>('.hud-boss-ring');
  if (el === null) throw new Error('HUD element missing: .hud-boss-ring');
  return el;
}

let _heardTimer = 0;
let _whisper: WhisperCaption | null = null;
let _announce: AnnounceState = NO_ANNOUNCE;

/**
 * Show what the microphone heard as a faint whisper. The caption logic (text,
 * tint, how long it lives) is pure and lives in whisperCaption.ts; this only
 * applies it. Runs once per speech result, never per frame. A screen reader
 * hears one confirmation per utterance, from the hidden live region.
 */
export function showHeard(heard: HeardTranscript): void {
  if (_hud === null) return;
  const now = Date.now();

  const spoken = reduceAnnouncement(_announce, heard, now);
  _announce = spoken.state;
  // A fresh text node each time, so an identical phrase is announced again.
  if (spoken.text !== null) _hud.announce.replaceChildren(document.createTextNode(spoken.text));

  const next = reduceWhisper(_whisper, heard, now);
  if (next === null || next === _whisper) return;
  _whisper = next;
  const el = _hud.heard;
  el.textContent = next.text;
  el.classList.toggle('matched', next.kind === 'matched');
  el.style.setProperty('--whisper-opacity', String(next.opacity));
  el.style.setProperty('--whisper-fade', `${next.fadeMs}ms`);
  if (next.color === null) el.style.removeProperty('--whisper-color');
  else el.style.setProperty('--whisper-color', next.color);
  el.classList.add('show');
  window.clearTimeout(_heardTimer);
  _heardTimer = window.setTimeout(() => el.classList.remove('show'), next.holdMs);
}
