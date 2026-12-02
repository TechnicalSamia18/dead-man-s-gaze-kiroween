/**
 * Messages between the vision adapter (main thread) and the vision worker.
 * Types only; no runtime code.
 */

/** Main thread → worker. */
export type ToVisionWorker =
  | { type: 'init'; wasmPath: string; modelPath: string; delegate: 'GPU' | 'CPU' }
  /** One video frame, transferred (not copied). The worker closes it. */
  | { type: 'frame'; bitmap: ImageBitmap; timestamp: number }
  | { type: 'close' };

/** Worker → main thread. Only what the main thread needs, never the frame. */
export type FromVisionWorker =
  | { type: 'ready'; delegate: 'GPU' | 'CPU'; moduleWorker: boolean }
  | { type: 'init-error'; reason: string }
  | {
      type: 'result';
      timestamp: number;
      faceFound: boolean;
      /** Averaged eyeBlink score; 0 when no face was found. */
      score: number;
      /** 4×4 facial transformation matrix (column-major), or null. */
      matrix: Float32Array | null;
      /** Time detectForVideo took inside the worker (ms), for diagnostics. */
      workMs: number;
    }
  | { type: 'detect-error'; timestamp: number; reason: string };
