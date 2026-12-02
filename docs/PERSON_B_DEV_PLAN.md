> **Historical (written Nov 28–30).** This is the original plan. The game has since moved to free-roam exploration — see `README.md`, `complete_gameplay_loop_mechanics.md` and `docs/PROGRESS.md` for the current state.

# Person B — Development Plan
**Role:** World, Rendering, Game Loop, UI, Audio  
**Deadline:** Dec 4, 2026 — Feature Freeze: Dec 2, 2026  
**Working from:** `src/game/`, `src/render/`, `src/ui/`, `src/audio/`, `public/assets/`

No date commitments per stage — we build in order, track in `docs/PROGRESS.md`, and cut from the bottom of the cut list if time runs short.

---

## How We Work

Every piece of the game talks to us through the Event Bus in `src/input/events.ts`.  
We never touch `src/input/vision/` or `src/input/voice/` — that's Person A.  
We build on keyboard fallback the whole time, so we're never blocked.

Rule: **code compiles → tests pass → `docs/PROGRESS.md` updated** before a session ends.

---

## Stage 0 — Foundation ✅ DONE

- `package.json`, `tsconfig.json`, `vite.config.ts`, `.prettierrc`, `.gitignore`
- Full folder structure
- `src/input/events.ts` — typed EventBus + all 8 event interfaces
- `src/config/spells.ts` — 5 spell configs
- `src/config/constants.ts` — all tuning numbers
- `src/input/keyboardFallback.ts` — full keyboard → event emitter
- `src/main.ts` — entry point stub
- `index.html`
- Dependencies installed and `typecheck` passing

---

## Stage 1 — Playable Keyboard Prototype

**Goal:** Walk around a fog-filled graveyard, blink to advance ghouls (red spheres for now), press 1–5 to cast spells. No sensors, no atmosphere yet — just the game loop working.

### `src/game/stateMachine.ts`
Pure state, no Three.js. Input: GameEvents. Output: immutable GameState snapshots.

```
GameState {
  phase: 'TITLE' | 'CALIBRATION' | 'PLAY' | 'BOSS' | 'WIN' | 'DEFEAT'
  eyeState: 'OPEN' | 'CLOSED' | 'GRAVE_SIGHT'
  headYaw: number          // radians, clamped ±1.134
  fearLevel: number        // 0–100, strictly bounded
  lanternFuel: number      // 0–100
  wardsSealed: number      // 0–5
  isAlive: boolean
  ghouls: GhoulState[]
  spellCooldownUntil: number
  bossTimer: number | null // ms remaining during staring contest
  bossBlinkCount: number   // 0, 1, or 2 (2 = defeat)
}
```

Handles all event-to-state transitions. Testable with Vitest headlessly without a browser.

### `src/game/ghoulAI.ts`
Three archetypes, each a pure function of `(GhoulState, GameEvent, GameState) => GhoulState`:

**WeepingStone:**
- Frozen while `eyeState === 'OPEN'` AND ghoul is inside ±40° of `headYaw`
- On `BLINK`: advances by `GHOUL_BLINK_STEP_BASE + fearScale` metres
- On `LONG_CLOSE` active: creeps at `GHOUL_LONG_CLOSE_CREEP_SPEED` m/s
- Weak to `BEGONE` (instant remove)
- Can be sigil-bearer — stunnable by `IGNITE`, sealable with `REST` within 3s window

**WhisperHound:**
- Gaze cone does nothing — always active
- On `SPELL_SPOKEN`: advances by whisper amount (small) or shout amount (large)
- On `VOLUME` isShouting: fast surge
- Activates if `fearLevel > 75` even with no voice
- Weak to `SILENCE` (suppressed 8 seconds)

**HollowDecoy:**
- Looks like WeepingStone — same movement rules
- `BEGONE` wastes the spell (decoy vanishes, 1.5s cooldown burned, no banish)
- Has no sigil — cannot be REST'd
- In Grave Sight: no crimson outline (true ghouls have one)

Defeat condition: any ghoul reaches `distance <= ZONE_SAFE_RADIUS (2m)`.

### `src/game/fearSystem.ts`
Pure function, no side effects. Returns updated `fearLevel` clamped to [0, 100].

Raises on:
- `BLINK` events when a ghoul is within 6m: +3
- `BLINK` events in rapid succession (< 400ms apart): +2 extra
- `VOLUME.isShouting`: +15
- Any ghoul within 3m: +1/sec passive
- `LONG_CLOSE` active: no change (anxiety from blindness, not escalation)

Lowers on:
- Steady open eyes, no blink for 3+ seconds: −3/sec
- `SPELL_SPOKEN silence`: −25 immediate
- No ghouls within 8m: −1/sec extra

### `src/render/graveyardScene.ts`
The Three.js scene. Receives state snapshots from the game loop and renders them.

- `WebGLRenderer` attached to `#canvas-container`, `antialias: false` (fog hides it anyway)
- `PerspectiveCamera(75, aspect, 0.1, 50)`
- `THREE.FogExp2(0x05070a, 0.08)` — dense, dark exponential fog
- `PointLight` at player origin: color `#ff9d42`, intensity with per-frame noise jitter (±0.15 around base) — the lantern flickers
- Tombstones as `InstancedMesh` (~30 instances of `BoxGeometry`) placed randomly in the mid-ground
- Iron fence ring at 12m: `CylinderGeometry` segments, dark grey
- Central crypt as `BoxGeometry` north at ~18m — just visible through fog
- Ghouls as `SphereGeometry` with emissive `#6ee7b7` for now (replaced with actual shapes in Stage 2)
- Camera yaw driven by `headYaw` — smooth lerp each frame
- `requestAnimationFrame` game loop with `THREE.Clock` for delta time

**Stage 1 verification:** Space → red spheres jump closer. A/D → camera turns. Press 1 → nearest sphere disappears. 60 FPS in browser.

---

## Stage 2 — Atmosphere, Horror Visuals, Audio & HUD

**Goal:** This is where the game becomes genuinely scary. Every visual and audio layer gets added here.

### `src/render/postprocessing.ts`
Using `postprocessing` library — no custom shaders written by hand.

- `EffectComposer` wrapping the renderer
- `RenderPass` as base pass
- `BloomEffect` — ghoul eyes glow, lantern embers bloom into the fog
- `VignetteEffect` — intensity driven by `fearLevel` (soft at 0, crushing at 100)
- `NoiseEffect` — `opacity: 0.08` base, spikes to 0.25 during boss
- `ChromaticAberrationEffect` — reserved for boss, scales with `bossTimer` countdown

Grave Sight mode (triggered by `LONG_CLOSE active: true`):
- Background shifts to `#1e1b4b`
- True ghouls: add a `SelectiveBloom` or emissive override to render crimson `#f43f5e` outlines
- Decoys: no outline — invisible as threats
- Ward sigils: pulse bright on the ground (sprite objects, normally invisible, become visible)
- Whisper-Hounds: glow sickly yellow

The post-processing pipeline is the single biggest visual impact item in the whole game — this is where the horror lives.

### `src/audio/audioEngine.ts`
Using `THREE.PositionalAudio` + native `Web Audio API`. All audio assets must be CC0 from Freesound, logged in `public/assets/CREDITS.md`.

- `THREE.AudioListener` attached to camera
- **Ambient bed:** looping wind through bare branches + distant iron creak (continuous, low volume)
- **Blink SFX:** stone-scrape + muffled footstep on every `BLINK` — reinforces that something moved while you were blind
- **Spatial whispers:** `PannerNode` panning left/right based on `HEAD_YAW` — warns about flanking ghouls
- **Heartbeat:** loop, volume and playback rate driven by `fearLevel` (barely audible at 0, thundering at 100)
- **Spell chimes:** 5 short distinct tones, one per spell
- **Grave Sight audio:** muffled, reverbed, as if hearing through stone

### `src/ui/hud.ts`
Pure HTML + CSS variables. No frameworks.

- **Eye indicator** (top-center): SVG icon — open eye, closed eye, spectral eye for Grave Sight
- **Fear meter** (top-right): vertical bar, fills red. Pulses with heartbeat at high fear
- **Spell caption** (bottom-center): flashes spell name + color on cast, fades out in 1.5s
- **Ward counter** (top-left): 5 rune symbols `⬡⬡⬡⬡⬡` — each one fills/seals with an animation
- **Boss timer** (center screen, only during boss): spectral countdown ring

---

## Stage 3 — Boss Fight, Calibration Screen & Menus

**Goal:** Full playthrough is possible from title screen to win/defeat.

### `src/game/bossFight.ts`
Triggers when `wardsSealed === 5`. Transitions state to `BOSS` phase.

- 12-second countdown (`BOSS_STARE_DURATION_MS = 12000`)
- `BLINK` during countdown:
  - First blink: `bossBlinkCount = 1`. Warden surges to close distance. ChromaticAberration max. NoiseEffect spikes. Timer keeps running.
  - Second blink: `bossBlinkCount = 2`. Phase → `DEFEAT`.
- Countdown reaches 0 with `bossBlinkCount < 2`: Phase → `WIN`
- During the 8 seconds: ChromaticAberration intensity ramps from 0 to max. NoiseEffect spikes on each second tick. Spatial whispers pan erratically. The Warden's mesh subtly pulses (scale oscillation — illusion of lunging).

### `src/ui/calibrationScreen.ts`
Not a UI screen — it's an atmospheric transition:

- Plays during the 5-second atmospheric intro narration (the hidden calibration window)
- Listens for `CALIBRATION_DONE` → emits internal signal to stateMachine to begin PLAY
- Listens for `SENSOR_LOST` before calibration completes → shows single gothic text line, then proceeds with keyboard fallback

### `src/ui/menus.ts`
- Title screen: fog background, "BEGIN VIGIL" text, double-blink or Enter to start
- Win screen: dawn light flooding in, the Warden shattering to embers
- Defeat screen: darkness closes in, single pair of eyes in the black

---

## Stage 4 — Property-Based Tests

**Goal:** Prove the state machine invariants hold under any sequence of inputs.

### `tests/ghoulAI.test.ts`
```typescript
// Ghouls in gaze cone never advance during OPEN eye state
fc.assert(fc.property(
  arbitraryGameState({ eyeState: 'OPEN' }),
  arbitraryBlinkEvent(),
  (state, blink) => {
    const next = applyEvent(state, blink);
    const inCone = next.ghouls.filter(g => isInGazeCone(g, state.headYaw));
    return inCone.every(g => g.distance >= state.ghouls.find(og => og.id === g.id)!.distance);
  }
));
```

### `tests/fearSystem.test.ts`
```typescript
// fearLevel always stays in [0, 100] regardless of event sequence
fc.assert(fc.property(
  fc.array(arbitraryGameEvent(), { minLength: 0, maxLength: 200 }),
  (events) => {
    const final = events.reduce(applyEvent, initialState());
    return final.fearLevel >= 0 && final.fearLevel <= 100;
  }
));
```

### `tests/stateMachine.test.ts`
- Phase transitions are one-way: DEFEAT and WIN never go back to PLAY
- `DOUBLE_BLINK` during PLAY phase never double-advances ghouls (suppressed)
- 5 `REST` casts on sigil-bearers always transitions to BOSS phase
- Spell cooldown: a second spell within 1.5s is ignored

---

## Stage 5 — Polish, Deploy & Submit

- Cross-laptop test (different webcam, different lighting)
- Deploy to Vercel or GitHub Pages (zero backend, static build)
- Record demo: face-mesh overlay, eye indicator on screen, spell captions, slow-mo blink moments, 30s "how it works" segment. Under 3 minutes.
- Devpost write-up assembled from `docs/KIRO_LOG.md`
- Submit evening of Dec 4

---

## Cut List (priority order if time runs short)

| # | Cut | What survives |
|---|-----|--------------|
| 1 | Urdu voice mode | English spells only |
| 2 | HEAD_YAW camera rotation | Fixed forward view — simpler |
| 3 | Dynamic fear scaling | Fixed ghoul step distance |
| 4 | Offline Vosk | Web Speech API fallback |
| 5 | 3D ghoul models | Primitive shapes in heavy fog — still scary with good lighting |

After all 5 cuts: graveyard, blink-moved ghouls, spells, staring-contest boss. Core game intact.

---

## File Checklist

```
Stage 1
  src/game/stateMachine.ts       ○
  src/game/ghoulAI.ts            ○
  src/game/fearSystem.ts         ○
  src/render/graveyardScene.ts   ○

Stage 2
  src/render/postprocessing.ts   ○
  src/audio/audioEngine.ts       ○
  src/ui/hud.ts                  ○

Stage 3
  src/game/bossFight.ts          ○
  src/ui/calibrationScreen.ts    ○
  src/ui/menus.ts                ○

Stage 4
  tests/ghoulAI.test.ts          ○
  tests/fearSystem.test.ts       ○
  tests/stateMachine.test.ts     ○

Stage 5
  Deploy + video + Devpost        ○
```
