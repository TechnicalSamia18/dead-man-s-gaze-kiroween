# Project Brief: Dead Man's Gaze

## 1. Overview
**Dead Man's Gaze** is a first-person survival horror game that runs in the browser. It was built for the **Kiroween 2026 Hackathon**, **Frankenstein** category.

Pulled through the gate of a graveyard at midnight, the player walks deep into it to find a hidden altar. On the way are things that move only when they blink, and at the end is the giant that waits beneath the altar. The tools are the player's **eyes** (webcam blink and head tracking with MediaPipe) and **voice** (spells with the Web Speech API, loudness with Web Audio). Everything is rendered in Three.js, and there is a full keyboard fallback.

## 2. Why it matters
* **A new kind of controller.** Horror is about the body. Making your own eyelids and voice the controller turns an involuntary blink into the moment of danger.
* **Accessibility.** The game is designed around sensors that need no hands. It also has full keyboard parity.
* **Privacy.** There is no backend. Camera and microphone are processed in the browser, and no video or audio leaves the device.

## 3. Core mechanics
1. **Blink-bound dead (`BLINK`).** Whatever you watch is frozen. Each blink gives every creature its move.
2. **Free exploration.** Walk six zones, about 210 m deep, to the altar.
3. **Distinct creatures.** Stones that step on blinks, crawlers that rush when unwatched, hounds that hunt by sound, a ghost that appears in your face, and phantom decoys.
4. **Grave Sight (`LONG_CLOSE`).** Close your eyes to see what is real, at the cost of being blind.
5. **Voice spells (`SPELL_SPOKEN`).** *begone, ignite, silence, reveal, rest*, for survival.
6. **Whisper vs. shout (`VOLUME`).** Loudness matters: shouting calls the hounds.
7. **The altar.** The player is trapped and the giant stalker rises. Hold it in your gaze for 15 s until dawn.

## 4. Hackathon and Kiro
* **Category:** Frankenstein (stitching technologies together into one app).
* **Deadline:** Friday, December 4, 2026, 2:00 PM PT.
* **How Kiro is used:**
  * Specs per area.
  * Steering for the event contract, tone, performance and lane boundaries.
  * Hooks.
  * MCP servers: Context7 for docs and Playwright for browser checks.
  * Property-based tests with fast-check.
  * Details: [docs/KIRO_LOG.md](docs/KIRO_LOG.md).

## 5. Architecture
**Senses** (webcam, mic, calibration: Person A) and **World** (game rules, rendering, UI, audio: Person B) meet only at the typed event bus `src/input/events.ts`. Game rules are pure functions in `src/game/`, with no Three.js, so they can be unit-tested and the whole game can be played on the keyboard.

## 6. Status (Dec 2)
* **Done:**
  * The free-roam game is playable end to end.
  * Webcam and mic are integrated.
  * 185 tests pass.
* **Next:**
  * More monsters, including a ranged attacker.
  * Run.
  * Gate subtitle and sound.
  * Deployment to a public URL.
  * Demo video (Person A).
