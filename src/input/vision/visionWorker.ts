/**
 * Vision worker — src/input/vision/visionWorker.ts
 *
 * Runs MediaPipe FaceLandmarker off the main thread, so detection no longer
 * blocks rendering. GPU delegate first (MediaPipe uses an OffscreenCanvas in a
 * worker), CPU fallback. Receives transferred video frames and posts back only
 * whether a face was found, the averaged blink score and the transformation
 * matrix. The blink reducer, calibration, head yaw and all eventBus emits stay
 * on the main thread (visionAdapter.ts).
 */

// Must stay the first import: installs the fetch guard before MediaPipe's
// modules are evaluated, so its telemetry to odml.pa.googleapis.com is refused.
import './installFetchGuard';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { averageBlinkScore } from './blinkScore';
import type { FromVisionWorker, ToVisionWorker } from './visionWorkerProtocol';

// Minimal worker-scope typing (the project's TS lib is DOM, not WebWorker).
interface WorkerScope {
  onmessage: ((event: MessageEvent<ToVisionWorker>) => void) | null;
  postMessage(message: FromVisionWorker, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

let landmarker: FaceLandmarker | null = null;

function post(message: FromVisionWorker, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

/**
 * MediaPipe loads its WASM glue with importScripts() in a classic worker and
 * with import() in a module worker, where importScripts() throws a TypeError.
 * The two need different glue files, so detect which kind this worker is.
 */
function isModuleWorker(): boolean {
  try {
    (self as unknown as { importScripts: () => void }).importScripts();
    return false;
  } catch {
    return true;
  }
}

/**
 * In a module worker MediaPipe loads its WASM glue with `self.import(url)` if
 * that hook exists, else `import(url)`. In the Vite dev server a plain dynamic
 * import gets `?import` appended, which Vite refuses for files in /public, so
 * the glue never loads. Provide the hook from a Function body, which Vite does
 * not rewrite; the URL is then imported as-is (dev and production alike).
 */
function installImportHook(): void {
  const s = self as unknown as { import?: (url: string) => Promise<unknown> };
  if (s.import === undefined) {
    s.import = new Function('url', 'return import(url)') as (url: string) => Promise<unknown>;
  }
}

async function init(wasmPath: string, modelPath: string, preferred: 'GPU' | 'CPU'): Promise<void> {
  const moduleWorker = isModuleWorker();
  if (moduleWorker) installImportHook();
  const fileset = await FilesetResolver.forVisionTasks(wasmPath, moduleWorker);
  const shared = {
    runningMode: 'VIDEO' as const,
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  };
  let delegate: 'GPU' | 'CPU' = preferred;
  try {
    landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelPath, delegate: preferred },
      ...shared,
    });
  } catch (err: unknown) {
    if (preferred === 'CPU') throw err;
    delegate = 'CPU';
    landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
      ...shared,
    });
  }
  post({ type: 'ready', delegate, moduleWorker });
}

function detect(bitmap: ImageBitmap, timestamp: number): void {
  try {
    if (landmarker === null) throw new Error('landmarker not initialised');
    const t0 = performance.now();
    const result = landmarker.detectForVideo(bitmap, timestamp);
    const workMs = performance.now() - t0;
    const shape = result.faceBlendshapes[0];
    const faceFound = shape !== undefined;
    const score = faceFound ? averageBlinkScore(shape.categories) : 0;
    const data = result.facialTransformationMatrixes[0]?.data;
    const matrix = faceFound && data !== undefined ? Float32Array.from(data) : null;
    post({ type: 'result', timestamp, faceFound, score, matrix, workMs }, matrix ? [matrix.buffer] : []);
  } catch (err: unknown) {
    post({ type: 'detect-error', timestamp, reason: err instanceof Error ? err.message : String(err) });
  } finally {
    bitmap.close();
  }
}

scope.onmessage = (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'init':
      init(msg.wasmPath, msg.modelPath, msg.delegate).catch((err: unknown) => {
        post({ type: 'init-error', reason: err instanceof Error ? err.message : String(err) });
      });
      break;
    case 'frame':
      detect(msg.bitmap, msg.timestamp);
      break;
    case 'close':
      landmarker?.close();
      landmarker = null;
      break;
  }
};
