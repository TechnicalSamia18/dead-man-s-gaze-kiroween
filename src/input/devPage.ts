/**
 * Sensors dev page — src/input/devPage.ts (loaded by /sensors.html)
 *
 * Starts vision and voice on a user gesture, shows the live blink score and
 * calibration phase, and logs every eventBus event. Plain DOM, no Three.js,
 * no game state. Dev-only: not part of the production build.
 */

import { eventBus } from './events';
import type { EventType, GameEvent } from './events';
import { getLatestBlinkScore, startVision } from './vision/visionAdapter';
import { getCalibrationPhase, startCalibration } from './calibration/calibration';
import { startVoice } from './voice/voiceController';

/** Max log lines kept in the DOM; HEAD_YAW (~30/s) and VOLUME (10/s) are chatty. */
const MAX_LOG_ENTRIES = 500;

// `satisfies` makes the compiler fail if an event type is added or renamed.
const EVENT_TYPES = Object.keys({
  BLINK: true,
  DOUBLE_BLINK: true,
  LONG_CLOSE: true,
  HEAD_YAW: true,
  SPELL_SPOKEN: true,
  VOLUME: true,
  CALIBRATION_DONE: true,
  SENSOR_LOST: true,
} satisfies Record<EventType, true>) as EventType[];

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`sensors.html is missing #${id}`);
  return node as T;
}

const startBtn = el<HTMLButtonElement>('start');
const calibrateBtn = el<HTMLButtonElement>('calibrate');
const clearBtn = el<HTMLButtonElement>('clear');
const statusEl = el('status');
const scoreEl = el('score');
const scoreFill = el('score-fill');
const phaseEl = el('phase');
const countsEl = el('counts');
const logEl = el('log');

const counts = new Map<EventType, number>(EVENT_TYPES.map((t) => [t, 0]));

function formatTime(date: Date): string {
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** Payload without `type`, numbers rounded to 3 decimals for readability. */
function formatPayload(event: GameEvent): string {
  const { type: _type, ...payload } = event;
  return JSON.stringify(payload, (_key, value: unknown) =>
    typeof value === 'number' && !Number.isInteger(value) ? Number(value.toFixed(3)) : value,
  );
}

function renderCounts(): void {
  countsEl.textContent = EVENT_TYPES.map((t) => `${t} ${counts.get(t) ?? 0}`).join('  ·  ');
}

function logEvent(event: GameEvent): void {
  counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  renderCounts();

  // Only auto-scroll if the user is already at the bottom.
  const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 24;

  const entry = document.createElement('div');
  entry.className = `entry ${event.type}`;
  const time = document.createElement('span');
  time.className = 't';
  time.textContent = `${formatTime(new Date())} `;
  const type = document.createElement('span');
  type.className = 'type';
  type.textContent = event.type;
  entry.append(time, type, ` ${formatPayload(event)}`);
  logEl.append(entry);

  while (logEl.childElementCount > MAX_LOG_ENTRIES) {
    logEl.firstElementChild?.remove();
  }
  if (atBottom) logEl.scrollTop = logEl.scrollHeight;
}

for (const type of EVENT_TYPES) {
  eventBus.on<GameEvent>(type, logEvent);
}
renderCounts();

function tick(): void {
  const score = Math.max(0, Math.min(1, getLatestBlinkScore()));
  scoreEl.textContent = score.toFixed(3);
  scoreFill.style.width = `${(score * 100).toFixed(1)}%`;

  const phase = getCalibrationPhase();
  if (phaseEl.textContent !== phase) {
    phaseEl.textContent = phase;
    phaseEl.dataset['phase'] = phase;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

startBtn.addEventListener('click', () => {
  startBtn.disabled = true;
  statusEl.textContent = 'Starting camera and microphone…';
  // Both start functions report failures as SENSOR_LOST and never reject.
  void Promise.all([startVision(), startVoice()]).then(() => {
    statusEl.textContent = 'Running. Failures appear as SENSOR_LOST in the log.';
    calibrateBtn.disabled = false;
  });
});

calibrateBtn.addEventListener('click', () => {
  calibrateBtn.disabled = true;
  statusEl.textContent = 'Calibrating: keep eyes open, then blink slowly when asked.';
  void startCalibration().then(() => {
    statusEl.textContent = 'Calibration finished. See CALIBRATION_DONE in the log.';
    calibrateBtn.disabled = false;
  });
});

clearBtn.addEventListener('click', () => {
  logEl.replaceChildren();
  for (const t of EVENT_TYPES) counts.set(t, 0);
  renderCounts();
});
