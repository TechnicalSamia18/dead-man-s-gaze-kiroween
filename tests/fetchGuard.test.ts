/**
 * Tests for src/input/vision/fetchGuard.ts
 * The vision worker must not reach other origins (MediaPipe's telemetry), while
 * its own same-origin, blob: and data: requests (WASM, model) still go through.
 */
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  guardFetch,
  installFetchGuard,
  isAllowedUrl,
  requestUrl,
} from '../src/input/vision/fetchGuard';
import type { FetchLike } from '../src/input/vision/fetchGuard';

const BASE = 'http://localhost:5173/src/input/vision/visionWorker.ts?worker_file&type=module';
const ORIGIN = 'http://localhost:5173';
const TELEMETRY = 'https://odml.pa.googleapis.com/v1/log';

function fakeFetch(): { impl: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const impl: FetchLike = (input) => {
    calls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    return Promise.resolve(new Response('ok'));
  };
  return { impl, calls };
}

describe('guardFetch', () => {
  it('rejects a cross-origin fetch (MediaPipe telemetry) without calling fetch', async () => {
    const { impl, calls } = fakeFetch();
    const warnings: string[] = [];
    const guarded = guardFetch(impl, BASE, (m) => warnings.push(m));
    await expect(guarded(TELEMETRY, { method: 'POST' })).rejects.toBeInstanceOf(TypeError);
    expect(calls).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('odml.pa.googleapis.com');
  });

  it('lets a same-origin fetch through (self-hosted WASM and model)', async () => {
    const { impl, calls } = fakeFetch();
    const guarded = guardFetch(impl, BASE, () => {});
    const res = await guarded('/models/face_landmarker.task');
    expect(await res.text()).toBe('ok');
    await guarded(`${ORIGIN}/mediapipe/wasm/vision_wasm_module_internal.wasm`);
    await guarded(new URL('/mediapipe/wasm/x.js', ORIGIN));
    expect(calls).toHaveLength(3);
  });

  it('lets blob: and data: URLs through', async () => {
    const { impl, calls } = fakeFetch();
    const guarded = guardFetch(impl, BASE, () => {});
    await guarded('blob:http://localhost:5173/1234-5678');
    await guarded('data:application/octet-stream;base64,AAAA');
    expect(calls).toHaveLength(2);
  });

  it('checks Request objects by their URL', async () => {
    const { impl, calls } = fakeFetch();
    const guarded = guardFetch(impl, BASE, () => {});
    await expect(guarded(new Request(TELEMETRY))).rejects.toBeInstanceOf(TypeError);
    await guarded(new Request(`${ORIGIN}/models/face_landmarker.task`));
    expect(calls).toEqual([`${ORIGIN}/models/face_landmarker.task`]);
  });

  it('treats a different port or scheme on the same host as cross-origin', async () => {
    const { impl, calls } = fakeFetch();
    const guarded = guardFetch(impl, BASE, () => {});
    await expect(guarded('http://localhost:9999/x')).rejects.toBeInstanceOf(TypeError);
    await expect(guarded('https://localhost:5173/x')).rejects.toBeInstanceOf(TypeError);
    expect(calls).toEqual([]);
  });

  it('warns once per blocked host', async () => {
    const warnings: string[] = [];
    const guarded = guardFetch(fakeFetch().impl, BASE, (m) => warnings.push(m));
    for (let i = 0; i < 3; i += 1) await guarded(TELEMETRY).catch(() => {});
    await guarded('https://example.com/a').catch(() => {});
    expect(warnings).toHaveLength(2);
  });

  it('only ever calls fetch for allowed URLs (property)', async () => {
    const urlArb = fc.oneof(
      fc.webUrl(),
      fc.webPath().map((p) => `${ORIGIN}${p}`),
      fc.webPath().map((p) => (p === '' ? '/' : p)),
    );
    await fc.assert(
      fc.asyncProperty(urlArb, async (raw) => {
        const { impl, calls } = fakeFetch();
        const guarded = guardFetch(impl, BASE, () => {});
        const url = requestUrl(raw, BASE);
        const allowed = url !== null && isAllowedUrl(url, ORIGIN);
        const outcome = await guarded(raw).then(
          () => 'ok',
          () => 'rejected',
        );
        expect(outcome).toBe(allowed ? 'ok' : 'rejected');
        expect(calls.length).toBe(allowed ? 1 : 0);
      }),
      { numRuns: 200 },
    );
  });
});

describe('installFetchGuard', () => {
  it('replaces scope.fetch with the guarded version', async () => {
    const { impl, calls } = fakeFetch();
    const scope = { fetch: impl, location: { href: BASE } };
    installFetchGuard(scope);
    expect(scope.fetch).not.toBe(impl);
    await expect(scope.fetch(TELEMETRY)).rejects.toBeInstanceOf(TypeError);
    await scope.fetch('/models/face_landmarker.task');
    expect(calls).toEqual(['/models/face_landmarker.task']);
  });
});
