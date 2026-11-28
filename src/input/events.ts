/**
 * Shared Event Contract — src/input/events.ts
 * DO NOT modify event names or payload shapes without agreement from both team members.
 * This file is the single integration point between Person A (Senses) and Person B (World).
 */

export type SpellId = 'begone' | 'ignite' | 'silence' | 'reveal' | 'rest';

export interface BlinkEvent {
  type: 'BLINK';
  durationMs: number;
  timestamp: number;
}

export interface DoubleBinkEvent {
  type: 'DOUBLE_BLINK';
  timestamp: number;
}

export interface LongCloseEvent {
  type: 'LONG_CLOSE';
  active: boolean;
  durationMs: number;
}

export interface HeadYawEvent {
  type: 'HEAD_YAW';
  angleRad: number;
}

export interface SpellSpokenEvent {
  type: 'SPELL_SPOKEN';
  spell: SpellId;
  confidence: number;
  volume: number;
}

export interface VolumeEvent {
  type: 'VOLUME';
  rms: number;
  isShouting: boolean;
}

export interface CalibrationDoneEvent {
  type: 'CALIBRATION_DONE';
  blinkThreshold: number;
  noiseFloor: number;
}

export interface SensorLostEvent {
  type: 'SENSOR_LOST';
  sensor: 'camera' | 'mic';
  reason: string;
}

export type GameEvent =
  | BlinkEvent
  | DoubleBinkEvent
  | LongCloseEvent
  | HeadYawEvent
  | SpellSpokenEvent
  | VolumeEvent
  | CalibrationDoneEvent
  | SensorLostEvent;

export type EventType = GameEvent['type'];

type Listener<T extends GameEvent> = (event: T) => void;
type AnyListener = Listener<GameEvent>;

/** Typed, singleton Event Bus. Import `eventBus` everywhere — do not construct new instances. */
class EventBus {
  private listeners = new Map<EventType, Set<AnyListener>>();

  on<T extends GameEvent>(type: T['type'], listener: Listener<T>): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener as AnyListener);
  }

  off<T extends GameEvent>(type: T['type'], listener: Listener<T>): void {
    this.listeners.get(type)?.delete(listener as AnyListener);
  }

  emit<T extends GameEvent>(event: T): void {
    this.listeners.get(event.type)?.forEach((fn) => fn(event));
  }
}

export const eventBus = new EventBus();
