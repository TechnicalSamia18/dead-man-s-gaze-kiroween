# Project Brief: Dead Man's Gaze

## 1. High-Level Overview
**Dead Man's Gaze** is a first-person, browser-based survival horror game built specifically for the **Kiroween 2026 Hackathon** under the **Frankenstein** category. Trapped in a fog-shrouded Victorian cemetery at midnight, players must survive encroaching spirits using **only their eyes and their voice**—no mouse, controller, or hands required.

By fusing real-time webcam facial landmark tracking (`MediaPipe FaceLandmarker`), browser-based speech recognition (`Vosk` / `Web Speech API`), and 3D WebGL horror rendering (`Three.js` + `postprocessing` + `Web Audio API`) into a single client-side web application, **Dead Man's Gaze** turns involuntary human reflexes—blinking, holding your breath, and whispering under pressure—into core survival mechanics.

---

## 2. The Problem & Why It Matters
* **Novel Human-Computer Interaction:** Traditional web games rely on keyboard/mouse loops that feel disconnected from physical tension. Horror thrives on bodily vulnerability; making the player's actual eyelids and vocal cords the controller creates visceral, unforgettable tension.
* **Hands-Free Gaming Accessibility:** Players with limited upper-limb mobility are often locked out of 3D action and survival games. Because every menu selection (`DOUBLE_BLINK`), camera turn (`HEAD_YAW`), and combat action (`SPELL_SPOKEN`) works completely hands-free—while also offering full keyboard fallbacks—the game is both an accessibility showcase and an intense thrill ride.
* **Zero-Backend Privacy:** Webcam and microphone games often raise privacy fears. **Dead Man's Gaze** runs 100% locally in the user's browser with zero backend servers; no video frames or audio recordings are ever uploaded or stored externally.

---

## 3. Core Gameplay & Mechanics Summary
1. **Quantum-Stalking Ghouls (`BLINK`):** Ghouls remain completely frozen while you look at them with open eyes. Every time you blink (`60 ms – 2000 ms`), they lunge closer in the dark.
2. **Grave Sight (`LONG_CLOSE`):** Closing your eyes deliberately for `2+ seconds` activates an inverted spectral vision mode that reveals hidden ward sigils and exposes phantom decoys—at the terrifying cost of leaving you blind while ghouls creep steadily forward.
3. **Phonetic Spellcasting (`SPELL_SPOKEN`):** Players speak five distinct incantations (`begone`, `ignite`, `silence`, `reveal`, `rest`) to banish ghouls, flare their lantern, calm their panic, scan the fog, and seal cursed graves.
4. **Whisper vs. Shout (`VOLUME`):** The microphone measures live vocal loudness (RMS). Whispering casts spells cleanly; panicking and shouting awakens dormant spirits across the cemetery and spikes your Fear Meter.
5. **Peripheral Gaze (`HEAD_YAW`):** Turning your head left and right shifts your freezing lantern gaze across the graveyard; leaving a flank unguarded lets spirits creep in from the shadows.
6. **Climax Boss — The Staring Contest:** After sealing all five graveyard wards, the **Warden of the Hollow** rises from the central crypt. Players must hold their eyes open without a single blink for **10–15 seconds** while screen distortion, chromatic aberration, and binaural whispers try to force a flinch.

---

## 4. Hackathon Strategy & Kiro Integration (Kiroween 2026)
* **Category:** **Frankenstein** ("Stitch together a chimera of technologies into one app").
* **Submission Deadline:** Friday, December 4, 2026, at 2:00 PM PT (Saturday, December 5, 3:00 AM PKT; internal submission target evening of Dec 4 PKT).
* **How Kiro Powers the Build:**
  * **Spec-Driven Development:** Separate specs for `vision-input`, `voice-input`, `game-core`, and `rendering`.
  * **Workspace Steering (`.kiro/steering/`):** Enforces the strict event bus contract (`src/input/events.ts`), 60 FPS performance budget, and gothic horror tone.
  * **MCP Integrations:** `Context7` for up-to-date Three.js/MediaPipe documentation and `Playwright` for automated browser verification and screenshots.
  * **Property-Based Testing (`fast-check`):** Validates state machine invariants (e.g., ghouls never advance while eyes are open in view, fear meter stays strictly bounded `[0, 100]`).
  * **Agent Hooks:** Automated test runs and CC0 asset verification on file save.

---

## 5. Architecture at a Glance
The project strictly decouples **Senses** (webcam/mic/keyboard input) from **World** (3D Three.js graveyard, game state machine, spatial audio, UI) using a single typed Event Bus (`src/input/events.ts`). This allows the entire 3D game world to be built, played, and tested deterministically using keyboard fallbacks in parallel with sensor development.