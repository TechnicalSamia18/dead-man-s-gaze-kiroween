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
import { getCalibrationPhase, getLastCalibrationResult, startCalibration } from './calibration/calibration';
import { startVoice } from './voice/voiceController';
import { setTranscriptListener } from './voice/speechAdapter';
import type { HeardTranscript } from './voice/speechAdapter';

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
const sensorPanel = el('sensor-panel');
const sensorSummary = el('sensor-summary');
const sensorList = el('sensor-lost');
const hideVolume = el<HTMLInputElement>('hide-volume');
const hideYaw = el<HTMLInputElement>('hide-yaw');
const lastHeardEl = el('last-heard');

const counts = new Map<EventType, number>(EVENT_TYPES.map((t) => [t, 0]));
let sensorLostTotal = 0;
/** Set when CALIBRATION_DONE arrives during the current calibration run. */
let calibrationDoneSeen = false;

/** Types the log is currently hiding (still counted). */
function isHidden(type: EventType): boolean {
  return (type === 'VOLUME' && hideVolume.checked) || (type === 'HEAD_YAW' && hideYaw.checked);
}

/**
 * Applies the checkboxes to lines already in the log (via CSS classes), not just
 * to new events. Previously ticking a box only stopped new lines, so the existing
 * HEAD_YAW/VOLUME lines stayed on screen and the filter looked broken.
 */
function applyFilters(): void {
  logEl.classList.toggle('hide-VOLUME', hideVolume.checked);
  logEl.classList.toggle('hide-HEAD_YAW', hideYaw.checked);
}
hideVolume.addEventListener('change', applyFilters);
hideYaw.addEventListener('change', applyFilters);
// Browsers can restore checkbox state on reload; sync the log with it.
applyFilters();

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

/** Status-line summary of the finished calibration, including why it fell back (if it did). */
function describeCalibration(blinkThreshold: number, noiseFloor: number): string {
  const r = getLastCalibrationResult();
  const fmt = (n: number): string => (Number.isNaN(n) ? '–' : n.toFixed(3));
  const head = `Calibration finished: blinkThreshold ${blinkThreshold.toFixed(3)}, noiseFloor ${noiseFloor.toFixed(3)}`;
  if (r === null) return `${head}.`;
  const verdict = r.fallback === null ? 'calibrated' : `DEFAULTS (${r.fallback})`;
  return `${head} — ${verdict}; open samples ${r.openSampleCount} (mean ${fmt(r.openMean)}), closure peaks ${r.closurePeakCount} (mean ${fmt(r.closedMean)}).`;
}

/** Pins every SENSOR_LOST in the status panel, which the log can never scroll away. */
function recordSensorLost(sensor: string, reason: string, time: string): void {
  console.warn(`[sensors] SENSOR_LOST ${sensor}: ${reason}`);
  sensorLostTotal += 1;
  sensorPanel.dataset['state'] = 'lost';
  sensorSummary.textContent = `${sensorLostTotal} SENSOR_LOST`;
  const item = document.createElement('li');
  const label = document.createElement('span');
  label.className = 'sensor';
  label.textContent = sensor;
  item.append(`${time} `, label, ` ${reason}`);
  sensorList.append(item);
}

function logEvent(event: GameEvent): void {
  counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  renderCounts();

  const now = formatTime(new Date());
  if (event.type === 'SENSOR_LOST') recordSensorLost(event.sensor, event.reason, now);
  if (event.type === 'CALIBRATION_DONE') {
    calibrationDoneSeen = true;
    statusEl.textContent = describeCalibration(event.blinkThreshold, event.noiseFloor);
  }
  if (isHidden(event.type)) return;

  // Only auto-scroll if the user is already at the bottom.
  const atBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 24;

  const entry = document.createElement('div');
  entry.className = `entry ${event.type}`;
  const time = document.createElement('span');
  time.className = 't';
  time.textContent = `${now} `;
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
  void Promise.all([startVision(), startVoice()])
    .then(() => {
      statusEl.textContent = 'Running. Failures appear under Sensor status.';
    })
    .catch((err: unknown) => {
      console.error('[sensors] start failed:', err);
      statusEl.textContent = `Start failed: ${err instanceof Error ? err.message : String(err)}`;
    })
    .finally(() => {
      calibrateBtn.disabled = false;
    });
});

calibrateBtn.addEventListener('click', () => {
  calibrateBtn.disabled = true;
  calibrationDoneSeen = false;
  statusEl.textContent = 'Calibrating: keep eyes open, then blink slowly when asked.';
  // The status reports success only from the CALIBRATION_DONE event itself (see logEvent),
  // never from the promise alone.
  void startCalibration()
    .then(() => {
      if (!calibrationDoneSeen) {
        console.warn('[sensors] startCalibration() resolved but no CALIBRATION_DONE was received');
        statusEl.textContent = 'startCalibration() resolved without CALIBRATION_DONE. Check the console.';
      }
    })
    .catch((err: unknown) => {
      console.error('[sensors] calibration failed:', err);
      statusEl.textContent = `Calibration failed: ${err instanceof Error ? err.message : String(err)}`;
    })
    .finally(() => {
      calibrateBtn.disabled = false;
    });
});

/** "Last heard": every recognition result (interim and final) and its match, for tuning KNOWN_VARIANTS. */
function showHeard(heard: HeardTranscript): void {
  const kind = heard.isFinal ? 'final' : 'interim';
  let outcome: string;
  if (heard.alreadyCast) outcome = 'already cast for this result';
  else if (heard.match !== null) outcome = `${heard.match.spellId} (${heard.match.confidence.toFixed(2)})`;
  else outcome = 'no match';
  lastHeardEl.textContent = `"${heard.transcript.trim()}" (${kind}) → ${outcome}`;
  lastHeardEl.dataset['match'] = heard.match !== null || heard.alreadyCast ? 'yes' : 'no';
  if (heard.isFinal) console.info(`[voice] heard "${heard.transcript.trim()}" → ${outcome}`);
}
setTranscriptListener(showHeard);

// Clears the log and counts only; the Sensor status panel is kept on purpose.
clearBtn.addEventListener('click', () => {
  logEl.replaceChildren();
  for (const t of EVENT_TYPES) counts.set(t, 0);
  renderCounts();
});
