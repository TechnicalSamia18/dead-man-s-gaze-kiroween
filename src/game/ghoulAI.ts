/**
 * src/game/ghoulAI.ts
 * Pure ghoul state — no Three.js, no DOM.
 * All functions are (state) => newState. Testable headlessly.
 */

import {
  GHOUL_BLINK_STEP_BASE,
  GHOUL_BLINK_STEP_MAX,
  GHOUL_LONG_CLOSE_CREEP_SPEED,
  ZONE_FOG_RADIUS,
  FEAR_WHISPER_HOUND_THRESHOLD,
} from '../config/constants';
import { isInGazeCone } from './stateMachine';
import type { GameState } from './stateMachine';

// ── Types ──────────────────────────────────────────────────────────────────

export type GhoulArchetype = 'WEEPING_STONE' | 'WHISPER_HOUND' | 'HOLLOW_DECOY';

export interface GhoulState {
  readonly id: string;
  readonly archetype: GhoulArchetype;
  /** Distance from player in metres. Defeat when <= ZONE_SAFE_RADIUS (2m). */
  readonly distance: number;
  /** Horizontal angle from player in radians — used for gaze cone check. */
  readonly angleFromPlayer: number;
  /** True if this ghoul carries a ward sigil (only WEEPING_STONE can). */
  readonly isSignalBearer: boolean;
  /** Timestamp until which this ghoul is stunned (from IGNITE). */
  readonly stunnedUntil: number;
  /** True while suppressed by SILENCE spell (WHISPER_HOUND only). */
  readonly silenced: boolean;
  /** Timestamp until which this ghoul is suppressed. */
  readonly silencedUntil: number;
}

let _nextId = 0;
function nextId(): string {
  _nextId += 1;
  return `ghoul_${_nextId}`;
}

// ── Spawn ──────────────────────────────────────────────────────────────────

/**
 * Spawn a wave of ghouls for a given ward index (0 = tutorial, 4 = final).
 * Returns a fresh array — does not mutate anything.
 */
export function spawnWave(wardIndex: number): GhoulState[] {
  const wave: GhoulState[] = [];

  // Wave composition by ward
  const counts: Record<number, { stones: number; decoys: number; hounds: number }> = {
    0: { stones: 2, decoys: 0, hounds: 0 },
    1: { stones: 2, decoys: 1, hounds: 0 },
    2: { stones: 3, decoys: 1, hounds: 0 },
    3: { stones: 3, decoys: 2, hounds: 1 },
    4: { stones: 4, decoys: 2, hounds: 1 },
  };

  const config = counts[Math.min(wardIndex, 4)] ?? counts[4];
  if (config === undefined) return wave;

  // Spawn Weeping Stones — one is randomly the sigil-bearer
  const sigil = Math.floor(Math.random() * config.stones);
  for (let i = 0; i < config.stones; i++) {
    wave.push(makeGhoul('WEEPING_STONE', i === sigil));
  }

  // Spawn Decoys
  for (let i = 0; i < config.decoys; i++) {
    wave.push(makeGhoul('HOLLOW_DECOY', false));
  }

  // Spawn Whisper-Hounds
  for (let i = 0; i < config.hounds; i++) {
    wave.push(makeGhoul('WHISPER_HOUND', false));
  }

  return wave;
}

function makeGhoul(archetype: GhoulArchetype, isSignalBearer: boolean): GhoulState {
  // Spread ghouls around the fog wall (12m–22m), random angle across the full arc
  const distance = 14 + Math.random() * 8;
  const angle = (Math.random() - 0.5) * 2.2; // roughly ±126° in front

  return {
    id: nextId(),
    archetype,
    distance,
    angleFromPlayer: angle,
    isSignalBearer: archetype === 'WEEPING_STONE' && isSignalBearer,
    stunnedUntil: 0,
    silenced: false,
    silencedUntil: 0,
  };
}

// ── Event application ──────────────────────────────────────────────────────

/**
 * Apply a discrete game event to all ghouls.
 * Returns a new array — originals are never mutated.
 */
export function applyGhoulEvent(
  ghouls: readonly GhoulState[],
  eventType: 'BLINK' | 'SHOUT' | 'WHISPER',
  state: GameState,
): GhoulState[] {
  const now = Date.now();

  return ghouls.map((g) => {
    // Stunned ghouls never move
    if (g.stunnedUntil > now) return g;

    switch (g.archetype) {
      case 'WEEPING_STONE':
      case 'HOLLOW_DECOY':
        return eventType === 'BLINK' ? advanceWeepingStone(g, state) : g;

      case 'WHISPER_HOUND':
        return advanceWhisperHound(g, eventType, state, now);
    }
  });
}

/**
 * Continuous per-frame tick — handles Grave Sight creep and silenced expiry.
 */
export function tickGhouls(
  ghouls: readonly GhoulState[],
  deltaSeconds: number,
  headYaw: number,
): GhoulState[] {
  const now = Date.now();
  return ghouls.map((g) => {
    let next = g;

    // Expire silence
    if (g.silenced && now > g.silencedUntil) {
      next = { ...next, silenced: false };
    }

    // Grave Sight creep — all archetypes creep slowly (not while stunned)
    if (g.stunnedUntil <= now) {
      // Weeping Stones only creep if NOT in gaze cone
      if (
        g.archetype === 'WEEPING_STONE' ||
        g.archetype === 'HOLLOW_DECOY'
      ) {
        if (!isInGazeCone(g.angleFromPlayer, headYaw)) {
          next = { ...next, distance: Math.max(0, g.distance - GHOUL_LONG_CLOSE_CREEP_SPEED * deltaSeconds) };
        }
      } else if (g.archetype === 'WHISPER_HOUND' && !g.silenced) {
        // Whisper-Hounds always creep during Grave Sight
        next = { ...next, distance: Math.max(0, g.distance - GHOUL_LONG_CLOSE_CREEP_SPEED * deltaSeconds) };
      }
    }

    return next;
  });
}

// ── Archetype movement logic ───────────────────────────────────────────────

function advanceWeepingStone(g: GhoulState, state: GameState): GhoulState {
  // Frozen when in gaze cone with eyes open
  if (state.eyeState === 'OPEN' && isInGazeCone(g.angleFromPlayer, state.headYaw)) {
    return g;
  }

  const step = blinkStep(state.fearLevel);
  return { ...g, distance: Math.max(0, g.distance - step) };
}

function advanceWhisperHound(
  g: GhoulState,
  eventType: 'BLINK' | 'SHOUT' | 'WHISPER',
  state: GameState,
  now: number,
): GhoulState {
  // Silenced — doesn't move on voice
  if (g.silenced && now < g.silencedUntil) return g;

  // Activates on fear > threshold even without voice
  const fearActivated = state.fearLevel > FEAR_WHISPER_HOUND_THRESHOLD;

  if (eventType === 'SHOUT') {
    return { ...g, distance: Math.max(0, g.distance - 3.0) };
  }
  if (eventType === 'WHISPER') {
    return { ...g, distance: Math.max(0, g.distance - 0.8) };
  }
  if (fearActivated && eventType === 'BLINK') {
    // Passive creep when fear is high
    return { ...g, distance: Math.max(0, g.distance - 0.5) };
  }

  return g;
}

// ── Silence application (called from stateMachine spell handler) ───────────

export function applySilence(ghouls: readonly GhoulState[], until: number): GhoulState[] {
  return ghouls.map((g) =>
    g.archetype === 'WHISPER_HOUND' ? { ...g, silenced: true, silencedUntil: until } : g,
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** Interpolate ghoul step distance based on current fear level. */
function blinkStep(fearLevel: number): number {
  const t = fearLevel / 100;
  return GHOUL_BLINK_STEP_BASE + t * (GHOUL_BLINK_STEP_MAX - GHOUL_BLINK_STEP_BASE);
}

/** Returns the nearest ghoul to the player regardless of archetype. */
export function nearestGhoul(ghouls: readonly GhoulState[]): GhoulState | null {
  if (ghouls.length === 0) return null;
  return ghouls.reduce((a, b) => (a.distance < b.distance ? a : b));
}

/** Returns all ghouls currently inside the player's gaze cone. */
export function ghoulsInCone(ghouls: readonly GhoulState[], headYaw: number): GhoulState[] {
  return ghouls.filter((g) => isInGazeCone(g.angleFromPlayer, headYaw));
}
