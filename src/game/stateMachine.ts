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
  throwWails,
  moveWails,
  howl,
  CATCH_RADIUS,
  GHOST_TOUCH_RADIUS,
  SHADE_EXPOSED_MS,
} from './ghoulAI';
import type { GhoulState, WorldView, Wail } from './ghoulAI';
import { updateFear } from './fearSystem';
import {
  enterTrap,
  tickTrap,
  bossBlink,
  tickBoss,
  repelBoss,
  bossInGaze,
  bossStage,
  finishBoss,
  BOSS_HOLD_MS,
  BOSS_IGNITE_PUSH,
  BOSS_BEGONE_PUSH,
  BOSS_STUN_MS,
  BOSS_START_DISTANCE,
} from './bossFight';
import {
  movePlayer,
  START,
  angleDelta,
  isRunning,
  updateStamina,
  RUN_FACTOR,
  RUN_NOISE_MS,
  STAMINA_MAX,
} from './player';
import type { Player, MoveIntent } from './player';
import {
  ALTAR,
  ALTAR_TRIGGER_RADIUS,
  ALTAR_ARENA_RADIUS,
  GEMS_TO_OPEN_ALTAR,
  blockedBySeal,
  zoneAt,
} from './world';
import type { ZoneId, CreatureKind } from './world';
import { dropsGem, makeGem, pickUpGems } from './gems';
import type { LooseGem } from './gems';
import { maybeAmbush, loseWanderers, walkedToward } from './ambush';

// ── Types ─────────────────────────────────────────────────────────────────

export type GamePhase = 'TITLE' | 'CALIBRATION' | 'PLAY' | 'TRAPPED' | 'BOSS' | 'WIN' | 'DEFEAT';
export type EyeState = 'OPEN' | 'CLOSED' | 'GRAVE_SIGHT';
export type DefeatCause = 'REACHED' | 'BOSS';
/** Why a spell did nothing. UNMOVED: BEGONE on the Pocong, bound in its shroud. */
export type FizzleReason = 'COOLDOWN' | 'NO_FUEL' | 'NO_TARGET' | 'UNMOVED';

/** SILENCE keeps Whisper-Hounds suppressed this long. */
export const SILENCE_DURATION_MS = 8000;
/** After the end screen appears, how long before a double-blink can restart. */
export const RESTART_DELAY_MS = 2500;
/** After a win: the sunrise and the ending story play out before you can start again. */
export const WIN_RESTART_DELAY_MS = 19000;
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
/** A Mourner's wail that reaches you. */
export const WAIL_FEAR = 20;
export const WAIL_FUEL = 20;
/** Every howl you hear. */
export const HOWL_FEAR = 8;
/** Come this close to the sealed altar and you feel it refuse you. */
export const SEAL_FEEL_DISTANCE = 1.5;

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
  /** Timestamp until which the Shade stays visible after REVEAL (outlasts the outline). */
  readonly shadeExposedUntil: number;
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
  /** Dawn holds it: speak REST before it tears free. 0 while it fights. */
  readonly bossBoundAt: number;
  /** When WIN or DEFEAT happened. 0 while playing. */
  readonly endedAt: number;
  readonly defeatCause: DefeatCause | null;

  /** Breath for running, 0–100. Run it to empty and you are winded for a while. */
  readonly stamina: number;
  readonly exhausted: boolean;
  /** Running this frame (renderer: a heavier stride; HUD: the breath bar). */
  readonly running: boolean;
  readonly lastRunNoiseAt: number;

  /** Gemstones you carry, one per creature laid to rest, in the order you took them. */
  readonly gems: readonly CreatureKind[];
  /** Gemstones lying where the dead fell, waiting to be picked up. */
  readonly looseGems: readonly LooseGem[];
  readonly gemPickedAt: number;
  /** When you first carried enough gems for the altar to open. 0 = still sealed. */
  readonly altarOpenedAt: number;
  /** Last time you pressed against the sealed altar. */
  readonly sealTouchedAt: number;

  /** Mourners' wails in flight. */
  readonly wails: readonly Wail[];
  readonly wailHitAt: number;
  readonly howlAt: number;

  /** Something appearing out of nowhere: metres walked toward the next, and the last one. */
  readonly walkedSinceAmbush: number;
  readonly lastAmbushAt: number;
  readonly lastAmbushKind: CreatureKind | null;
  /** Last time you laid something to rest and it left no gemstone. */
  readonly restNoGemAt: number;

  /** Where you were when you last laid a guardian to rest. Death starts you here. */
  readonly checkpoint: Player | null;
  /** Guardians laid to rest for good: they stay dead after you respawn. */
  readonly slain: readonly CreatureKind[];
  /** When you last came back at a checkpoint. 0 = never. */
  readonly respawnedAt: number;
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
    shadeExposedUntil: 0,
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
    bossBoundAt: 0,
    endedAt: 0,
    defeatCause: null,
    stamina: STAMINA_MAX,
    exhausted: false,
    running: false,
    lastRunNoiseAt: 0,
    gems: [],
    looseGems: [],
    gemPickedAt: 0,
    altarOpenedAt: 0,
    sealTouchedAt: 0,
    wails: [],
    wailHitAt: 0,
    howlAt: 0,
    walkedSinceAmbush: 0,
    lastAmbushAt: 0,
    lastAmbushKind: null,
    restNoGemAt: 0,
    checkpoint: null,
    slain: [],
    respawnedAt: 0,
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
    revealed: state.shadeExposedUntil > now,
  };
}

/** Carrying enough gemstones, the altar lets you in. */
export function isAltarOpen(state: GameState): boolean {
  return state.gems.length >= GEMS_TO_OPEN_ALTAR;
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
  /** Where (and what) appears out of nowhere. Injected so tests can pin it down. */
  rand: () => number = Math.random,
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
    // You walk — or run, while your breath lasts. The altar's seal is a wall
    // until you carry enough gemstones.
    const open = isAltarOpen(next);
    const running = isRunning(intent, next.stamina, next.exhausted);
    const player = movePlayer(next.player, intent, deltaSeconds, {
      speedFactor: running ? RUN_FACTOR : 1,
      blocked: (p) => blockedBySeal(p, open),
    });
    next = {
      ...next,
      player,
      zone: zoneAt(player),
      running,
      walkedSinceAmbush: next.walkedSinceAmbush + walkedToward(next.player, player),
      ...updateStamina(next.stamina, next.exhausted, running, deltaSeconds),
    };
    if (!open && Math.hypot(player.x - ALTAR.x, player.z - ALTAR.z) <= ALTAR_ARENA_RADIUS + SEAL_FEEL_DISTANCE) {
      next = { ...next, sealTouchedAt: nowMs };
    }

    // Fear bleeds away — never while blind in Grave Sight.
    if (!next.graveSightActive) {
      next = { ...next, ...updateFear(next, { type: 'TICK', deltaSeconds }) };
    }

    next = { ...next, ghouls: tickGhouls(next.ghouls, worldView(next, nowMs), deltaSeconds) };
    // Running feet carry: the hounds hear them like a whisper.
    if (running && nowMs - next.lastRunNoiseAt >= RUN_NOISE_MS) {
      next = {
        ...next,
        lastRunNoiseAt: nowMs,
        ghouls: voiceGhouls(next.ghouls, worldView(next, nowMs), false),
      };
    }
    next = withAmbush(next, nowMs, rand);
    next = withHowls(next, nowMs);
    next = withWails(next, deltaSeconds, nowMs);
    next = withGemPickup(next, nowMs);
    next = withEncounters(next, deltaSeconds, nowMs);
    if (next.phase !== 'PLAY') return next;

    // The altar, found at last — and open to you.
    if (open && Math.hypot(player.x - ALTAR.x, player.z - ALTAR.z) <= ALTAR_TRIGGER_RADIUS) {
      return enterTrap(next, nowMs);
    }
  } else if (next.phase === 'TRAPPED') {
    next = tickTrap(next, deltaSeconds, nowMs);
  } else if (next.phase === 'BOSS') {
    // Your feet are held — you can only turn.
    const player = movePlayer(next.player, { ...NO_INTENT, turn: intent.turn, look: intent.look ?? 0 }, deltaSeconds);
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
      // The hounds lose your trail; the Mourner loses her voice.
      next = {
        ...next,
        fearLevel: Math.max(FEAR_MIN, next.fearLevel - FEAR_SILENCE_REDUCTION),
        ghouls: next.ghouls.map((g) =>
          g.archetype === 'WHISPER_HOUND' || g.archetype === 'MOURNER'
            ? { ...g, silencedUntil: timestamp + SILENCE_DURATION_MS }
            : g,
        ),
      };
      break;
    case 'reveal':
      next = {
        ...next,
        revealUntil: timestamp + SPELLS.reveal.durationMs,
        shadeExposedUntil: timestamp + SHADE_EXPOSED_MS,
      };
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

/** Can the game be paused now (rule book, inventory)? Only while you walk the graveyard. */
export function canPause(state: GameState): boolean {
  return state.phase === 'PLAY';
}

/**
 * The game was paused for `ms`: push every running timer on by that much, so a
 * stun, a REVEAL or a cooldown has as long left as when you paused. Moments
 * that already happened (a howl, a pickup) are left alone, so nothing replays.
 */
export function resumeAfterPause(state: GameState, ms: number): GameState {
  if (ms <= 0) return state;
  const on = (t: number): number => (t > 0 ? t + ms : t);
  return {
    ...state,
    spellCooldownUntil: on(state.spellCooldownUntil),
    igniteStunUntil: on(state.igniteStunUntil),
    revealUntil: on(state.revealUntil),
    shadeExposedUntil: on(state.shadeExposedUntil),
    lastAmbushAt: on(state.lastAmbushAt),
    lastRunNoiseAt: on(state.lastRunNoiseAt),
    ghouls: state.ghouls.map((g) => ({
      ...g,
      stunnedUntil: on(g.stunnedUntil),
      silencedUntil: on(g.silencedUntil),
      restUntil: on(g.restUntil),
      nextActAt: on(g.nextActAt),
    })),
    wails: state.wails.map((w) => ({ ...w, bornAt: on(w.bornAt) })),
  };
}

/**
 * Double-blink on the end screen. After a win, or before any guardian fell:
 * back to your post, everything asleep again, no gems. Otherwise you come back
 * at your last checkpoint, with your gems, and the guardians you laid to rest
 * stay dead. Fear, lantern and breath are restored; nothing else is awake.
 */
function restartVigil(state: GameState, timestamp: number): GameState {
  const wait = state.phase === 'WIN' ? WIN_RESTART_DELAY_MS : RESTART_DELAY_MS;
  if (timestamp - state.endedAt < wait) return state;
  const fresh: GameState = { ...initialState(), phase: 'PLAY', ghouls: spawnGraveyard() };
  if (state.phase === 'WIN' || state.checkpoint === null) return fresh;
  return {
    ...fresh,
    player: state.checkpoint,
    zone: zoneAt(state.checkpoint) ?? state.zone,
    ghouls: fresh.ghouls.filter((g) => !state.slain.includes(g.archetype)),
    gems: state.gems,
    // Only guardians drop stones, so every loose one is a stone you earned.
    looseGems: state.looseGems,
    altarOpenedAt: state.altarOpenedAt,
    checkpoint: state.checkpoint,
    slain: state.slain,
    respawnedAt: timestamp,
  };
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
  // Bound in its shroud, the Pocong will not be moved by a word.
  if (target.archetype === 'POCONG') return fizzle(state, 'UNMOVED', timestamp);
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
    // The flare burns away any wail close enough to reach you.
    wails: state.wails.filter(
      (w) => Math.hypot(w.x - state.player.x, w.z - state.player.z) > IGNITE_RADIUS,
    ),
  };
  if (state.phase === 'BOSS') next = repelBoss(next, BOSS_IGNITE_PUSH, timestamp + BOSS_STUN_MS);
  return next;
}

/**
 * Lay a stunned creature in your gaze to rest — for good. It leaves its gemstone
 * where it fell (a phantom leaves nothing). The Brute takes two: the first REST
 * only breaks it, and it shakes off the stun.
 * At the altar, with the boss bound by the dawn, REST is the last word.
 */
function castRest(state: GameState, timestamp: number): GameState {
  if (state.phase === 'BOSS' && bossStage(state, timestamp) === 'BOUND') {
    return finishBoss(state, timestamp);
  }
  const view = worldView(state, timestamp);
  const stunned = state.ghouls.filter((g) => g.stunnedUntil > timestamp);
  const target = nearestInGaze(stunned, view, SPELL_RANGE);
  if (target === null) return fizzle(state, 'NO_TARGET', timestamp);

  if (target.wounds > 1) {
    return {
      ...state,
      ghouls: state.ghouls.map((g) =>
        g.id === target.id
          ? { ...g, wounds: g.wounds - 1, stunnedUntil: 0, startledAt: timestamp }
          : g,
      ),
    };
  }
  const ghouls = state.ghouls.filter((g) => g.id !== target.id);
  if (!dropsGem(target.archetype)) {
    // Only the guardians carry a gemstone: this one leaves nothing behind.
    return { ...state, ghouls, restNoGemAt: timestamp };
  }
  // A guardian down: its stone drops, and this spot becomes your checkpoint.
  return {
    ...state,
    ghouls,
    looseGems: [...state.looseGems, makeGem(target.archetype, target, timestamp)],
    slain: [...state.slain, target.archetype],
    checkpoint: state.player,
  };
}

/** Wanderers left far behind lose you; and now and then, one appears out of nowhere. */
function withAmbush(state: GameState, now: number, rand: () => number): GameState {
  const kept = loseWanderers(state.ghouls, state.player);
  const r = maybeAmbush(
    kept,
    state.player,
    state.player.heading + state.headYaw,
    { walked: state.walkedSinceAmbush, lastAt: state.lastAmbushAt, lastKind: state.lastAmbushKind },
    now,
    rand,
  );
  if (r.spawned === null) return kept.length === state.ghouls.length ? state : { ...state, ghouls: kept };
  return {
    ...state,
    ghouls: r.ghouls,
    walkedSinceAmbush: 0,
    lastAmbushAt: now,
    lastAmbushKind: r.spawned.archetype,
  };
}

// ── The howl, the wail, the gems ───────────────────────────────────────────

/** A Howler's howl wakes the dead around it — and you hear every one. */
function withHowls(state: GameState, now: number): GameState {
  const h = howl(state.ghouls, worldView(state, now));
  if (!h.howled) return state;
  return {
    ...state,
    ghouls: h.ghouls,
    howlAt: now,
    fearLevel: Math.min(FEAR_MAX, state.fearLevel + HOWL_FEAR),
  };
}

/** Mourners let their wails go; wails fly; a wail that reaches you hurts. */
function withWails(state: GameState, dt: number, now: number): GameState {
  const thrown = throwWails(state.ghouls, worldView(state, now));
  const flown = moveWails([...state.wails, ...thrown.wails], state.player, dt);
  const next: GameState = { ...state, ghouls: thrown.ghouls, wails: flown.wails };
  if (flown.hits === 0) return next;
  return {
    ...next,
    wailHitAt: now,
    fearLevel: Math.min(FEAR_MAX, next.fearLevel + WAIL_FEAR * flown.hits),
    lanternFuel: Math.max(0, next.lanternFuel - WAIL_FUEL * flown.hits),
  };
}

/** Walk over a gemstone and it is yours. Enough of them and the altar opens. */
function withGemPickup(state: GameState, now: number): GameState {
  if (state.looseGems.length === 0) return state;
  const { taken, left } = pickUpGems(state.looseGems, state.player);
  if (taken.length === 0) return state;
  const gems = [...state.gems, ...taken.map((g) => g.kind)];
  const opensNow = state.altarOpenedAt === 0 && gems.length >= GEMS_TO_OPEN_ALTAR;
  return {
    ...state,
    gems,
    looseGems: left,
    gemPickedAt: now,
    altarOpenedAt: opensNow ? now : state.altarOpenedAt,
  };
}

// ── Encounters: who reached you ───────────────────────────────────────────

/**
 * After creatures move: the ghost's touch, a decoy's shriek, fear from things
 * too close — and a killer within reach ends the run.
 */
function withEncounters(state: GameState, dt: number, now: number): GameState {
  if (state.phase === 'WIN' || state.phase === 'DEFEAT') return state;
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
