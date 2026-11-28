# Product Requirements Document (PRD): Dead Man's Gaze

| Metadata | Details |
| :--- | :--- |
| **Project Title** | Dead Man's Gaze |
| **Version** | 1.0 (Hackathon Production Baseline) |
| **Event & Category** | Kiroween 2026 Hackathon — **Frankenstein Category** |
| **Submission Deadline** | December 4, 2026 @ 2:00 PM PT (December 5, 3:00 AM PKT) |
| **Repository** | Public GitHub repository (`dead-mans-gaze`), MIT Licensed, root `/.kiro` included |

---

## 1. Purpose & Product Vision
**Dead Man's Gaze** is a browser-based, first-person survival horror game where the player's physical eyes and voice serve as the primary game controllers. Set in a fog-shrouded Victorian graveyard, the player must seal five cursed wards and survive a final staring contest against the **Warden of the Hollow**.

The product solves two key challenges:
1. **Technical Innovation (Frankenstein Mashup):** Seamlessly unifies three distinct browser engines—real-time computer vision (`MediaPipe FaceLandmarker`), speech recognition + RMS audio analysis (`Vosk` / `Web Speech API` + `Web Audio API`), and hardware-accelerated 3D rendering (`Three.js` + `postprocessing`)—at 60 FPS with zero backend infrastructure.
2. **Universal Accessibility:** Delivers a complete hands-free gaming experience for players with motor impairments while maintaining 100% feature parity via keyboard fallbacks.

---

## 2. User Personas & Use Cases
* **Primary Player (Webcam + Mic User):** Plays in a standard browser on a laptop/desktop with built-in webcam and microphone. Completes a 5-second calibration and plays hands-free.
* **Accessibility / No-Peripheral Player:** Denies camera/mic permissions or lacks hardware; automatically transitions to full keyboard controls (`Space`, `C`, `Enter`, `Arrows`, `1–5`, `Shift`).
* **Hackathon Judge / Evaluator:** Clones the public GitHub repo or opens the hosted web URL, inspects `.kiro/` artifacts, watches the under-3-minute demo video, and tests the live build.

---

## 3. Functional Requirements (FR)

### FR-1: Sensor Calibration & Fallback Onboarding
* **FR-1.1:** Upon starting a run, the system shall present a **5-second Calibration Screen** measuring the player's resting `eyeBlinkLeft`/`eyeBlinkRight` blendshape baseline and ambient microphone noise floor.
* **FR-1.2:** Upon completion, the system shall emit `CALIBRATION_DONE` with personalized thresholds (`blinkThreshold`, `noiseFloor`) to handle varying lighting and eyeglasses.
* **FR-1.3:** If webcam or microphone access is denied, unavailable, or disconnected mid-game, the system shall emit `SENSOR_LOST` and seamlessly enable keyboard fallback controls without crashing.

### FR-2: Eye-Tracking & Blink Mechanics
* **FR-2.1 (Blink Detection):** Eye closures lasting between `60 ms` and `2000 ms` shall emit a single `BLINK` event upon reopening. Closures `< 60 ms` shall be ignored as noise.
* **FR-2.2 (Blink-Stepped Movement):** Active ghouls inside the player's field of view shall remain `100%` stationary while eyes are open, advancing forward strictly upon `BLINK` events.
* **FR-2.3 (Grave Sight / Long Close):** Holding eyes closed for `> 2000 ms` shall emit `LONG_CLOSE { active: true }`, switching the renderer to an inverted spectral shader that reveals hidden ward sigils and distinguishes true ghouls from phantom decoys, while allowing ghouls to creep forward continuously at a slow rate.
* **FR-2.4 (Double Blink Confirmation):** Two valid blinks within `500 ms` shall emit `DOUBLE_BLINK` to confirm menu selections hands-free (suppressed from triggering double enemy movement during active combat).
* **FR-2.5 (Head-Turn Camera):** Horizontal head rotation (`HEAD_YAW`) shall smoothly pan the first-person camera between `-65°` and `+65°`. Ghouls outside the active `±40°` gaze cone may creep slowly even while the player's eyes are open.

### FR-3: Voice Spellcasting & Volume Mechanics
* **FR-3.1 (Spell Vocabulary):** The speech engine shall recognize five phonetically distinct commands: `begone`, `ignite`, `silence`, `reveal`, and `rest`, emitting `SPELL_SPOKEN`.
* **FR-3.2 (Spell Effects & Cooldown):** Each cast spell shall trigger its distinct 3D visual/audio effect and enforce a `1.5s` global vocal cooldown:
  * `begone`: Banishes the nearest standard ghoul within the gaze cone.
  * `ignite`: Flares the brass lantern for `4s`, stunning shadow-stalkers and pushing back fog.
  * `silence`: Suppresses haunting whispers and reduces the Fear Meter by `25%`.
  * `reveal`: Emits an acoustic pulse highlighting all nearby ghouls through fog for `3s`.
  * `rest`: Seals an active cursed ward when a sigil-bearing ghoul is stunned/exposed (`5` required to reach the boss).
* **FR-3.3 (Whisper vs. Shout Detection):** The audio pipeline shall continuously compute RMS volume (`VOLUME` events). Casting above the shout threshold (`isShouting: true`) widens spell radius but awakens dormant ghouls and increases the Fear Meter.

### FR-4: Dynamic Fear System
* **FR-4.1:** The game shall maintain a `fearLevel` bounded strictly within `[0, 100]`.
* **FR-4.2:** Rapid blinking, close ghoul proximity, and shouting shall increase `fearLevel`; steady gaze and whispering shall allow `fearLevel` to decay.
* **FR-4.3:** Rising `fearLevel` shall dynamically tighten screen vignette, accelerate spatial heartbeat audio, and slightly increase ghoul step distance per blink.

### FR-5: Climax Boss — The Staring Contest
* **FR-5.1:** Sealing all `5` graveyard wards shall trigger the **Warden of the Hollow** boss encounter.
* **FR-5.2:** The player must keep their eyes open (`0` blinks) for a **12-second** countdown while post-processing distortion and binaural whispers escalate.
* **FR-5.3:** Surviving the full countdown triggers the Victory state; blinking during the countdown damages the player's ward shield (first blink breaks shield; second blink triggers Defeat).

### FR-6: Keyboard Parity
* **FR-6.1:** Every sensor event shall have an exact keyboard mapping (`Space` = Blink, `Hold C` = Grave Sight, `Enter` = Double Blink, `A/D` or `Arrows` = Head Yaw, `1–5` = Spells, `Shift` = Shout modifier).

---

## 4. Non-Functional Requirements (NFR)
* **NFR-1 (Frame Rate & Latency):** The 3D scene must render at **60 FPS** (`<= 16.6 ms`/frame) on mid-range laptops. Computer vision inference must run asynchronously at **~30 Hz** (`< 30 ms`/frame) without blocking the render thread.
* **NFR-2 (Privacy & Offline Capability):** All ML models (`face_landmarker.task` and `vosk-model-small-en-us`) must be bundled locally in `public/models/`. Zero user media may be transmitted over the network.
* **NFR-3 (Code Quality & Testing):** Strict TypeScript (`noImplicitAny`, `strictNullChecks`), Prettier formatting, and automated unit + property-based tests (`Vitest` + `fast-check`) covering blink state transitions and game invariants.
* **NFR-4 (Open Source & Asset Compliance):** Repository must include an MIT `LICENSE` at root, keep `/.kiro` committed and un-ignored, and use strictly CC0/open-licensed 3D and audio assets credited in `public/assets/CREDITS.md`.

---

## 5. System Architecture & Event Contract
All modules communicate through a strict Event Bus (`src/input/events.ts`):
* `BLINK` (`{ durationMs, timestamp }`)
* `DOUBLE_BLINK` (`{ timestamp }`)
* `LONG_CLOSE` (`{ active, durationMs }`)
* `HEAD_YAW` (`{ angleRad }`)
* `SPELL_SPOKEN` (`{ spell, confidence, volume }`)
* `VOLUME` (`{ rms, isShouting }`)
* `CALIBRATION_DONE` (`{ blinkThreshold, noiseFloor }`)
* `SENSOR_LOST` (`{ sensor, reason }`)

---

## 6. Hackathon Deliverables & Acceptance Criteria
1. **Public GitHub Repository:** Contains full source code, `LICENSE` (MIT), `README.md`, `public/assets/CREDITS.md`, and complete `/.kiro/` directory (steering, specs, hooks, MCP config).
2. **Live Deployed Web App:** Publicly accessible URL capable of running consistently on modern Chromium/Firefox browsers.
3. **Demo Video (< 3 Minutes):** Public YouTube video showing real gameplay, webcam face-mesh overlay, live speech captions, and a brief explanation of the Frankenstein architecture.
4. **Kiro Usage Write-Up:** Detailed documentation of Kiro IDE/CLI/Crew usage, specs, steering docs, hooks, MCP servers (`Context7`, `Playwright`), and property-based testing wins.

---

## 7. Scope Prioritization & Cut List
If schedule constraints arise prior to the **December 2 Feature Freeze**, features will be cut strictly in this order without compromising the core playable loop:
1. Secondary language speech models (English-only spells).
2. Head-turn camera rotation (fixed wide-FOV graveyard camera).
3. Dynamic Fear Meter scaling (static difficulty step curve).
4. Offline Vosk WASM model (fallback to browser-native Web Speech API).
5. High-poly 3D assets (stylized low-poly geometry in dense fog).