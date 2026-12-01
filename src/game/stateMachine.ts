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
  TOTAL_WARDS,
  SPELL_COOLDOWN_MS,
  BOSS_STARE_DURATION_MS,
  LANTERN_FUEL_MAX,
  LANTERN_FUEL_REGEN_PER_SECOND,
  LANTERN_IGNITE_COST,
  FEAR_MIN,
  FEAR_SILENCE_REDUCTION,
  ZONE_SAFE_RADIUS,
  HEAD_YAW_MIN_RAD,
  HEAD_YAW_MAX_RAD,
  GAZE_CONE_HALF_ANGLE_RAD,
  SHOUT_RMS_THRESHOLD,
} from '../config/constants';
import { applyGhoulEvent, applySilence, spawnWave, tickGhouls } from './ghoulAI';
import { updateFear } from './fearSystem';
import { enterBoss, bossBlink, tickBoss } from './bossFight';
import type { GhoulState } from './ghoulAI';

// ── Types ─────────────────────────────────────────────────────────────────

export type GamePhase = 'TITLE' | 'CALIBRATION' | 'PLAY' | 'BOSS' | 'WIN' | 'DEFEAT';
export type EyeState = 'OPEN' | 'CLOSED' | 'GRAVE_SIGHT';
export type DefeatCause = 'REACHED' | 'WARDEN';
export type FizzleReason = 'COOLDOWN' | 'NO_FUEL' | 'NO_TARGET';

/** SILENCE keeps Whisper-Hounds suppressed this long. */
export const SILENCE_DURATION_MS = 8000;
/** After the end screen appears, how long before a double-blink can restart. */
export const RESTART_DELAY_MS = 2500;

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
  /** When the stare begins (the Warden rises before this). null outside the boss. */
  readonly bossTimerStart: number | null;
  readonly bossTimerRemaining: number;
  readonly bossBlinkCount: number;
  /** When the Warden last surged at you (first blink in the stare). 0 = never. */
  readonly bossSurgeAt: number;
  /** Active spell effect currently showing (cleared by renderer after display) */
  readonly activeSpell: SpellId | null;
  readonly activeSpellAt: number;
  /** Last spell that did nothing, and why — for HUD/audio feedback. */
  readonly spellFizzle: FizzleReason | null;
  readonly spellFizzleAt: number;
  /** True while LONG_CLOSE is active */
  readonly graveSightActive: boolean;
  /** Stun timer: timestamp until IGNITE stun expires on all ghouls */
  readonly igniteStunUntil: number;
  /** Timestamp until which REVEAL keeps ghouls and sigils outlined */
  readonly revealUntil: number;
  /** Mic currently above the shout threshold (edge-detects shouts). */
  readonly shouting: boolean;
  /** When WIN or DEFEAT happened. 0 while playing. */
  readonly endedAt: number;
  readonly defeatCause: DefeatCause | null;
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
    bossSurgeAt: 0,
    activeSpell: null,
    activeSpellAt: 0,
    spellFizzle: null,
    spellFizzleAt: 0,
    graveSightActive: false,
    igniteStunUntil: 0,
    revealUntil: 0,
    shouting: false,
    endedAt: 0,
    defeatCause: null,
  };
}

// ── Main transition function ───────────────────────────────────────────────

export function applyEvent(state: GameState, event: GameEvent): GameState {
  // The run is over: only a double-blink (keep the vigil again) does anything.
  if (state.phase === 'WIN' || state.phase === 'DEFEAT') {
    return event.type === 'DOUBLE_BLINK' ? restartVigil(state, event.timestamp) : state;
  }

  switch (event.type) {
    case 'DOUBLE_BLINK':
      return handleDoubleBlink(state, event.timestamp);

    case 'BLINK':
      return handleBlink(state, event.timestamp, event.durationMs);

    case 'LONG_CLOSE':
      return handleLongClose(state, event.active, Date.now());

    case 'HEAD_YAW':
      return handleHeadYaw(state, event.angleRad);

    case 'SPELL_SPOKEN':
      return handleSpell(state, event.spell, event.volume, Date.now());

    case 'VOLUME':
      return handleVolume(state, event.isShouting);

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
 * Handles continuous time-based updates: lantern fuel regen, creep, fear decay, boss timer.
 */
export function tickState(state: GameState, deltaSeconds: number, nowMs: number): GameState {
  if (state.phase === 'WIN' || state.phase === 'DEFEAT') return state;

  let next = { ...state };

  // Lantern fuel regeneration
  if (next.phase === 'PLAY' || next.phase === 'BOSS') {
    next.lanternFuel = Math.min(
      LANTERN_FUEL_MAX,
      next.lanternFuel + LANTERN_FUEL_REGEN_PER_SECOND * deltaSeconds,
    );
  }

  if (next.phase === 'PLAY') {
    // Fear bleeds away — but never while you are blind in Grave Sight.
    if (!next.graveSightActive) {
      next = { ...next, ...updateFear(next, { type: 'TICK', deltaSeconds }) };
    }

    // Creep: everything while your eyes are shut, flanks while they're open.
    const ghouls = tickGhouls(
      next.ghouls,
      deltaSeconds,
      next.headYaw,
      next.graveSightActive,
      nowMs,
    );
    next = withDefeatCheck({ ...next, ghouls }, nowMs);
  }

  if (next.phase === 'BOSS') {
    next = tickBoss(next, nowMs);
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
  // During BOSS: your eyes closed twice — that is a blink
  if (state.phase === 'BOSS') {
    return bossBlink(state, timestamp);
  }
  return state;
}

function handleBlink(state: GameState, timestamp: number, durationMs: number): GameState {
  // Ignore during TITLE / CALIBRATION
  if (state.phase !== 'PLAY' && state.phase !== 'BOSS') return state;

  // Blink too long = LONG_CLOSE, handled separately
  if (durationMs > BLINK_MAX_MS) return state;

  if (state.phase === 'BOSS') return bossBlink(state, timestamp);

  // ── PLAY phase blink ──
  const updatedGhouls = applyGhoulEvent(state.ghouls, 'BLINK', state);
  const fearUpdate = updateFear(state, {
    type: 'BLINK',
    timestamp,
    lastBlinkAt: state.lastBlinkAt,
  });

  return withDefeatCheck(
    {
      ...state,
      ...fearUpdate,
      ghouls: updatedGhouls,
      eyeState: 'OPEN',
      lastBlinkAt: timestamp,
    },
    timestamp,
  );
}

function handleLongClose(state: GameState, active: boolean, timestamp: number): GameState {
  // Shutting your eyes in front of the Warden is the worst kind of blink.
  if (state.phase === 'BOSS') return active ? bossBlink(state, timestamp) : state;
  if (state.phase !== 'PLAY') return state;

  return active
    ? { ...state, eyeState: 'GRAVE_SIGHT', graveSightActive: true }
    : { ...state, eyeState: 'OPEN', graveSightActive: false };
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

  // Still on cooldown — the words come out but nothing answers.
  if (timestamp < state.spellCooldownUntil) return fizzle(state, 'COOLDOWN', timestamp);

  // Strictly above: the keyboard whisper is sent at exactly 0.3.
  const isShouting = volume > SHOUT_RMS_THRESHOLD;
  let next: GameState = { ...state, spellCooldownUntil: timestamp + SPELL_COOLDOWN_MS };

  // Apply shout fear spike regardless of which spell
  if (isShouting) {
    next = { ...next, ...updateFear(next, { type: 'SHOUT' }) };
  }

  switch (spell) {
    case 'begone':
      next = castBegone(next, timestamp);
      break;
    case 'ignite':
      next = castIgnite(next, timestamp);
      break;
    case 'silence': {
      const fearLevel = Math.max(FEAR_MIN, next.fearLevel - FEAR_SILENCE_REDUCTION);
      const ghouls = applySilence(next.ghouls, timestamp + SILENCE_DURATION_MS);
      next = { ...next, fearLevel, ghouls };
      break;
    }
    case 'reveal':
      // Purely visual: the renderer outlines ghouls and sigils until revealUntil
      next = { ...next, revealUntil: timestamp + SPELLS.reveal.durationMs };
      break;
    case 'rest':
      next = castRest(next, timestamp);
      break;
  }
  if (next.phase !== 'PLAY') return next; // REST summoned the Warden

  // Whisper-Hounds hear every word: a whisper draws them a little, a shout a lot.
  // SILENCE itself is spoken too — but it silences them in the same breath.
  if (spell !== 'silence') {
    next = {
      ...next,
      ghouls: applyGhoulEvent(next.ghouls, isShouting ? 'SHOUT' : 'WHISPER', next),
    };
  }

  if (next.spellFizzleAt !== timestamp) {
    next = { ...next, activeSpell: spell, activeSpellAt: timestamp };
  }
  return withDefeatCheck(next, timestamp);
}

/** Continuous mic loudness. Only the moment you *start* shouting counts. */
function handleVolume(state: GameState, isShouting: boolean): GameState {
  if (isShouting === state.shouting) return state;
  if (state.phase !== 'PLAY' || !isShouting) return { ...state, shouting: isShouting };
  // A cry of panic: fear spikes and every hound in the graveyard hears it
  const next: GameState = {
    ...state,
    ...updateFear(state, { type: 'SHOUT' }),
    shouting: true,
    ghouls: applyGhoulEvent(state.ghouls, 'SHOUT', state),
  };
  return withDefeatCheck(next, Date.now());
}

function handleCalibrationDone(state: GameState): GameState {
  if (state.phase !== 'CALIBRATION') return state;
  const firstWave = spawnWave(0);
  return { ...state, phase: 'PLAY', ghouls: firstWave };
}

/** Double-blink on the end screen: straight back into the graveyard, wave one. */
function restartVigil(state: GameState, timestamp: number): GameState {
  if (timestamp - state.endedAt < RESTART_DELAY_MS) return state;
  return {
    ...initialState(),
    phase: 'PLAY',
    headYaw: state.headYaw,
    ghouls: spawnWave(0),
  };
}

// ── Spell implementations ──────────────────────────────────────────────────

/**
 * Banish the nearest figure in your gaze. If that is a Hollow Decoy, the spell
 * is wasted on a phantom: it vanishes in smoke and the true ghouls remain.
 */
function castBegone(state: GameState, timestamp: number): GameState {
  const inCone = state.ghouls.filter((g) => isInGazeCone(g.angleFromPlayer, state.headYaw));
  if (inCone.length === 0) return fizzle(state, 'NO_TARGET', timestamp);

  const nearest = inCone.reduce((a, b) => (a.distance < b.distance ? a : b));
  return { ...state, ghouls: state.ghouls.filter((g) => g.id !== nearest.id) };
}

function castIgnite(state: GameState, timestamp: number): GameState {
  if (state.lanternFuel < LANTERN_IGNITE_COST) return fizzle(state, 'NO_FUEL', timestamp);
  // Stun all ghouls for 3 seconds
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
  const sigil = state.ghouls.find((g) => g.isSignalBearer && g.stunnedUntil > timestamp);
  if (sigil === undefined) return fizzle(state, 'NO_TARGET', timestamp);

  const updated = state.ghouls.filter((g) => g.id !== sigil.id);
  const newWardsSealed = state.wardsSealed + 1;

  if (newWardsSealed >= TOTAL_WARDS) {
    // All wards sealed — the graveyard falls silent and the Warden rises
    return enterBoss({ ...state, wardsSealed: newWardsSealed }, timestamp);
  }

  // Spawn next wave with increased difficulty
  const nextWave = spawnWave(newWardsSealed);
  return { ...state, ghouls: [...updated, ...nextWave], wardsSealed: newWardsSealed };
}

// ── Helpers ────────────────────────────────────────────────────────────────

function fizzle(state: GameState, reason: FizzleReason, timestamp: number): GameState {
  return { ...state, spellFizzle: reason, spellFizzleAt: timestamp };
}

/** Any ghoul inside the lantern circle ends the run. */
function withDefeatCheck(state: GameState, timestamp: number): GameState {
  if (!state.ghouls.some((g) => g.distance <= ZONE_SAFE_RADIUS)) return state;
  return { ...state, isAlive: false, phase: 'DEFEAT', defeatCause: 'REACHED', endedAt: timestamp };
}

export function isInGazeCone(ghoulAngle: number, headYaw: number): boolean {
  return Math.abs(ghoulAngle - headYaw) <= GAZE_CONE_HALF_ANGLE_RAD;
}
