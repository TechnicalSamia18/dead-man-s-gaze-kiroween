# Requirements Document

## Introduction

An in-game guide, opened from the title screen, so a new player understands Dead Man's Gaze without reading anything outside the game. Every rule in it comes from the current code. Samia's rewritten docs (README, `project_brief.md`, `complete_gameplay_loop_mechanics.md`, `actions_event_mappings.md`, the PRD) were read too. Where they disagree with the code, the code wins, and the disagreement is listed below.

> **The guide follows the code, not the docs.** Every rule below was read from the source. The tests tie the guide's numbers, creature lists, spell effects and keys to the code: they import the constants and drive the real state machine and key listeners. When a design doc and the code disagree, the guide says what the code does, and the mismatch is listed here for the team.
>
> **Revised 2 Dec 2026** after Samia's update `49c3c39` (five gem guardians, wanderer ambushes, sealed altar, no-blink boss, running). The guide now has 8 sections, with "The guardians" added.

### The game as implemented (read from the code)

**Flow** (`stateMachine.ts`, `bossFight.ts`, `titleScreen.ts`, `main.ts`)
- **TITLE:** the title sits over the closed gate. **Enter** or a click begins: it unlocks audio, starts the camera and mic, and opens the gate. **H** or the "how to play" button opens this guide instead. Calibration follows ("keep your eyes open… now blink slowly, three times"). With no camera, play continues on the keyboard.
- **PLAY:** free roam north through six zones (`ZONES`): The Old Rows, The Broken Chapel, The Devil's Roulette, The Dead Wood, The Crypt Yards, The Altar.
- **The altar is sealed** (`blockedBySeal`) until you carry `GEMS_TO_OPEN_ALTAR` (5) gemstones. Walking into the seal triggers an inner-voice line saying how many you have.
- **TRAPPED:** once the altar is open, coming within `ALTAR_TRIGGER_RADIUS` (10 m) takes your body. It walks you to the stone (`TRAP_MS`, 6.5 s).
- **BOSS:** a giant stalker rises (`BOSS_RISE_MS`, 4.5 s; blinks forgiven, spells do nothing). Then:
  - your feet are held, and you can only turn and glance;
  - while it is held in your gaze it is frozen and the dawn meter fills (`BOSS_HOLD_MS`, 15 s in total);
  - look away or close your eyes and it circles behind you and closes in;
  - **do not blink:** the first blink breaks your ward and it is suddenly close (`BOSS_BLINKS_ALLOWED` = 1), and the next blink kills you;
  - at ⅓ and ⅔ of the meter (`SUMMON_AT`) it calls two crawlers behind you;
  - IGNITE stuns it and pushes it back 4 m; BEGONE pushes it back 2.5 m if it is in your gaze;
  - **BOUND:** a full meter binds it at dawn. Say REST within `BOSS_BIND_MS` (7 s) to win. Wait too long and it tears free, and the meter falls back.
- **DEFEAT:** a killer reaches you (`CATCH_RADIUS`), or the boss does. On an end screen, a double blink or Enter restarts once `RESTART_DELAY_MS` has passed.

**Gemstones and the guardians** (`gems.ts`, `world.ts` `SPAWNS`, `ghoulAI.ts`)

| Guardian | Waits in | Gem colour | Kills | Notes |
|---|---|---|---|---|
| Shade | The Broken Chapel | `#4f9fd6` | yes | Unseen; drifts toward you whether watched or not, until REVEAL shows it (`SHADE_EXPOSED_MS`, 6 s) |
| Mourner | The Devil's Roulette | `#a9d6f5` | no | Keeps her distance; hurls wails while you look away (fear `WAIL_FEAR`, fuel `WAIL_FUEL`); SILENCE stops her voice |
| Howler | The Dead Wood | `#5fdc8c` | yes | Rushes you when unwatched, lunges on blinks, howls to wake things near |
| Pocong | The Crypt Yards | `#e8e6f2` | yes | Hops on blinks and while you look away; BEGONE cannot move it (fizzle `UNMOVED`) |
| Brute | between the Crypt Yards and the altar (outside every zone, so the guide says "On the way") | `#e0234e` | yes | Ignores your gaze; takes `BRUTE_WOUNDS` (2) RESTs |

- To win a gem: stun the guardian (IGNITE), then REST it while it is in your gaze. Its gem drops where it fell, and walking within `GEM_PICKUP_RADIUS` takes it.

**Wanderers** (`ambush.ts`): only the guardians are placed in the graveyard. Weeping Stones, Crawlers, Whisper-Hounds, the Wailing Ghost and Hollow Decoys (`WANDERERS`) appear as you walk:
- out of sight and already awake;
- never in The Old Rows or near the altar;
- at most `AMBUSH_MAX_ALIVE` (2) at a time, and never the same kind twice in a row;
- one you leave `WANDERER_LOSE_DISTANCE` (45 m) behind loses you;
- they carry no gemstone.

Their behaviour is unchanged from before:
- Weeping Stones step closer on every blink, 1.2–2.5 m with fear;
- Crawlers rush you when unwatched;
- Whisper-Hounds hunt by sound and prowl above fear 75;
- the ghost reappears closer on blinks (+35 fear, can't kill);
- a decoy shrieks on contact (+25 fear, can't kill).

**Eyes:**
- **Gaze:** heading plus head turn, ±40°, 30 m, eyes open.
- **Blink:** creatures make their blink moves, and fear rises.
- **Grave Sight (2 s):** true threats glow crimson and decoys vanish, but you are blind.
- **Double blink (500 ms):** restarts from an end screen, and counts as a blink in play.
- **Head turn:** up to ±65°. Positive `HEAD_YAW` means you turned your head to your right.

**Movement** (`movementKeys.ts`, `player.ts`):
- ↑/↓ walk (2.4 m/s), ←/→ step sideways, A/D turn.
- **Shift alone runs** while you walk forward (`RUN_FACTOR`, ×1.75). Breath lasts `STAMINA_MAX / STAMINA_DRAIN_PER_S` (about 4.5 s). Run it out and you are winded until it refills to `STAMINA_RECOVER_AT`. Running feet reach the hounds every `RUN_NOISE_MS`.

**Voice:**
- **BEGONE** pushes back 8 m; the ghost goes home, a decoy dissolves, and the Pocong can't be moved.
- **IGNITE** stuns everything within 12 m for 3 s, burns away nearby wails, and costs 30 fuel.
- **SILENCE:** fear −25, and the Whisper-Hounds and the Mourner fall silent for 8 s.
- **REVEAL** outlines true threats for 3 s and shows the Shade for 6 s.
- **REST** lays a stunned creature in your gaze to rest. At the altar it finishes the bound boss.
- **Cooldown:** 1.5 s, with grey fizzle reasons (cooldown, no fuel, no target, unmoved).
- **Shouting:** **Shift + 1–5 shouts** that spell, as does a loud voice. It adds +15 fear and draws the hounds, and it does not strengthen the spell.

**Fear and the lantern:**
- Fear (0–100) makes stones step further, and above 75 hounds prowl.
- The screen's edges redden as danger closes in (`dangerLevel`).
- The lantern holds 100 fuel and refills 4 a second. IGNITE burns 30, and a Mourner's wail takes 20.

**Keyboard** (`keyboardFallback.ts`, `movementKeys.ts`):
- Space blinks, hold C for Grave Sight, Enter double-blinks (and starts at the title).
- 1–5 cast `Object.keys(SPELLS)[n − 1]`, and Shift + 1–5 shouts.
- Shift alone runs; ↑ ↓ ← → move and A/D turn.
- H and Esc are free for the guide.

**Privacy:** the README's Privacy section, verbatim.

### Where the docs and the code disagree (the code wins)

| Doc says | Code does | Guide says |
|---|---|---|
| README and actions doc: "Shout a spell (stronger, but everything hears)" | A shout adds +15 fear and makes hounds lunge 5 m. The spell's effect is unchanged. | Shouting only adds fear and draws hounds |
| `spells.ts` REST effect: "Seals an active cursed ward…" | `castRest` removes a stunned creature (a guardian drops its gem), and finishes the bound boss | Text from the code |
| `spells.ts` IGNITE effect: "Flares the lantern for 4s, stunning shadow-stalkers" | It stuns everything within 12 m for 3 s, burns nearby wails, and costs 30 fuel | Text from the code |
| `spells.ts` BEGONE effect: "Banishes the nearest ghoul" | It pushes the target back 8 m and dazes it; the ghost goes home, a decoy dissolves, and it can't move the Pocong | Text from the code |
| actions doc, Double blink: "Restart from an end screen" | It also counts as a blink in play | Both |

### Lanes

You asked for `src/ui/howToPlay.ts`, so the new files live in the World-lane folder `src/ui/`. They are **new files only**. The single change to an existing World-lane file is `src/ui/titleScreen.ts`, in the final flagged task. `src/game/`, `src/render/`, `src/audio/`, `src/input/events.ts`, `src/config/spells.ts` and `src/config/constants.ts` are not edited.

---

## Glossary

| Term | Meaning |
|---|---|
| **Guide** | The how-to-play overlay (`src/ui/howToPlay.ts`) |
| **Guide_Content** | The pure module `src/ui/howToPlayContent.ts` that turns spells, keys and constants into sections |
| **Section** | One page of the guide: `{ id, title, lines }` |
| **Fallback binding** | A key that `keyboardFallback.ts` or `movementKeys.ts` reacts to |
| **Gaze / held** | As defined in the introduction (±40°, 30 m, eyes open) |

---

## Requirements

### REQ-01 Content from the code

**User story:** As a player, I want the guide to match how the game really works.

1. Guide_Content shall build every section from imported values: `SPELLS`, `src/config/constants.ts`, and exported tuning values from `src/game/` (for example `BEGONE_PUSH`, `IGNITE_RADIUS`, `IGNITE_STUN_MS`, `SILENCE_DURATION_MS`, `BOSS_HOLD_MS`, `WAKE_RADIUS`). No number that exists in code shall be typed into the text.
2. Guide_Content shall be pure: no DOM, no `eventBus`, no Three.js, and no side effects on import.
3. Numbers shall be shown in player units: whole seconds, metres and degrees, rounded the same way in one helper.

### REQ-02 Goal, winning and losing

1. A section shall say:
   - the goal: walk north through the graveyard to the altar and survive until dawn;
   - the six zones, in order, read from `ZONES`;
   - the altar trap: your body walks itself to the stone;
   - the boss and the dawn meter: hold it in your gaze for the total from `BOSS_HOLD_MS`, while it lunges on every blink, circles you when unwatched, and calls crawlers at ⅓ and ⅔;
   - how you lose: a killer reaches you, or the boss does;
   - how to play again: double blink or Enter.

### REQ-03 Eyes

1. A section shall explain blink, Grave Sight (long close, with the duration from `LONG_CLOSE_THRESHOLD_MS`), double blink (window from `DOUBLE_BLINK_WINDOW_MS`) and head turn (range from `HEAD_YAW_MAX_RAD`, in degrees), each with what it does in the game now (see the introduction). It shall state the gaze rule: ±40° from `GAZE_CONE_HALF_ANGLE_RAD`, eyes open.
2. It shall say the keyboard cannot glance, and that A/D turn the body instead.

### REQ-04 Movement

1. A section shall list the movement keys and turning exactly as `movementKeys.ts` binds them. It shall also say you can only turn during the boss fight.

### REQ-05 Voice and HUD

1. A section shall list every spell in `SPELLS`, in `key` order, with:
   - its word (`label`, lowercase), in the spell's `color`;
   - its key;
   - its effect: curated text from the code for known spell ids, falling back to `SpellConfig.effect` for any spell id without curated text. A new spell therefore appears with no change to the guide.
2. It shall explain whisper versus shout as implemented. A shout adds fear (`FEAR_SHOUT_SPIKE`) and draws and wakes hounds, and it does **not** strengthen the spell.
3. It shall mention the spell cooldown (`SPELL_COOLDOWN_MS`) and the grey "nothing happened" reasons.
4. It shall describe the whisper captions and the spell list on the HUD.

### REQ-06 Creatures and the lantern

1. A section shall describe each kind: Weeping Stone, Crawler, Whisper-Hound, Wailing Ghost, Hollow Decoy and the boss. For each it gives how it hunts, whether it can kill, and how to deal with it.
2. It shall explain fear: what raises it, that it makes stones step further, and the hound threshold `FEAR_WHISPER_HOUND_THRESHOLD`.
3. It shall explain the lantern: fuel `LANTERN_FUEL_MAX`, IGNITE cost `LANTERN_IGNITE_COST`, regeneration `LANTERN_FUEL_REGEN_PER_SECOND`.

### REQ-07 Keyboard fallback

1. A section shall list a keyboard alternative for every action. It shall include every fallback binding: Space, C (hold), Enter, 1–N for each spell, Shift + digit, ↑ ↓ ← →, A, D. It shall also list H and Esc for the guide.
2. A test shall find the bindings by **behaviour**. It drives the real `initKeyboardFallback()` and `initMovementKeys()` with synthetic key events on a stub `window`, then checks that every key that emits an event or a movement intent appears in the guide. A key added later without a guide entry fails the test.
3. A test shall check that each spell's `key` matches the digit that `keyboardFallback.ts` actually casts it with.
4. A test shall check that H and Escape are not bound by the fallback or the movement keys.

### REQ-08 Privacy

1. A section shall show the README's Privacy section bullets **exactly**: camera processed on-device, telemetry blocked, mic loudness measured locally, speech recognition in Chrome/Edge sent to the browser vendor, keyboard alternative.
2. A test shall read `README.md`, extract the Privacy section bullets (markdown removed), and check that the guide's privacy lines equal them in order.

### REQ-09 Opening and closing

1. The title screen shall show a visible hint: "Press H — how to play". The hint is also a button that opens the guide on click or tap.
2. H shall open the guide on the title screen. Esc or H shall close it.
3. Opening, using or closing the guide shall **not** start the game, the camera or the mic, and shall not unlock audio:
   - while the guide is open, every key and pointer event is handled by the guide and never reaches the title screen, the keyboard fallback or the movement keys;
   - the key and click that open or close it are swallowed too.
4. After closing, the title screen behaves as before: the next key or click begins.
5. The guide is only available on the title screen in this feature. It is not available in play.

### REQ-10 Presentation and accessibility

1. The guide shall use short sections, one screen each, of no more than about 8 short lines, readable at a glance.
2. Navigation:
   - ← / → and PageUp / PageDown move between sections;
   - Home / End jump to the first or last section;
   - Tab moves between the section tabs and the close button, with focus trapped inside the guide;
   - closing returns focus to where it was.
3. The overlay shall be `role="dialog"` with `aria-modal="true"`, labelled by its heading. Sections shall be a tab list (`role="tablist"`, `tab`, `tabpanel`) with `aria-selected`. A polite live region shall announce "Section 2 of 7: Your eyes" on each change.
4. Styling shall follow the horror-tone steering:
   - the palette `#05070a`, `#ff9d42`, `#6ee7b7`, `#1e1b4b`, `#f43f5e`, `#fde68a`;
   - spell words in each spell's own colour;
   - the HUD serif font, with no web fonts loaded;
   - short first-person lines where it helps, and plain instructions otherwise;
   - `prefers-reduced-motion` respected.
5. The overlay sits above the title screen (z-index above 12, the end screens' value) and is appended to `document.body`, outside `#hud`, so the HUD's hidden-phase rule doesn't hide it.

### REQ-11 Section navigation is pure

1. Which section is shown, and what a key does in the guide (`next`, `prev`, `first`, `last`, `close`, `none`), shall be a pure function tested with fast-check. The index always stays in range, `next` then `prev` returns to the same index except at the ends, and Esc and H always close.

### REQ-12 Boundaries and documentation

1. Only new files are added in `src/ui/` and `tests/`, plus the flagged edit to `src/ui/titleScreen.ts`.
2. Docs (`PROGRESS.md`, `HANDOVER.md`, `KIRO_LOG.md`) shall be updated in the last task. That task shall record the proposed `spells.ts` effect-text update for both teammates.
