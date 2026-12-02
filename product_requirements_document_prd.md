# Product Requirements Document (PRD): Dead Man's Gaze

| Metadata | Details |
| :--- | :--- |
| **Project** | Dead Man's Gaze |
| **Version** | 2.0, free-roam (Dec 2, 2026) |
| **Event & category** | Kiroween 2026 Hackathon, **Frankenstein** |
| **Deadline** | December 4, 2026, 2:00 PM PT |
| **Repository** | Public GitHub, MIT licensed, `/.kiro` committed |

---

## 1. Vision
A first-person survival horror game in the browser, controlled by the player's eyes and voice. The player is pulled into Hollow Creek Graveyard and must walk to an altar hidden deep inside it, past creatures that move when they blink. Then they must survive the giant stalker that rises at the altar by holding it in their gaze until dawn.

It stitches together three browser engines:
* computer vision (MediaPipe FaceLandmarker);
* speech recognition and loudness (Web Speech API, Web Audio);
* real-time 3D (Three.js + postprocessing).

There is no backend.

## 2. Players
* **Webcam + mic player:** plays in Chrome or Edge on a laptop, with blinks, head turns and spoken spells.
* **Keyboard player:** no camera or mic, or permission denied. Every action has a key.
* **Judge:** opens the hosted URL or clones the repo, reads `/.kiro` and the docs, and watches the demo video (under 3 minutes).

---

## 3. Functional requirements

### FR-1 Onboarding and calibration
* **FR-1.1** The title is shown over the closed gate. Any key or click begins and requests the camera and mic.
* **FR-1.2** The gate opens, the player walks in, and the gate slams shut. Calibration runs as whispered instructions (eyes open, then three slow blinks), not as a settings screen.
* **FR-1.3** `CALIBRATION_DONE` carries personal thresholds. If a sensor is denied or lost, `SENSOR_LOST` is sent and play continues on the keyboard.

### FR-2 Movement and exploration
* **FR-2.1** `↑`/`↓` walk forward and back, `←`/`→` strafe, `A`/`D` turn. Head yaw from the webcam adds up to ±65° to the gaze.
* **FR-2.2** The world is a ring and a path corridor about 210 m long, in six named zones. The current zone is shown in the HUD.
* **FR-2.3** Solid props block the player with sliding collision.

### FR-3 Eyes
* **FR-3.1** A closure of 60–2000 ms sends `BLINK`. Closures under 60 ms are ignored.
* **FR-3.2** A creature within ±40° of the gaze and within 30 m, with the eyes open, is *watched*.
* **FR-3.3** Each blink gives every awake creature its blink move.
* **FR-3.4** A closure of more than 2000 ms sends `LONG_CLOSE` (Grave Sight): crimson outlines, decoys hidden, and faster creeping.
* **FR-3.5** A double blink (or `Enter`) restarts from an end screen.

### FR-4 Creatures
* **FR-4.1** Creatures sleep until the player comes within their wake radius.
* **FR-4.2** There are five kinds, each with its own rule: Weeping Stone, Crawler, Whisper-Hound, Wailing Ghost and Hollow Decoy (see the gameplay doc).
* **FR-4.3** A killer within 1.3 m ends the run. The ghost and the decoys cannot kill; they add fear.

### FR-5 Voice
* **FR-5.1** Five spells: `begone`, `ignite`, `silence`, `reveal`, `rest`. They are for survival only, with a 1.5 s cooldown. A fizzle is explained in the HUD.
* **FR-5.2** The mic's RMS sets whisper vs. shout. A shout adds fear and draws every hound in earshot. Every spoken spell draws hounds a little.
* **FR-5.3** The words heard are shown as a caption.

### FR-6 Fear
* **FR-6.1** Fear stays within [0, 100]. It drives the vignette, heartbeat, grain and blink-step length.

### FR-7 Subtitles
* **FR-7.1** Inner-monologue subtitles mark each zone, the first meeting with each creature, key dangers, the trap and the boss.

### FR-8 Trap and boss
* **FR-8.1** Reaching the altar (within 10 m) takes control away. The body walks to the stone (6.5 s), and the clearing is sealed by rising slabs.
* **FR-8.2** A giant stalker rises (4.5 s). Then, while it is watched, a 15 s dawn meter fills.
* **FR-8.3** Unwatched, it circles toward the player's back and closes in. Each blink, it lunges. It summons crawlers at 1/3 and 2/3 of the meter.
* **FR-8.4** IGNITE and BEGONE push it back.
* **FR-8.5** Meter full: WIN at dawn. Caught: DEFEAT.

### FR-9 Keyboard parity
* **FR-9.1** `Space` blink, hold `C` Grave Sight, `Enter` confirm, `1`–`5` spells, `Shift` + `1`–`5` shout, plus the movement keys.

---

## 4. Non-functional requirements
* **NFR-1 Performance:** 60 FPS target on mid-range laptops. Vision runs at 20 Hz and never blocks rendering. Chunk culling, a 6-light pool and opt-in shadows are used.
* **NFR-2 Privacy:** no backend. The face model is bundled in `public/models/`. No media leaves the device. Spoken spells use the browser's Web Speech API.
* **NFR-3 Quality:** strict TypeScript and Prettier. Vitest + fast-check cover the sensors, the rules, free roam and the boss (185 tests).
* **NFR-4 Licences:** MIT for the code. Every model is credited in `public/assets/CREDITS.md` with its licence.

---

## 5. Deliverables
1. A public GitHub repo with source, `LICENSE`, `README.md`, credits and `/.kiro`.
2. A live deployed URL (planned: static hosting of `dist/`).
3. A demo video, under 3 minutes (Person A).
4. A Kiro usage write-up ([docs/KIRO_LOG.md](docs/KIRO_LOG.md)).

## 6. Remaining scope (in priority order)
1. Deployment and documentation.
2. More unique monsters and ghosts, including a ranged attacker.
3. Run with stamina, where running makes noise.
4. A gate subtitle (being pulled in) and a metal gate sound.
5. Polish: instancing for repeated props.
