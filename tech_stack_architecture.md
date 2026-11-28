# Tech Stack & System Architecture

## 1. Core Technology Stack
* **Language:** TypeScript (Strict mode enabled)
* **Build Tool & Dev Server:** Vite
* **3D Graphics & Shaders:** `three`, `@types/three`, `postprocessing` (Fog, Bloom, Vignette, Film Grain)
* **Computer Vision (Senses):** `@mediapipe/tasks-vision` (`FaceLandmarker` blendshapes & transformation matrices)
* **Speech & Audio Input (Senses):** `vosk-browser` (offline grammar-mode speech recognition) with native `Web Speech API` fallback + `Web Audio API` (AnalyserNode for RMS volume)
* **Spatial Audio Output:** `Web Audio API` (PannerNode positional whispers, heartbeats, ambient wind)
* **Testing Framework:** `vitest` + `fast-check` (Property-Based Testing for state machines and event invariants)
* **Formatting:** Prettier

## 2. Decoupled Event-Bus Architecture
The application is strictly divided into **Senses** (input capture) and **World** (simulation, rendering, UI). Neither side imports the other directly; they communicate exclusively through a typed central Event Bus (`src/input/events.ts`).

```text
[Webcam (MediaPipe)] ──┐
[Mic (Vosk / Audio)] ──┼──> [ Typed Event Bus ] ──> [ Pure Game State Machine ] ──> [ Three.js Renderer & Web Audio ]
[Keyboard Fallback]  ──┘
```

### Shared Event Contract (`src/input/events.ts`)
| Event Type | Payload | Description |
| :--- | :--- | :--- |
| `BLINK` | `{ durationMs: number; timestamp: number }` | Eye closure between 60 ms and 2000 ms. |
| `DOUBLE_BLINK` | `{ timestamp: number }` | Two valid blinks within 500 ms. |
| `LONG_CLOSE` | `{ active: boolean; durationMs: number }` | Eyes held shut for > 2000 ms (Grave Sight). |
| `HEAD_YAW` | `{ angleRad: number }` | Smoothed horizontal head rotation. |
| `SPELL_SPOKEN` | `{ spell: SpellId; confidence: number; volume: number }` | Matched spell word from voice or keyboard. |
| `VOLUME` | `{ rms: number; isShouting: boolean }` | Continuous normalized mic loudness. |
| `CALIBRATION_DONE` | `{ blinkThreshold: number; noiseFloor: number }` | Signals completion of 5-second calibration. |
| `SENSOR_LOST` | `{ sensor: 'camera' \| 'mic'; reason: string }` | Hardware disconnect or permission error. |

## 3. Repository & Folder Structure
```text
dead-mans-gaze/
├── .kiro/                  # Steering docs, specs, hooks, MCP settings (MUST remain committed)
├── docs/                   # Design docs, handover logs, Kiro evidence logs
├── public/
│   ├── assets/             # CC0 3D models (.glb), audio (.ogg/.wav), CREDITS.md
│   └── models/             # face_landmarker.task & vosk-model-small-en-us
├── src/
│   ├── config/             # spells.ts, constants.ts
│   ├── input/              # events.ts, vision/, voice/, keyboardFallback.ts
│   ├── game/               # stateMachine.ts, ghoulAI.ts, fearSystem.ts, bossFight.ts
│   ├── render/             # graveyardScene.ts, lighting.ts, postprocessing.ts, audioEngine.ts
│   ├── ui/                 # calibrationScreen.ts, hud.ts, menus.ts
│   └── main.ts             # Entry point wiring Event Bus -> Game -> Renderer
└── tests/                  # Vitest unit tests, fast-check PBT suites, blink recordings
```

## 4. Performance Budget
* **Frame Rate:** Locked 60 FPS (`16.6 ms` frame budget) via instanced meshes for grave markers/trees and a single shadow-casting lantern light.
* **Vision Inference:** Throttled to 30 FPS on an offscreen/downsampled video feed (`< 30 ms` inference budget) so the main render loop never stutters.