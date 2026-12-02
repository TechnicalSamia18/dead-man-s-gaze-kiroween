/**
 * Installs the fetch guard on the current worker scope as a side effect.
 * Must be the FIRST import in visionWorker.ts: ES imports are evaluated in
 * order before the importing module's body runs, so a guard written in the
 * worker's body could run after MediaPipe's modules have been evaluated.
 */
import { installFetchGuard } from './fetchGuard';

installFetchGuard(self as unknown as Parameters<typeof installFetchGuard>[0]);
