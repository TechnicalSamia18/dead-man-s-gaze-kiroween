# Dead Man's Gaze

> *They only move when you blink.*

A browser-based, first-person survival horror game played entirely with your **eyes and voice** — no mouse, no controller, no hands required. Built for the [Kiroween 2026 Hackathon](https://kiroween2026.devpost.com) under the **Frankenstein** category.

---

## How It Works

You are a night-watch archivist trapped inside Hollow Creek Graveyard. Your hands are locked to a brass ward-lantern. The only things standing between you and the dead are your gaze and your voice.

| Input | What it does |
|-------|-------------|
| **Blink** | Every blink lets the ghouls lunge closer |
| **Hold eyes shut (2s+)** | Grave Sight — reveals hidden sigils and true ghouls, but they keep creeping |
| **Turn your head** | Pans the camera — covering flanks keeps you alive |
| **Speak a spell** | `begone` / `ignite` / `silence` / `reveal` / `rest` |
| **Volume** | Whispering is safe — shouting wakes the whole graveyard |

Seal 5 cursed wards, then survive a 12-second staring contest against the Warden of the Hollow.

---

## Tech Stack (The Frankenstein)

- **Computer Vision:** `@mediapipe/tasks-vision` — real-time blink detection & head tracking
- **Speech Recognition:** `Vosk` (offline) / Web Speech API fallback + Web Audio API RMS volume
- **3D Rendering:** `Three.js` + `postprocessing` (Bloom, Vignette, Film Grain, Chromatic Aberration)
- **Language:** TypeScript (strict) + Vite
- **Testing:** Vitest + fast-check (property-based)

All processing runs 100% in the browser. No video or audio is ever uploaded.

---

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. Allow camera and microphone when prompted.

**No webcam/mic?** The game falls back to full keyboard controls automatically:

| Key | Action |
|-----|--------|
| `Space` | Blink |
| Hold `C` | Grave Sight |
| `Enter` | Confirm / Double Blink |
| `A` / `D` | Look left / right |
| `1`–`5` | Cast spells |
| `Shift` + `1`–`5` | Shout the spell (wider effect, attracts ghouls) |

---

## Project Structure

```
src/
  config/       — Spell definitions, game constants
  input/        — Event bus contract, keyboard fallback (Person A adds sensors here)
  game/         — Pure state machine, ghoul AI, fear system, boss fight
  render/       — Three.js scene, post-processing pipeline
  audio/        — Spatial audio engine
  ui/           — HUD, menus, calibration screen
tests/          — Vitest unit tests + fast-check property-based tests
public/assets/  — CC0 audio and model assets (see CREDITS.md)
.kiro/          — Steering docs, specs, hooks, MCP config
docs/           — Progress tracker, decisions log, Kiro evidence log
```

---

## Commands

```bash
npm run dev        # Start dev server
npm run build      # Type-check + production build
npm run typecheck  # TypeScript strict check
npm run test       # Run all tests
npm run format     # Prettier format
```

---

## License

MIT — see [LICENSE](./LICENSE)
