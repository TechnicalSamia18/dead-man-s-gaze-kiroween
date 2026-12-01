/**
 * src/game/stateMachine.ts
 * Pure game state machine — zero Three.js imports, zero DOM access.
 * Consumes GameEvents, returns immutable GameState snapshots.
 * Fully testable headlessly with Vitest.
 */

import type { GameEvent, SpellId } from '../input/events';
import { SPELLS } from '../config/spells';
import {
  BLINK_MAX_MS,
  DOUBLE_BLINK_WINDOW_MS,
  TOTAL_WARDS,
  SPELL_COOLDOWN_MS,
  BOSS_STARE_DURATION_MS,
  BOSS_MAX_BLINKS,
  LANTERN_FUEL_MAX,
  LANTERN_FUEL_REGEN_PER_SECOND,
  LANTERN_IGNITE_COST,
  FEAR_MIN,
  FEAR_MAX,
  FEAR_SILENCE_REDUCTION,
  ZONE_SAFE_RADIUS,
  HEAD_YAW_MIN_RAD,
  HEAD_YAW_MAX_RAD,
} from '../config/constants';
import { applyGhoulEvent, spawnWave, tickGhouls } from './ghoulAI';
import { updateFear } from './fearSystem';
import type { GhoulState } from './ghoulAI';

// ── Types ─────────────────────────────────────────────────────────────────

export type GamePhase = 'TITLE' | 'CALIBRATION' | 'PLAY' | 'BOSS' | 'WIN' | 'DEFEAT';
export type EyeState = 'OPEN' | 'CLOSED' | 'GRAVE_SIGHT';

export interface GameState {
  readonly phase: GamePhase;
  readonly eyeState: EyeState;
  readonly headYaw: number;
  readonly fearLevel: number;
  readonly lanternFuel: number;
  readonly wardsSealed: number;
  readonly isAlive: boolean;
  readonly ghouls: readonly GhoulState[];
  readonly spellCooldownUntil: number;
  readonly lastBlinkAt: number;
  readonly bossTimerStart: number | null;
  readonly bossTimerRemaining: number;
  readonly bossBlinkCount: number;
  /** Active spell effect currently showing (cleared by renderer after display) */
  readonly activeSpell: SpellId | null;
  readonly activeSpellAt: number;
  /** True while LONG_CLOSE is active */
  readonly graveSightActive: boolean;
  /** Stun timer: timestamp until IGNITE stun expires on all ghouls */
  readonly igniteStunUntil: number;
  /** Timestamp until which REVEAL keeps ghouls and sigils outlined */
  readonly revealUntil: number;
}

export function initialState(): GameState {
  return {
    phase: 'TITLE',
    eyeState: 'OPEN',
    headYaw: 0,
    fearLevel: 0,
    lanternFuel: LANTERN_FUEL_MAX,
    wardsSealed: 0,
    isAlive: true,
    ghouls: [],
    spellCooldownUntil: 0,
    lastBlinkAt: 0,
    bossTimerStart: null,
    bossTimerRemaining: BOSS_STARE_DURATION_MS,
    bossBlinkCount: 0,
    activeSpell: null,
    activeSpellAt: 0,
    graveSightActive: false,
    igniteStunUntil: 0,
    revealUntil: 0,
  };
}

// ── Main transition function ───────────────────────────────────────────────

export function applyEvent(state: GameState, event: GameEvent): GameState {
  // Dead or won — no more transitions
  if (!state.isAlive || state.phase === 'WIN') return state;

  switch (event.type) {
    case 'DOUBLE_BLINK':
      return handleDoubleBlink(state, event.timestamp);

    case 'BLINK':
      return handleBlink(state, event.timestamp, event.durationMs);

    case 'LONG_CLOSE':
      return handleLongClose(state, event.active, event.durationMs);

    case 'HEAD_YAW':
      return handleHeadYaw(state, event.angleRad);

    case 'SPELL_SPOKEN':
      return handleSpell(state, event.spell, event.volume, Date.now());

    case 'VOLUME':
      return handleVolume(state, event.rms, event.isShouting);

    case 'CALIBRATION_DONE':
      return handleCalibrationDone(state);

    case 'SENSOR_LOST':
      // Sensor loss doesn't change game state — renderer/UI handles the message
      return state;

    default:
      return state;
  }
}

/**
 * Call once per frame with delta time in seconds.
 * Handles continuous time-based updates: lantern fuel regen, boss timer, fear decay.
 */
export function tickState(state: GameState, deltaSeconds: number, nowMs: number): GameState {
  if (!state.isAlive || state.phase === 'WIN') return state;

  let next = { ...state };

  // Lantern fuel regeneration
  if (next.phase === 'PLAY' || next.phase === 'BOSS') {
    next.lanternFuel = Math.min(
      LANTERN_FUEL_MAX,
      next.lanternFuel + LANTERN_FUEL_REGEN_PER_SECOND * deltaSeconds,
    );
  }

  // Fear decay (only during PLAY)
  if (next.phase === 'PLAY') {
    next = { ...next, ...updateFear(next, { type: 'TICK', deltaSeconds }) };

    // Tick ghoul continuous movement (Grave Sight creep)
    if (next.graveSightActive) {
      const updatedGhouls = tickGhouls(next.ghouls, deltaSeconds, next.headYaw);
      next = { ...next, ghouls: updatedGhouls };
      // Check defeat after ghoul tick
      if (updatedGhouls.some((g) => g.distance <= ZONE_SAFE_RADIUS)) {
        return { ...next, isAlive: false, phase: 'DEFEAT' };
      }
    }
  }

  // Boss timer countdown
  if (next.phase === 'BOSS' && next.bossTimerStart !== null) {
    const elapsed = nowMs - next.bossTimerStart;
    const remaining = Math.max(0, BOSS_STARE_DURATION_MS - elapsed);
    next = { ...next, bossTimerRemaining: remaining };

    if (remaining <= 0) {
      return { ...next, phase: 'WIN' };
    }
  }

  // Clear active spell display after its show window
  if (next.activeSpell !== null && nowMs - next.activeSpellAt > 1500) {
    next = { ...next, activeSpell: null };
  }

  return next;
}

// ── Event handlers ─────────────────────────────────────────────────────────

function handleDoubleBlink(state: GameState, timestamp: number): GameState {
  // In menus: confirm selection
  if (state.phase === 'TITLE') {
    return { ...state, phase: 'CALIBRATION' };
  }
  // During PLAY: suppressed — does not double-advance ghouls
  // During BOSS: treat as a blink
  if (state.phase === 'BOSS') {
    return handleBlink(state, timestamp, 150);
  }
  return state;
}

function handleBlink(state: GameState, timestamp: number, durationMs: number): GameState {
  // Ignore during TITLE / CALIBRATION
  if (state.phase !== 'PLAY' && state.phase !== 'BOSS') return state;

  // Blink too long = LONG_CLOSE, handled separately
  if (durationMs > BLINK_MAX_MS) return state;

  // ── BOSS phase blink ──
  if (state.phase === 'BOSS') {
    const newBlinkCount = state.bossBlinkCount + 1;
    if (newBlinkCount > BOSS_MAX_BLINKS) {
      return { ...state, isAlive: false, phase: 'DEFEAT', bossBlinkCount: newBlinkCount };
    }
    return { ...state, bossBlinkCount: newBlinkCount };
  }

  // ── PLAY phase blink ──
  const updatedGhouls = applyGhoulEvent(state.ghouls, 'BLINK', state);
  const defeat = updatedGhouls.some((g) => g.distance <= ZONE_SAFE_RADIUS);

  const fearUpdate = updateFear(state, {
    type: 'BLINK',
    timestamp,
    lastBlinkAt: state.lastBlinkAt,
  });

  return {
    ...state,
    ...fearUpdate,
    ghouls: updatedGhouls,
    eyeState: 'OPEN',
    lastBlinkAt: timestamp,
    isAlive: !defeat,
    phase: defeat ? 'DEFEAT' : state.phase,
  };
}

function handleLongClose(state: GameState, active: boolean, _durationMs: number): GameState {
  if (state.phase !== 'PLAY') return state;

  if (active) {
    return { ...state, eyeState: 'GRAVE_SIGHT', graveSightActive: true };
  } else {
    return { ...state, eyeState: 'OPEN', graveSightActive: false };
  }
}

function handleHeadYaw(state: GameState, angleRad: number): GameState {
  const clamped = Math.max(HEAD_YAW_MIN_RAD, Math.min(HEAD_YAW_MAX_RAD, angleRad));
  return { ...state, headYaw: clamped };
}

function handleSpell(
  state: GameState,
  spell: SpellId,
  volume: number,
  timestamp: number,
): GameState {
  if (state.phase !== 'PLAY') return state;

  // Spell on cooldown
  if (timestamp < state.spellCooldownUntil) return state;

  const isShouting = volume > 0.6;
  let next: GameState = { ...state, spellCooldownUntil: timestamp + SPELL_COOLDOWN_MS };

  // Apply shout fear spike regardless of which spell
  if (isShouting) {
    next = { ...next, ...updateFear(next, { type: 'SHOUT' }) };
  }

  switch (spell) {
    case 'begone': {
      next = castBegone(next, timestamp);
      break;
    }
    case 'ignite': {
      next = castIgnite(next, timestamp);
      break;
    }
    case 'silence': {
      const newFear = Math.max(FEAR_MIN, next.fearLevel - FEAR_SILENCE_REDUCTION);
      next = { ...next, fearLevel: newFear };
      break;
    }
    case 'reveal': {
      // Purely visual: the renderer outlines ghouls and sigils until revealUntil
      next = { ...next, revealUntil: timestamp + SPELLS.reveal.durationMs };
      break;
    }
    case 'rest': {
      next = castRest(next, timestamp);
      break;
    }
  }

  return {
    ...next,
    activeSpell: spell,
    activeSpellAt: timestamp,
  };
}

function handleVolume(state: GameState, _rms: number, isShouting: boolean): GameState {
  if (state.phase !== 'PLAY') return state;
  if (!isShouting) return state;
  // Shouting wakes WhisperHounds — handled in ghoulAI via fear level
  return { ...state, ...updateFear(state, { type: 'SHOUT' }) };
}

function handleCalibrationDone(state: GameState): GameState {
  if (state.phase !== 'CALIBRATION') return state;
  const firstWave = spawnWave(0);
  return { ...state, phase: 'PLAY', ghouls: firstWave };
}

// ── Spell implementations ──────────────────────────────────────────────────

function castBegone(state: GameState, _timestamp: number): GameState {
  // Find the nearest true ghoul (not a decoy) inside the gaze cone, banish it
  const inCone = state.ghouls.filter(
    (g) => isInGazeCone(g.angleFromPlayer, state.headYaw) && g.archetype !== 'HOLLOW_DECOY',
  );
  if (inCone.length === 0) return state;

  const nearest = inCone.reduce((a, b) => (a.distance < b.distance ? a : b));
  const updated = state.ghouls.filter((g) => g.id !== nearest.id);
  return { ...state, ghouls: updated };
}

function castIgnite(state: GameState, timestamp: number): GameState {
  if (state.lanternFuel < LANTERN_IGNITE_COST) return state;
  // Stun all ghouls in view for 3 seconds
  const stunUntil = timestamp + 3000;
  const stunned = state.ghouls.map((g) => ({ ...g, stunnedUntil: stunUntil }));
  return {
    ...state,
    lanternFuel: state.lanternFuel - LANTERN_IGNITE_COST,
    ghouls: stunned,
    igniteStunUntil: stunUntil,
  };
}

function castRest(state: GameState, timestamp: number): GameState {
  // Find a stunned sigil-bearer — seal its ward
  const sigil = state.ghouls.find(
    (g) => g.isSignalBearer && g.stunnedUntil !== undefined && g.stunnedUntil > timestamp,
  );
  if (sigil === undefined) return state;

  const updated = state.ghouls.filter((g) => g.id !== sigil.id);
  const newWardsSealed = state.wardsSealed + 1;

  if (newWardsSealed >= TOTAL_WARDS) {
    // All wards sealed — the graveyard falls silent and every ghoul vanishes
    return {
      ...state,
      ghouls: [],
      wardsSealed: newWardsSealed,
      phase: 'BOSS',
      bossTimerStart: timestamp,
      graveSightActive: false,
      eyeState: 'OPEN',
    };
  }

  // Spawn next wave with increased difficulty
  const nextWave = spawnWave(newWardsSealed);
  return { ...state, ghouls: [...updated, ...nextWave], wardsSealed: newWardsSealed };
}

// ── Helpers ────────────────────────────────────────────────────────────────

export function isInGazeCone(ghoulAngle: number, headYaw: number): boolean {
  const GAZE_HALF = 0.698; // ±40°
  return Math.abs(ghoulAngle - headYaw) <= GAZE_HALF;
}
