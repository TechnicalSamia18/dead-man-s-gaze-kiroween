/**
 * Head yaw extraction and smoothing — zero DOM, MediaPipe, Three.js, or eventBus imports.
 * The MediaPipe adapter drives these helpers each detection cycle.
 */

import { HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD } from '../../config/constants';

const SMOOTHING_ALPHA = 0.25; // tunable here; not hard-coded at call sites

/**
 * Extracts yaw angle (rotation about Y) from a 4×4 facial transformation matrix.
 * MediaPipe returns a row-major matrix; we use the OpenGL column-major convention
 * for yaw: Math.atan2(m[8], m[10]).
 */
export function extractYaw(matrix: Float32Array | number[]): number {
  // A 4×4 matrix must have 16 elements; indices 8 and 10 are always present.
  const m8 = matrix[8] ?? 0;
  const m10 = matrix[10] ?? 0;
  return Math.atan2(m8, m10);
}

/**
 * Clamps an angle to [HEAD_YAW_MIN_RAD, HEAD_YAW_MAX_RAD].
 */
export function clamp(angle: number): number {
  return Math.max(HEAD_YAW_MIN_RAD, Math.min(HEAD_YAW_MAX_RAD, angle));
}

/**
 * One step of exponential low-pass smoothing.
 * Returns SMOOTHING_ALPHA * raw + (1 - SMOOTHING_ALPHA) * prev.
 */
export function smoothYaw(prev: number, raw: number): number {
  return SMOOTHING_ALPHA * raw + (1 - SMOOTHING_ALPHA) * prev;
}
