# Requirements Document

## Introduction

An in-game guide, opened from the title screen, so a new player understands Dead Man's Gaze without reading anything outside the game. Every rule in it comes from the current code. Samia's rewritten docs (README, `project_brief.md`, `complete_gameplay_loop_mechanics.md`, `actions_event_mappings.md`, the PRD) were read too. Where they disagree with the code, the code wins, and the disagreement is listed below.

### The game as implemented (read from the code before this spec was written)

**Flow** (`src/game/stateMachine.ts`, `src/ui/titleScreen.ts`, `src/main.ts`)
- TITLE: the title sits over the closed gate. **Any key or click** begins. It unlocks audio, starts the camera and mic (`startSenses()`), and opens the gate. After the gate slams, CALIBRATION runs ("keep your eyes open… now blink slowly, three times"). With no camera, the screen says "Your senses fail you. You must rely on instinct." and play continues on the keyboard.
- PLAY: free roam. You start in The Old Rows and walk one winding way north through six zones (`world.ts`): The Old Rows, The Broken Chapel, The Devil's Roulette, The Dead Wood, The Crypt Yards, The Altar.
- TRAPPED: coming within `ALTAR_TRIGGER_RADIUS` (10 m) of the altar takes your body. It walks you to the stone over `TRAP_MS` (6.5 s), and everything else in the graveyard disappears.
- BOSS: a giant stalker rises (`BOSS_RISE_MS`, 4.5 s). Blinks are forgiven and spells do nothing while it rises. Then:
  - while it is in your gaze with eyes open, it is frozen and the **dawn meter** fills. You need `BOSS_HOLD_MS` (15 s) of gaze in total;
  - when you look away or close your eyes, it circles toward your back and closes in at 1.15 m/s;
  - every blink, it lunges 2.4 m;
  - at ⅓ and ⅔ of the meter it shrieks and two crawlers rise behind you;
  - IGNITE stuns it and pushes it back 4 m, and BEGONE pushes it back 2.5 m if it is in your gaze;
  - your feet are held: you can only turn (A/D) and glance with your head.
- WIN: the meter fills and dawn breaks. DEFEAT: a killer reaches you (`CATCH_RADIUS`, 1.3 m), or the boss does (2.4 m).
- On an end screen, a double blink or Enter restarts at your post once `RESTART_DELAY_MS` (2.5 s) has passed.

**Eyes** (`blinkReducer.ts`, `stateMachine.ts`, `ghoulAI.ts`, `constants.ts`)
- **Gaze** = body heading + head turn. A creature is "held" when it is within ±40° (`GAZE_CONE_HALF_ANGLE_RAD`) of your gaze, within 30 m (`GAZE_RANGE`), and your eyes are open.
- **Blink** (eyes closed 60–2000 ms): every awake creature makes its blink move, and fear rises 2, or 4 for blinks less than 400 ms apart. In the boss fight it lunges.
- **Long close / Grave Sight** (eyes closed 2 s or more, `LONG_CLOSE_THRESHOLD_MS`): the world turns indigo and desaturated, true threats are outlined in crimson, and decoys vanish. You are blind, so nothing is held. Stones and decoys creep faster (0.7 m/s), crawlers rush, hounds prowl, and fear stops draining.
- **Double blink** (two blinks within 500 ms): restarts from an end screen. In play it counts as a blink.
- **Head turn**: glance up to ±65° (`HEAD_YAW_MAX_RAD`) on top of your body heading. The keyboard has no glance. A/D turn the body.

**Movement** (`src/ui/movementKeys.ts`, `src/game/player.ts`): ↑/↓ walk forward/back (2.4 m/s, 60% speed backwards), ←/→ step sideways (75% speed), A/D turn (1.9 rad/s). You slide along graves, trees and walls.

**Voice** (`spells.ts`, `stateMachine.ts`, `voiceController.ts`, HUD)
- Spells have a 1.5 s cooldown (`SPELL_COOLDOWN_MS`). A spell that does nothing shows a grey reason on the HUD: cooldown, no fuel, or nothing to target.
  - **begone**: the nearest creature in your gaze (within 15 m) is hurled back 8 m and dazed for 1.5 s. The Wailing Ghost is sent back to her grave and a Hollow Decoy dissolves.
  - **ignite**: costs 30 lantern fuel and stuns everything within 12 m for 3 s.
  - **silence**: fear −25, and Whisper-Hounds are deaf for 8 s.
  - **reveal**: outlines every true threat for 3 s (decoys stay unlit).
  - **rest**: lays a **stunned** creature in your gaze to rest for good.
- **Whisper vs shout**: casting loudly (mic RMS above `SHOUT_RMS_THRESHOLD`, or Shift on the keyboard) adds +15 fear. Whisper-Hounds hear every spell: a whisper draws them 1.5 m and a shout 5 m, and a shout wakes hounds from twice as far away. Starting to shout at any moment does the same. **A shout does not make a spell stronger.**
- **HUD**: heard words appear as a faint lowercase whisper near the bottom centre, tinted in the spell's colour when one is recognised. The spell name and outcome appear in the larger caption. The faint list of spell words sits bottom-right.

**Creatures** (`ghoulAI.ts`, `stateMachine.ts`). All of them sleep where they were buried until you come near.
- **Weeping Stone** (kills): it steps toward you on every blink, 1.2 m when calm and up to 2.5 m when terrified, even while you watch it. It is frozen while held and creeps when you look away.
- **Crawler** (kills): it rushes you at 2.6 m/s, faster than you walk, whenever it is not held, and lunges 3 m on a blink.
- **Whisper-Hound** (kills): blind to your gaze, it hunts by sound. It prowls when your eyes are shut or your fear is above 75. SILENCE stops it.
- **Wailing Ghost** (cannot kill): on each blink she reappears 3.2 m closer, right in front of you. Her touch adds +35 fear and sends her back to her grave for 9 s.
- **Hollow Decoy** (cannot kill): it looks and moves like a Weeping Stone, with flickering eyes. Grave Sight hides it and REVEAL leaves it unlit. When it reaches you it shrieks (+25 fear) and dissolves.
- **Fear** (0–100) drains slowly. It makes stones step further, and above 75 it sets hounds prowling. Being within 5 m of a killer adds 8 fear per second.

**Lantern**: 100 fuel, regenerating 4 per second. Only IGNITE uses it.

**Keyboard fallback** (`keyboardFallback.ts`, `movementKeys.ts`)
- Space blinks. Holding C for 2 s starts Grave Sight, and releasing it ends Grave Sight. Enter double-blinks.
- 1–5 cast `Object.keys(SPELLS)[n − 1]`. Shift + 1–5 shouts.
- ↑ ↓ ← → move and A/D turn.
- No key emits a head turn. H and Esc are unbound today.

**Privacy**: the README's Privacy section, verbatim.

### Where the docs and the code disagree (the code wins)

| Doc says | Code does | Guide says |
|---|---|---|
| README and actions doc: "Shout a spell (stronger, but everything hears)" | A loud cast adds +15 fear and makes hounds lunge 5 m. The spell's effect is unchanged. | Shouting only adds fear and draws hounds. |
| `spells.ts` REST effect: "Seals an active cursed ward…" | `castRest` removes a stunned creature in your gaze. There are no wards. | Text taken from the code |
| `spells.ts` IGNITE effect: "Flares the lantern for 4s, stunning shadow-stalkers" | It stuns every creature within 12 m for 3 s (`IGNITE_STUN_MS`) and costs 30 fuel. | Text taken from the code |
| `spells.ts` BEGONE effect: "Banishes the nearest ghoul" | It pushes the target back 8 m and dazes it. The ghost goes home and a decoy dissolves. | Text taken from the code |
| actions doc, Double blink: "Restart from an end screen" | It also counts as a blink in play. | Both |

The spell-effect strings in `src/config/spells.ts`, a shared contract, should be updated by both teammates. Until then the guide does not use them for the five known spells.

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
