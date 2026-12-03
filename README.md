# Dead Man's Gaze

> *They only move when you blink.*

A first-person survival horror game for the browser, played with your **eyes and voice**. Walk deep into Hollow Creek Graveyard by lantern light, past things that move only when you blink, find the altar hidden at its heart — and survive what waits beneath it.

Built for the [Kiroween 2026 Hackathon](https://kiroween2026.devpost.com) — **Frankenstein** category: real-time computer vision, speech recognition and 3D rendering stitched into one browser app.

![Dead Man's Gaze](docs/media/title-image.png)

---

## How it plays

You arrive at the gate of Hollow Creek at midnight. It creaks open on its own, the graveyard pulls you inside, and the gate slams shut behind you. The only way out is through — north, along one winding way, to the altar.

- **Your eyes are your weapon.** Whatever you hold in your gaze cannot move. But every time you **blink**, the dead lurch closer.
- **Your voice is your only defence.** Speak five binding words — **begone**, **ignite**, **silence**, **reveal**, **rest** — to drive them back. Whisper: the hounds that hunt by sound are listening. Shout: everything hears you.
- **Explore.** Six parts of the graveyard, each with its own dead: The Old Rows, The Broken Chapel, The Devil's Roulette, The Dead Wood, The Crypt Yards — and The Altar.
- **The end.** Reach the altar and your body is no longer yours. It walks you to the stone, the clearing seals, and a giant stalker climbs out of the earth. Hold it in your gaze until dawn.

| What's out there | How it hunts |
|---|---|
| **Weeping Stones** | Statues that step toward you every time you blink, and inch closer when you look away. |
| **Crawlers** | Rush you whenever they are *not* in your gaze. Turn around and they are right there. |
| **Whisper-Hounds** | Eyeless. They hunt by sound — every spoken word draws them. |
| **The Wailing Ghost** | Each blink she is suddenly closer, right in front of you. Her touch cannot kill. It does not need to. |
| **Hollow Decoys** | Look like Weeping Stones. Only phantoms — but you won't know until one is in your face. |
| **The thing beneath the altar** | A giant stalker. Hold its gaze to fill the dawn meter; look away and it circles behind you. |

---

## Controls

Play with a **webcam and microphone**, or entirely on the **keyboard** — every action has a key.

| Action | Webcam / mic | Keyboard |
|---|---|---|
| Walk forward / back | — | `↑` / `↓` |
| Step sideways | — | `←` / `→` |
| Turn | — | `A` / `D` |
| Glance left / right | Turn your head (±65°) | — |
| Blink (the dead move) | Blink | `Space` |
| Grave Sight (see them through your eyelids) | Close your eyes for 2 s | Hold `C` |
| Confirm / play again | Double-blink | `Enter` |
| Speak a spell | Say *begone / ignite / silence / reveal / rest* | `1`–`5` |
| Shout a spell (stronger, but everything hears) | Say it loudly | `Shift` + `1`–`5` |

Press any key at the title to begin. Allow the camera and microphone when asked — after the gate slams, a short calibration measures your blinks ("keep your eyes open… now blink slowly, three times"). No camera? The game says *"Your senses fail you"* and you play on the keyboard.

### Privacy

- **Camera:** face tracking (MediaPipe) runs entirely in your browser. No video frames leave your device. The MediaPipe runtime and face model are served by the game itself, not a CDN.
- **No telemetry:** MediaPipe's built-in usage logging (a request to `odml.pa.googleapis.com`) is blocked on both detection paths. On the default path, face tracking runs in a Web Worker that refuses any request to another origin. If the worker can't start, tracking falls back to the page, where the Content Security Policy refuses connections to any origin but the game's own.
- **Microphone loudness** (whisper vs. shout) is measured in your browser.
- **Spoken spells** use the browser's Web Speech API. In Chrome and Edge the browser sends your speech audio to its vendor's speech service (Google or Microsoft) to turn it into text. That is the browser's own feature, not a request from the game. Play with the keyboard (`1`–`5`) if you'd rather not use it.

---

## Play it

**<https://dead-mans-gaze.vercel.app/>** — use Chrome or Edge, and allow the camera and microphone (or play on the keyboard). Press **H** on the title screen for how to play.

## Running locally

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. Use Chrome or Edge for spoken spells (the Web Speech API).

### Commands

```bash
npm run dev           # dev server (copies the MediaPipe files first)
npm run build         # type-check + production build into dist/
npm run typecheck     # TypeScript strict check
npm run test          # Vitest unit + fast-check property-based tests
npm run assets:build  # rebuild public/assets/models/ from the raw art in stuff/
```

### Dev shortcuts (dev server only)

| URL | Starts |
|---|---|
| `/?skip` | Past the gate and calibration, at your post |
| `/?skip&at=x,z,heading` | Anywhere in the graveyard, e.g. `?skip&at=-14,-112,0.6` (The Dead Wood) |
| `/?altar` | On the last stretch before the altar |
| `/?boss` | In the boss fight |
| `/?lineup` | A line-up of every creature (model checks) |
| `/?poster` | The key-art shot used for the title image |
| `/sensors.html` | The Senses test page: live blink score, head yaw, calibration, last heard words |

---

## Project structure

```
src/
  config/        constants.ts (tuning), spells.ts            — shared contracts
  input/         events.ts (the event bus contract), keyboardFallback.ts
    vision/      MediaPipe face tracking: blinks, long closes, head yaw (Senses lane)
    voice/       Web Speech spells, mic loudness (Senses lane)
    calibration/ per-player blink thresholds (Senses lane)
  game/          pure rules, no Three.js: world.ts (the map), player.ts, ghoulAI.ts,
                 fearSystem.ts, bossFight.ts, stateMachine.ts
  render/        Three.js scene: the graveyard (layout + route), creatures, boss,
                 sky, mist, intro gate, chunk culling, light pool, post-processing
  ui/            HUD, title, calibration whispers, inner monologue, end screens,
                 movement keys
  audio/         synthesised gate, boss and spell cues
tests/           Vitest + fast-check (vision, voice, calibration, free roam, boss)
scripts/         build-assets.mjs — the 3D asset pipeline
public/assets/   optimised models + CREDITS.md;  public/models/ — face_landmarker.task
docs/            progress, decisions, performance audit, Kiro log, title image
.kiro/           steering, specs, hooks, MCP config
```

The **Senses** lane (webcam, mic, calibration) and the **World** lane (everything you see and hear) meet only at the typed event bus in `src/input/events.ts`, so the whole game can be played and tested on the keyboard.

---

## Credits

3D models are from Sketchfab and other sources under CC-BY and other open licences, simplified and recompressed by our asset pipeline. Full attribution: [public/assets/CREDITS.md](public/assets/CREDITS.md).

## License

Code: MIT — see [LICENSE](./LICENSE). Third-party models keep their own licences (see credits).
