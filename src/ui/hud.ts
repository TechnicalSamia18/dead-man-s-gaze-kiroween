/**
 * src/ui/hud.ts
 * Minimal heads-up display: wards, eye state, fear, lantern fuel, spell
 * captions, the boss countdown ring, and the win/defeat line.
 * Reads GameState only. DOM is touched only when a displayed value changes.
 */

import './hud.css';
import type { GameState } from '../game/stateMachine';
import { SPELLS } from '../config/spells';
import {
  TOTAL_WARDS,
  FEAR_MAX,
  LANTERN_FUEL_MAX,
  BOSS_STARE_DURATION_MS,
} from '../config/constants';

const BLINK_FLASH_MS = 180;
const PANIC_FEAR = 60;
const RING_RADIUS = 36;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

interface Hud {
  root: HTMLElement;
  wards: HTMLElement[];
  eye: HTMLElement;
  fear: HTMLElement;
  fearFill: HTMLElement;
  fuelFill: HTMLElement;
  caption: HTMLElement;
  boss: HTMLElement;
  bossRing: SVGCircleElement;
  bossSecs: HTMLElement;
  bossShield: HTMLElement;
  end: HTMLElement;
}

/** Last values written to the DOM — skip writes when nothing changed. */
const last = {
  wards: -1,
  eye: '',
  fear: -1,
  panic: false,
  fuel: -1,
  spellAt: 0,
  bossActive: false,
  bossSecs: -1,
  bossRing: -1,
  bossBlinks: -1,
  end: '',
  hidden: false,
};

let _hud: Hud | null = null;

export function initHud(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="hud-wards" aria-label="Wards sealed">
      ${'<span class="hud-ward">⬡</span>'.repeat(TOTAL_WARDS)}
    </div>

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

    <div class="hud-boss" aria-live="polite">
      <svg viewBox="0 0 84 84">
        <circle class="hud-boss-track" cx="42" cy="42" r="${RING_RADIUS}" />
        <circle class="hud-boss-ring" cx="42" cy="42" r="${RING_RADIUS}"
          stroke-dasharray="${RING_LENGTH}" stroke-dashoffset="0" />
      </svg>
      <div class="hud-boss-secs"></div>
      <div class="hud-boss-shield">WARD SHIELD INTACT</div>
    </div>

    <div class="hud-end" role="alert"></div>
  `;

  _hud = {
    root,
    wards: Array.from(root.querySelectorAll<HTMLElement>('.hud-ward')),
    eye: query(root, '.hud-eye'),
    fear: query(root, '.hud-fear'),
    fearFill: query(root, '.hud-fear-fill'),
    fuelFill: query(root, '.hud-fuel-fill'),
    caption: query(root, '.hud-caption'),
    boss: query(root, '.hud-boss'),
    bossRing: queryRing(root),
    bossSecs: query(root, '.hud-boss-secs'),
    bossShield: query(root, '.hud-boss-shield'),
    end: query(root, '.hud-end'),
  };

  resetCache();
  return () => {
    root.innerHTML = '';
    _hud = null;
  };
}

export function updateHud(state: GameState): void {
  if (_hud === null) return;
  const h = _hud;
  const now = Date.now();

  // Nothing on screen until you are inside the gate
  const hidden = state.phase === 'TITLE' || state.phase === 'CALIBRATION';
  if (hidden !== last.hidden) {
    h.root.classList.toggle('hud-hidden', hidden);
    last.hidden = hidden;
  }

  // Wards
  if (state.wardsSealed !== last.wards) {
    h.wards.forEach((el, i) => el.classList.toggle('sealed', i < state.wardsSealed));
    last.wards = state.wardsSealed;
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

  updateBoss(h, state);
  updateEnd(h, state);
}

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

  // Ring empties as the stare holds; quantised to avoid a write every frame
  const ring = Math.round((1 - state.bossTimerRemaining / BOSS_STARE_DURATION_MS) * 200);
  if (ring !== last.bossRing) {
    h.bossRing.setAttribute('stroke-dashoffset', String((ring / 200) * RING_LENGTH));
    last.bossRing = ring;
  }

  if (state.bossBlinkCount !== last.bossBlinks) {
    const broken = state.bossBlinkCount > 0;
    h.bossShield.textContent = broken ? 'SHIELD BROKEN — DO NOT BLINK' : 'WARD SHIELD INTACT';
    h.bossShield.classList.toggle('broken', broken);
    last.bossBlinks = state.bossBlinkCount;
  }
}

function updateEnd(h: Hud, state: GameState): void {
  const end = state.phase === 'WIN' ? 'win' : state.phase === 'DEFEAT' ? 'defeat' : '';
  if (end === last.end) return;
  last.end = end;

  h.end.classList.remove('win', 'defeat', 'show');
  if (end === '') return;

  const headline =
    end === 'win'
      ? 'Dawn breaks. The Hollow sleeps.'
      : state.bossBlinkCount > 0
        ? 'The Warden takes you.'
        : 'They reached the lantern.';
  h.end.innerHTML = `<div>${headline}</div><small>Refresh to keep the vigil again</small>`;
  h.end.classList.add(end, 'show');
}

function resetCache(): void {
  last.wards = -1;
  last.eye = '';
  last.fear = -1;
  last.panic = false;
  last.fuel = -1;
  last.spellAt = 0;
  last.bossActive = false;
  last.bossSecs = -1;
  last.bossRing = -1;
  last.bossBlinks = -1;
  last.end = '';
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
