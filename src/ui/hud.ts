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
import { BOSS_HOLD_MS } from '../game/bossFight';
import { ZONES } from '../game/world';
import type { ZoneId } from '../game/world';
import { NO_ANNOUNCE, reduceAnnouncement, reduceWhisper } from '../input/voice/whisperCaption';
import type { AnnounceState, WhisperCaption } from '../input/voice/whisperCaption';
import { spellHintWords } from '../input/voice/spellHints';
import type { HeardTranscript } from '../input/voice/voiceController';

const BLINK_FLASH_MS = 180;
const PANIC_FEAR = 60;
const RING_RADIUS = 36;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

interface Hud {
  root: HTMLElement;
  zone: HTMLElement;
  eye: HTMLElement;
  fear: HTMLElement;
  fearFill: HTMLElement;
  fuelFill: HTMLElement;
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
};

let _hud: Hud | null = null;

export function initHud(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="hud-zone" aria-live="polite"></div>

    <div class="hud-eye" data-eye="open" aria-hidden="true">
      <svg class="eye-open" viewBox="0 0 56 30">
        <path d="M3 15 Q28 -6 53 15 Q28 36 3 15 Z" />
        <circle cx="28" cy="15" r="6" />
      </svg>
      <svg class="eye-closed" viewBox="0 0 56 30">
        <path d="M3 13 Q28 30 53 13" />
        <path d="M14 20 L11 26 M28 23 L28 29 M42 20 L45 26" />
      </svg>
      <svg class="eye-sight" viewBox="0 0 56 30">
        <path d="M3 15 Q28 -6 53 15 Q28 36 3 15 Z" />
        <path d="M28 6 L34 15 L28 24 L22 15 Z" />
      </svg>
    </div>

    <div class="hud-fear">
      <div class="hud-fear-track"><div class="hud-fear-fill"></div></div>
      <span>FEAR</span>
    </div>

    <div class="hud-fuel">
      <span>LANTERN</span>
      <div class="hud-fuel-track"><div class="hud-fuel-fill"></div></div>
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
    zone: query(root, '.hud-zone'),
    eye: query(root, '.hud-eye'),
    fear: query(root, '.hud-fear'),
    fearFill: query(root, '.hud-fear-fill'),
    fuelFill: query(root, '.hud-fuel-fill'),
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
};

// ── Internals ──────────────────────────────────────────────────────────────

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
  const rising = state.bossTimerStart !== null && now < state.bossTimerStart;
  const close = state.bossDistance < 5;
  const shield = rising
    ? 'IT RISES — DO NOT LOOK AWAY'
    : close
      ? 'IT IS ON YOU — DO NOT BLINK'
      : 'HOLD IT IN YOUR GAZE UNTIL DAWN';
  if (shield !== last.bossShield) {
    h.bossShield.textContent = shield;
    h.bossShield.classList.toggle('broken', close);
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
