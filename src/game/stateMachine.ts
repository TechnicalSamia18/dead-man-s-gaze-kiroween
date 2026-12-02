/**
 * src/game/stateMachine.ts
 * Pure game state machine — zero Three.js imports, zero DOM access.
 * Consumes GameEvents (and the movement keys' intent), returns immutable
 * GameState snapshots. Fully testable headlessly with Vitest.
 *
 * TITLE → CALIBRATION → PLAY (explore, survive) → TRAPPED (at the altar)
 *       → BOSS → WIN | DEFEAT → (double-blink) → PLAY again
 */

import type { GameEvent, SpellId } from '../input/events';
import { SPELLS } from '../config/spells';
import {
  BLINK_MAX_MS,
  SPELL_COOLDOWN_MS,
  LANTERN_FUEL_MAX,
  LANTERN_FUEL_REGEN_PER_SECOND,
  LANTERN_IGNITE_COST,
  FEAR_MIN,
  FEAR_MAX,
  FEAR_SILENCE_REDUCTION,
  HEAD_YAW_MIN_RAD,
  HEAD_YAW_MAX_RAD,
  GAZE_CONE_HALF_ANGLE_RAD,
  SHOUT_RMS_THRESHOLD,
} from '../config/constants';
import {
  spawnGraveyard,
  tickGhouls,
  blinkGhouls,
  voiceGhouls,
  nearestInGaze,
  repel,
  sendHome,
  distanceTo,
  isKiller,
  CATCH_RADIUS,
  GHOST_TOUCH_RADIUS,
} from './ghoulAI';
import type { GhoulState, WorldView } from './ghoulAI';
import { updateFear } from './fearSystem';
import {
  enterTrap,
  tickTrap,
  bossBlink,
  tickBoss,
  repelBoss,
  bossInGaze,
  bossStage,
  BOSS_HOLD_MS,
  BOSS_IGNITE_PUSH,
  BOSS_BEGONE_PUSH,
  BOSS_STUN_MS,
  BOSS_START_DISTANCE,
} from './bossFight';
import { movePlayer, START, angleDelta } from './player';
import type { Player, MoveIntent } from './player';
import { ALTAR, ALTAR_TRIGGER_RADIUS, zoneAt } from './world';
import type { ZoneId } from './world';

// ── Types ─────────────────────────────────────────────────────────────────

export type GamePhase = 'TITLE' | 'CALIBRATION' | 'PLAY' | 'TRAPPED' | 'BOSS' | 'WIN' | 'DEFEAT';
export type EyeState = 'OPEN' | 'CLOSED' | 'GRAVE_SIGHT';
export type DefeatCause = 'REACHED' | 'BOSS';
export type FizzleReason = 'COOLDOWN' | 'NO_FUEL' | 'NO_TARGET';

/** SILENCE keeps Whisper-Hounds suppressed this long. */
export const SILENCE_DURATION_MS = 8000;
/** After the end screen appears, how long before a double-blink can restart. */
export const RESTART_DELAY_MS = 2500;
/** Spells reach this far. */
export const SPELL_RANGE = 15;
export const IGNITE_RADIUS = 12;
export const IGNITE_STUN_MS = 3000;
export const BEGONE_PUSH = 8;
export const GHOST_TOUCH_FEAR = 35;
export const DECOY_SHRIEK_FEAR = 25;
/** Fear per second while a killer is within PROXIMITY_FEAR_RADIUS. */
export const PROXIMITY_FEAR_RATE = 8;
export const PROXIMITY_FEAR_RADIUS = 5;

export const NO_INTENT: MoveIntent = { forward: 0, strafe: 0, turn: 0 };

export interface GameState {
  readonly phase: GamePhase;
  readonly eyeState: EyeState;
  /** The player's glance (webcam head turn), on top of their body heading. */
  readonly headYaw: number;
  readonly player: Player;
  /** Which part of the graveyard you're in (null on the way between). */
  readonly zone: ZoneId | null;
  readonly fearLevel: number;
  readonly lanternFuel: number;
  readonly isAlive: boolean;
  readonly ghouls: readonly GhoulState[];
  readonly spellCooldownUntil: number;
  readonly lastBlinkAt: number;
  /** Active spell effect currently showing (cleared after its window) */
  readonly activeSpell: SpellId | null;
  readonly activeSpellAt: number;
  /** Last spell that did nothing, and why — for HUD/audio feedback. */
  readonly spellFizzle: FizzleReason | null;
  readonly spellFizzleAt: number;
  /** True while LONG_CLOSE is active */
  readonly graveSightActive: boolean;
  /** Timestamp until which IGNITE's flare lasts (renderer) */
  readonly igniteStunUntil: number;
  /** Timestamp until which REVEAL keeps creatures outlined */
  readonly revealUntil: number;
  /** Mic currently above the shout threshold (edge-detects shouts). */
  readonly shouting: boolean;
  /** Last time the ghost touched you / a decoy shrieked in your face. */
  readonly ghostTouchAt: number;
  readonly decoyShriekAt: number;
  /** When the altar took you. */
  readonly trappedAt: number;
  /** When the fight begins (the boss rises before this). null outside the boss. */
  readonly bossTimerStart: number | null;
  /** Gaze still needed to win, ms. */
  readonly bossTimerRemaining: number;
  /** How many times it lunged at you (each blink). */
  readonly bossBlinkCount: number;
  /** Last lunge or shriek. 0 = never. */
  readonly bossSurgeAt: number;
  /** Boss position around you: compass bearing and distance. */
  readonly bossAngle: number;
  readonly bossDistance: number;
  readonly bossStunnedUntil: number;
  readonly bossSummons: number;
  /** When WIN or DEFEAT happened. 0 while playing. */
  readonly endedAt: number;
  readonly defeatCause: DefeatCause | null;
}

export function initialState(): GameState {
  return {
    phase: 'TITLE',
    eyeState: 'OPEN',
    headYaw: 0,
    player: START,
    zone: 'RING',
    fearLevel: 0,
    lanternFuel: LANTERN_FUEL_MAX,
    isAlive: true,
    ghouls: [],
    spellCooldownUntil: 0,
    lastBlinkAt: 0,
    activeSpell: null,
    activeSpellAt: 0,
    spellFizzle: null,
    spellFizzleAt: 0,
    graveSightActive: false,
    igniteStunUntil: 0,
    revealUntil: 0,
    shouting: false,
    ghostTouchAt: 0,
    decoyShriekAt: 0,
    trappedAt: 0,
    bossTimerStart: null,
    bossTimerRemaining: BOSS_HOLD_MS,
    bossBlinkCount: 0,
    bossSurgeAt: 0,
    bossAngle: 0,
    bossDistance: BOSS_START_DISTANCE,
    bossStunnedUntil: 0,
    bossSummons: 0,
    endedAt: 0,
    defeatCause: null,
  };
}

/** What the creatures see of you this instant. */
export function worldView(state: GameState, now: number): WorldView {
  return {
    player: state.player,
    gaze: state.player.heading + state.headYaw,
    eyesClosed: state.graveSightActive,
    fearLevel: state.fearLevel,
    now,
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
      // Confirms on the title; in play, a double-blink is still a moment of dark.
      if (state.phase === 'TITLE') return { ...state, phase: 'CALIBRATION' };
      return handleBlink(state, event.timestamp, 150);
    case 'BLINK':
      return handleBlink(state, event.timestamp, event.durationMs);
    case 'LONG_CLOSE':
      return handleLongClose(state, event.active);
    case 'HEAD_YAW':
      return {
        ...state,
        headYaw: Math.max(HEAD_YAW_MIN_RAD, Math.min(HEAD_YAW_MAX_RAD, event.angleRad)),
      };
    case 'SPELL_SPOKEN':
      return handleSpell(state, event.spell, event.volume, Date.now());
    case 'VOLUME':
      return handleVolume(state, event.isShouting, Date.now());
    case 'CALIBRATION_DONE':
      return state.phase === 'CALIBRATION' ? beginVigil(state) : state;
    case 'SENSOR_LOST':
      return state; // renderer/UI handles the message
    default:
      return state;
  }
}

/**
 * Call once per frame. `intent` is what the movement keys ask for.
 * Moves you, wakes and moves the creatures, decays fear, springs the altar,
 * and runs the boss.
 */
export function tickState(
  state: GameState,
  deltaSeconds: number,
  nowMs: number,
  intent: MoveIntent = NO_INTENT,
): GameState {
  if (state.phase === 'WIN' || state.phase === 'DEFEAT') return state;
  let next: GameState = state;

  if (next.phase === 'PLAY' || next.phase === 'BOSS') {
    next = {
      ...next,
      lanternFuel: Math.min(
        LANTERN_FUEL_MAX,
        next.lanternFuel + LANTERN_FUEL_REGEN_PER_SECOND * deltaSeconds,
      ),
    };
  }

  if (next.phase === 'PLAY') {
    // You walk.
    const player = movePlayer(next.player, intent, deltaSeconds);
    next = { ...next, player, zone: zoneAt(player) };

    // Fear bleeds away — never while blind in Grave Sight.
    if (!next.graveSightActive) {
      next = { ...next, ...updateFear(next, { type: 'TICK', deltaSeconds }) };
    }

    next = { ...next, ghouls: tickGhouls(next.ghouls, worldView(next, nowMs), deltaSeconds) };
    next = withEncounters(next, deltaSeconds, nowMs);
    if (next.phase !== 'PLAY') return next;

    // The altar, found at last.
    if (Math.hypot(player.x - ALTAR.x, player.z - ALTAR.z) <= ALTAR_TRIGGER_RADIUS) {
      return enterTrap(next, nowMs);
    }
  } else if (next.phase === 'TRAPPED') {
    next = tickTrap(next, deltaSeconds, nowMs);
  } else if (next.phase === 'BOSS') {
    // Your feet are held — you can only turn.
    const player = movePlayer(next.player, { ...NO_INTENT, turn: intent.turn }, deltaSeconds);
    next = tickBoss({ ...next, player }, deltaSeconds, nowMs);
    if (next.phase !== 'BOSS') return next;
    next = { ...next, ghouls: tickGhouls(next.ghouls, worldView(next, nowMs), deltaSeconds) };
    next = withEncounters(next, deltaSeconds, nowMs);
  }

  // Clear active spell display after its show window
  if (next.activeSpell !== null && nowMs - next.activeSpellAt > 1500) {
    next = { ...next, activeSpell: null };
  }
  return next;
}

// ── Event handlers ─────────────────────────────────────────────────────────

function handleBlink(state: GameState, timestamp: number, durationMs: number): GameState {
  if (state.phase !== 'PLAY' && state.phase !== 'BOSS') return state;
  if (durationMs > BLINK_MAX_MS) return state; // that was a LONG_CLOSE

  let next: GameState = {
    ...state,
    ...updateFear(state, { type: 'BLINK', timestamp, lastBlinkAt: state.lastBlinkAt }),
    eyeState: 'OPEN',
    lastBlinkAt: timestamp,
  };
  if (next.phase === 'BOSS') {
    next = bossBlink(next, timestamp);
    if (next.phase !== 'BOSS') return next;
  }
  next = { ...next, ghouls: blinkGhouls(next.ghouls, worldView(next, timestamp)) };
  return withEncounters(next, 0, timestamp);
}

function handleLongClose(state: GameState, active: boolean): GameState {
  if (state.phase !== 'PLAY' && state.phase !== 'BOSS') return state;
  return active
    ? { ...state, eyeState: 'GRAVE_SIGHT', graveSightActive: true }
    : { ...state, eyeState: 'OPEN', graveSightActive: false };
}

function handleSpell(
  state: GameState,
  spell: SpellId,
  volume: number,
  timestamp: number,
): GameState {
  if (state.phase !== 'PLAY' && state.phase !== 'BOSS') return state;
  if (state.phase === 'BOSS' && bossStage(state, timestamp) === 'RISING') return state;

  // Still on cooldown — the words come out but nothing answers.
  if (timestamp < state.spellCooldownUntil) return fizzle(state, 'COOLDOWN', timestamp);

  // Strictly above: the keyboard whisper is sent at exactly 0.3.
  const loud = volume > SHOUT_RMS_THRESHOLD;
  let next: GameState = { ...state, spellCooldownUntil: timestamp + SPELL_COOLDOWN_MS };
  if (loud) next = { ...next, ...updateFear(next, { type: 'SHOUT' }) };

  switch (spell) {
    case 'begone':
      next = castBegone(next, timestamp);
      break;
    case 'ignite':
      next = castIgnite(next, timestamp);
      break;
    case 'silence':
      next = {
        ...next,
        fearLevel: Math.max(FEAR_MIN, next.fearLevel - FEAR_SILENCE_REDUCTION),
        ghouls: next.ghouls.map((g) =>
          g.archetype === 'WHISPER_HOUND'
            ? { ...g, silencedUntil: timestamp + SILENCE_DURATION_MS }
            : g,
        ),
      };
      break;
    case 'reveal':
      next = { ...next, revealUntil: timestamp + SPELLS.reveal.durationMs };
      break;
    case 'rest':
      next = castRest(next, timestamp);
      break;
  }

  // Whisper-Hounds hear every word — SILENCE silences them in the same breath.
  if (spell !== 'silence') {
    next = { ...next, ghouls: voiceGhouls(next.ghouls, worldView(next, timestamp), loud) };
  }
  if (next.spellFizzleAt !== timestamp) {
    next = { ...next, activeSpell: spell, activeSpellAt: timestamp };
  }
  return withEncounters(next, 0, timestamp);
}

/** Continuous mic loudness. Only the moment you *start* shouting counts. */
function handleVolume(state: GameState, isShouting: boolean, now: number): GameState {
  if (isShouting === state.shouting) return state;
  if (state.phase !== 'PLAY' || !isShouting) return { ...state, shouting: isShouting };
  // A cry of panic: fear spikes and every hound in earshot comes running
  const next: GameState = {
    ...state,
    ...updateFear(state, { type: 'SHOUT' }),
    shouting: true,
    ghouls: voiceGhouls(state.ghouls, worldView(state, now), true),
  };
  return withEncounters(next, 0, now);
}

/** Calibrated: the vigil begins at your post, the graveyard asleep around you. */
function beginVigil(state: GameState): GameState {
  return { ...state, phase: 'PLAY', player: START, zone: 'RING', ghouls: spawnGraveyard() };
}

/** Double-blink on the end screen: back to your post, everything asleep again. */
function restartVigil(state: GameState, timestamp: number): GameState {
  if (timestamp - state.endedAt < RESTART_DELAY_MS) return state;
  return { ...initialState(), phase: 'PLAY', ghouls: spawnGraveyard() };
}

// ── Spells ─────────────────────────────────────────────────────────────────

/**
 * Drive back the nearest thing in your gaze. The ghost is sent back to her
 * grave; a decoy simply dissolves; anything else is hurled back and dazed.
 */
function castBegone(state: GameState, timestamp: number): GameState {
  if (state.phase === 'BOSS' && bossInGaze(state)) {
    return repelBoss(state, BOSS_BEGONE_PUSH, timestamp + 800);
  }
  const view = worldView(state, timestamp);
  const target = nearestInGaze(state.ghouls, view, SPELL_RANGE);
  if (target === null) return fizzle(state, 'NO_TARGET', timestamp);
  const ghouls = state.ghouls.flatMap((g) => {
    if (g.id !== target.id) return [g];
    if (g.archetype === 'HOLLOW_DECOY') return [];
    if (g.archetype === 'WAILING_GHOST') return [sendHome(g, timestamp)];
    return [repel(g, state.player, BEGONE_PUSH, timestamp + 1500)];
  });
  return { ...state, ghouls };
}

/** The lantern flares: everything near is stunned; the boss is driven back. */
function castIgnite(state: GameState, timestamp: number): GameState {
  if (state.lanternFuel < LANTERN_IGNITE_COST) return fizzle(state, 'NO_FUEL', timestamp);
  const stunUntil = timestamp + IGNITE_STUN_MS;
  let next: GameState = {
    ...state,
    lanternFuel: state.lanternFuel - LANTERN_IGNITE_COST,
    igniteStunUntil: stunUntil,
    ghouls: state.ghouls.map((g) =>
      distanceTo(g, state.player) <= IGNITE_RADIUS ? { ...g, stunnedUntil: stunUntil } : g,
    ),
  };
  if (state.phase === 'BOSS') next = repelBoss(next, BOSS_IGNITE_PUSH, timestamp + BOSS_STUN_MS);
  return next;
}

/** Lay a stunned creature in your gaze to rest — for good. */
function castRest(state: GameState, timestamp: number): GameState {
  const view = worldView(state, timestamp);
  const stunned = state.ghouls.filter((g) => g.stunnedUntil > timestamp);
  const target = nearestInGaze(stunned, view, SPELL_RANGE);
  if (target === null) return fizzle(state, 'NO_TARGET', timestamp);
  return { ...state, ghouls: state.ghouls.filter((g) => g.id !== target.id) };
}

// ── Encounters: who reached you ───────────────────────────────────────────

/**
 * After creatures move: the ghost's touch, a decoy's shriek, fear from things
 * too close — and a killer within reach ends the run.
 */
function withEncounters(state: GameState, dt: number, now: number): GameState {
  let fear = state.fearLevel;
  let ghostTouchAt = state.ghostTouchAt;
  let decoyShriekAt = state.decoyShriekAt;
  let caught = false;
  let nearestKiller = Infinity;

  const ghouls = state.ghouls.flatMap((g) => {
    if (!g.awake) return [g];
    const d = distanceTo(g, state.player);
    if (g.archetype === 'WAILING_GHOST' && d <= GHOST_TOUCH_RADIUS) {
      fear += GHOST_TOUCH_FEAR;
      ghostTouchAt = now;
      return [sendHome(g, now)];
    }
    if (g.archetype === 'HOLLOW_DECOY' && d <= CATCH_RADIUS) {
      fear += DECOY_SHRIEK_FEAR;
      decoyShriekAt = now;
      return [];
    }
    if (isKiller(g.archetype)) {
      nearestKiller = Math.min(nearestKiller, d);
      if (d <= CATCH_RADIUS) caught = true;
    }
    return [g];
  });

  if (nearestKiller <= PROXIMITY_FEAR_RADIUS) fear += PROXIMITY_FEAR_RATE * dt;
  const next: GameState = {
    ...state,
    ghouls,
    fearLevel: Math.max(FEAR_MIN, Math.min(FEAR_MAX, fear)),
    ghostTouchAt,
    decoyShriekAt,
  };
  if (!caught) return next;
  return { ...next, isAlive: false, phase: 'DEFEAT', defeatCause: 'REACHED', endedAt: now };
}

// ── Helpers ────────────────────────────────────────────────────────────────

function fizzle(state: GameState, reason: FizzleReason, timestamp: number): GameState {
  return { ...state, spellFizzle: reason, spellFizzleAt: timestamp };
}

/** Is a compass bearing within the gaze cone around `gaze`? */
export function isInGazeCone(bearingRad: number, gaze: number): boolean {
  return Math.abs(angleDelta(bearingRad, gaze)) <= GAZE_CONE_HALF_ANGLE_RAD;
}
