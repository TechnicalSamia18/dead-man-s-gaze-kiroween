/**
 * Dev recorder — REQ-13
 * Records raw (timestamp, score) samples to an in-memory buffer during a session.
 * Entirely tree-shaken in production builds; every export is guarded by
 * `import.meta.env.VITE_RECORD_SESSION === '1'`.
 *
 * Lane: Senses (src/input/vision/)
 */

interface Sample {
  timestamp: number;
  score: number;
}

/** In-memory buffer — only populated when VITE_RECORD_SESSION=1. */
const buffer: Sample[] = [];

/**
 * Appends a single (timestamp, score) sample to the in-memory buffer.
 * No-op in production (env guard keeps it tree-shaken).
 */
export function recordSample(timestamp: number, score: number): void {
  if (import.meta.env.VITE_RECORD_SESSION === '1') {
    buffer.push({ timestamp, score });
  }
}

/**
 * Serialises the buffer to JSON and triggers a browser download.
 * Filename: `recording-<ISO timestamp>.json`.
 * No-op in production (env guard keeps it tree-shaken).
 */
export function downloadRecording(): void {
  if (import.meta.env.VITE_RECORD_SESSION === '1') {
    const json = JSON.stringify({ samples: buffer }, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recording-${new Date().toISOString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
