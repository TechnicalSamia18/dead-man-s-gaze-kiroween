/** Game-wide tuning constants. Adjust values here; never hard-code numbers elsewhere. */

// ── Blink detection thresholds ─────────────────────────────────────────────
export const BLINK_MIN_MS = 60;       // Shorter than this → sensor noise, ignored
export const BLINK_MAX_MS = 2000;     // Longer than this → LONG_CLOSE
export const DOUBLE_BLINK_WINDOW_MS = 500; // Max gap between two blinks for DOUBLE_BLINK
export const LONG_CLOSE_THRESHOLD_MS = 2000;

// ── Camera / Gaze ──────────────────────────────────────────────────────────
export const HEAD_YAW_MIN_RAD = -1.134;  // −65°
export const HEAD_YAW_MAX_RAD = 1.134;   //  +65°
export const GAZE_CONE_HALF_ANGLE_RAD = 0.698; // ±40° — ghouls outside this can creep even with eyes open

// ── Spatial zones (metres, radii from player origin) ─────────────────────
export const ZONE_SAFE_RADIUS = 2;
export const ZONE_MID_RADIUS = 12;
export const ZONE_FOG_RADIUS = 25;

// ── Fear meter ────────────────────────────────────────────────────────────
export const FEAR_MIN = 0;
export const FEAR_MAX = 100;
export const FEAR_SHOUT_SPIKE = 15;
export const FEAR_BLINK_TICK = 2;
export const FEAR_SILENCE_REDUCTION = 25;
export const FEAR_DECAY_PER_SECOND = 3;
export const FEAR_WHISPER_HOUND_THRESHOLD = 75;

// ── Ghoul movement ────────────────────────────────────────────────────────
export const GHOUL_BLINK_STEP_BASE = 1.2;    // metres per BLINK at fear=0
export const GHOUL_BLINK_STEP_MAX  = 2.5;    // metres per BLINK at fear=100
export const GHOUL_LONG_CLOSE_CREEP_SPEED = 0.4; // metres/sec during LONG_CLOSE

// ── Ward / Win condition ──────────────────────────────────────────────────
export const TOTAL_WARDS = 5;

// ── Boss staring contest ──────────────────────────────────────────────────
export const BOSS_STARE_DURATION_MS = 12000; // 12 seconds — confirmed doable, creates real tension
export const BOSS_MAX_BLINKS = 1; // first blink breaks shield; second = defeat

// ── Lantern ───────────────────────────────────────────────────────────────
export const LANTERN_FUEL_MAX = 100;
export const LANTERN_FUEL_REGEN_PER_SECOND = 4;
export const LANTERN_IGNITE_COST = 30;
export const SPELL_COOLDOWN_MS = 1500;

// ── Audio ─────────────────────────────────────────────────────────────────
// Live mic test (Person A, Dec 1): a loud shout peaked at rms ~0.46, so 0.6 never fired.
export const SHOUT_RMS_THRESHOLD = 0.3; // normalized 0–1
