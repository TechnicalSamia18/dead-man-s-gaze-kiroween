/**
 * src/game/fearSystem.ts
 * Pure fear level calculations — no side effects, no Three.js.
 * Returns a partial GameState with updated fearLevel only.
 */

import {
  FEAR_MIN,
  FEAR_MAX,
  FEAR_BLINK_TICK,
  FEAR_SHOUT_SPIKE,
  FEAR_DECAY_PER_SECOND,
} from '../config/constants';
import type { GameState } from './stateMachine';

// ── Fear event types ───────────────────────────────────────────────────────

export type FearEvent =
  | { type: 'BLINK'; timestamp: number; lastBlinkAt: number }
  | { type: 'SHOUT' }
  | { type: 'GHOUL_PROXIMITY'; closestDistance: number }
  | { type: 'TICK'; deltaSeconds: number };

// ── Main update function ───────────────────────────────────────────────────

/** Returns `{ fearLevel }` — spread into GameState. */
export function updateFear(state: GameState, event: FearEvent): Pick<GameState, 'fearLevel'> {
  let fear = state.fearLevel;

  switch (event.type) {
    case 'BLINK': {
      fear += FEAR_BLINK_TICK;
      // Rapid blinking adds extra panic — two blinks within 400ms
      if (event.timestamp - event.lastBlinkAt < 400) {
        fear += 2;
      }
      break;
    }

    case 'SHOUT': {
      fear += FEAR_SHOUT_SPIKE;
      break;
    }

    case 'GHOUL_PROXIMITY': {
      // Passive fear from a ghoul being close — scales with proximity
      if (event.closestDistance <= 3) {
        fear += 1.5;
      } else if (event.closestDistance <= 6) {
        fear += 0.5;
      }
      break;
    }

    case 'TICK': {
      // Decay when not in acute danger — slow bleed downward
      fear -= FEAR_DECAY_PER_SECOND * event.deltaSeconds;

      // Extra decay bonus when no ghouls are very close
      const nearest = nearestDistance(state);
      if (nearest > 8) {
        fear -= 1 * event.deltaSeconds;
      }
      break;
    }
  }

  return { fearLevel: clamp(fear, FEAR_MIN, FEAR_MAX) };
}

// ── Visual/audio mappings (read-only — renderer consumes these) ────────────

/** Returns vignette intensity 0–1 from fear level. */
export function vignetteFromFear(fearLevel: number): number {
  // Soft below 30, escalates sharply above 60
  if (fearLevel < 30) return 0.1 + (fearLevel / 30) * 0.1;
  if (fearLevel < 60) return 0.2 + ((fearLevel - 30) / 30) * 0.25;
  return 0.45 + ((fearLevel - 60) / 40) * 0.45;
}

/** Returns heartbeat volume 0–1 from fear level. */
export function heartbeatVolume(fearLevel: number): number {
  if (fearLevel < 20) return 0;
  return clamp((fearLevel - 20) / 80, 0, 1);
}

/** Returns heartbeat playback rate multiplier (1 = normal, up to 1.6 at max fear). */
export function heartbeatRate(fearLevel: number): number {
  return 1 + (fearLevel / 100) * 0.6;
}

/** Returns film grain opacity 0–1 from fear level. */
export function grainFromFear(fearLevel: number): number {
  return 0.08 + (fearLevel / 100) * 0.12;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function nearestDistance(state: GameState): number {
  if (state.ghouls.length === 0) return Infinity;
  // Only things that are awake and hunting count — the sleeping dead are just stone.
  let best = Infinity;
  for (const g of state.ghouls) {
    if (g.awake) best = Math.min(best, Math.hypot(g.x - state.player.x, g.z - state.player.z));
  }
  return best;
}
