// Copies the MediaPipe Tasks Vision WASM runtime from node_modules into
// public/mediapipe/wasm so the face landmarker loads locally (privacy, offline
// use) instead of from a CDN, always matching the installed package version.
// Runs automatically before `npm run dev` and `npm run build` (predev/prebuild).

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkgDir = `${root}node_modules/@mediapipe/tasks-vision`;
const src = `${pkgDir}/wasm`;
const dest = `${root}public/mediapipe/wasm`;

if (!existsSync(src)) {
  console.error(`[copy-wasm] ${src} not found. Run npm install first.`);
  process.exit(1);
}

// Start clean so files from an older installed version never linger.
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });

const { version } = JSON.parse(readFileSync(`${pkgDir}/package.json`, 'utf8'));
const files = readdirSync(dest);
console.log(`[copy-wasm] @mediapipe/tasks-vision ${version}: copied ${files.length} files to public/mediapipe/wasm`);
