/**
 * Fetch Guard — src/input/vision/fetchGuard.ts
 *
 * Keeps the vision worker from talking to other origins. MediaPipe's
 * tasks-vision always creates a usage logger that POSTs to
 * https://odml.pa.googleapis.com/v1/log, with no option to turn it off. The
 * page's CSP <meta> does not apply to a dedicated worker loaded from a URL, so
 * the worker guards its own `fetch`.
 *
 * Allowed: same-origin, blob: and data: URLs (MediaPipe's WASM and the face
 * model are self-hosted). Everything else gets a rejected promise, like a
 * network error, and one console.warn per blocked host. MediaPipe's logger
 * treats the failure as "send failed" and stops.
 *
 * This file has no side effects; installFetchGuard.ts installs it.
 */

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** The URL a fetch call targets, resolved against `base`, or null if it can't be parsed. */
export function requestUrl(input: RequestInfo | URL, base: string): URL | null {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

/** True for same-origin, blob: and data: URLs. */
export function isAllowedUrl(url: URL, origin: string): boolean {
  if (url.protocol === 'blob:' || url.protocol === 'data:') return true;
  return url.origin === origin;
}

/**
 * Wraps `fetchImpl` so only allowed URLs go through. `base` resolves relative
 * URLs (the worker's location); `warn` is called once per blocked host.
 */
export function guardFetch(
  fetchImpl: FetchLike,
  base: string,
  warn: (message: string) => void = (message) => console.warn(message),
): FetchLike {
  const origin = new URL(base).origin;
  const warned = new Set<string>();
  return (input, init) => {
    const url = requestUrl(input, base);
    if (url !== null && isAllowedUrl(url, origin)) return fetchImpl(input, init);
    const host = url === null ? '(unparseable URL)' : url.host || url.protocol;
    if (!warned.has(host)) {
      warned.add(host);
      warn(`[vision] blocked a request to ${host} from the vision worker (fetchGuard)`);
    }
    return Promise.reject(new TypeError(`fetchGuard: requests to ${host} are blocked`));
  };
}

interface FetchScope {
  fetch: FetchLike;
  location: { href: string };
}

let installed = false;

/** Replaces `scope.fetch` with the guarded version. Safe to call more than once. */
export function installFetchGuard(scope: FetchScope): void {
  if (installed) return;
  installed = true;
  scope.fetch = guardFetch(scope.fetch.bind(scope), scope.location.href);
}
