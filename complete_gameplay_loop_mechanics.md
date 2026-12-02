# Complete Gameplay Design & Loop

_Current design: free-roam exploration (Stage 3b, December 2026). This replaces the original "stand in the lantern circle and seal five wards" design; see the change log at the end._

---

## 1. Session flow

### Title
The title appears over the closed gate of Hollow Creek, with fog drifting and a bell in the distance. Any key (or click) begins. This first gesture is also when the browser asks for the camera and microphone.

### The gate
The gate creaks open by itself. The camera walks you through it. Behind you, the gate slams shut.

### Calibration (inside the story)
You stand at your post just inside the gate while whispers guide a short calibration:

> *"The gate is sealed."* → *"Keep your eyes open…"* → *"Now blink, slowly, three times."* → *"They are already watching."*

The Senses lane measures your open-eye baseline and your blinks, then sends `CALIBRATION_DONE` with your personal thresholds. If the camera or microphone is denied or missing, the game says *"Your senses fail you"* and you continue on the keyboard.

### Play: the walk to the altar
You are free to move. One winding way leads north through six parts of the graveyard, about 210 m deep. Creatures sleep where they were buried and wake when you come near. Your inner voice comments in subtitles: on entering each zone, on meeting each creature for the first time, and when something goes wrong.

### The trap and the boss
Reaching the altar springs the trap (`TRAPPED`, 6.5 s): your body walks itself to the stone, and 16 slabs rise to seal the clearing. Then the boss rises (`BOSS`), and you must hold it in your gaze until dawn.

### End
* **WIN:** dawn breaks and the boss burns away.
* **DEFEAT:** something reaches you, either in the graveyard (*"The flame goes out in the Dead Wood"*) or at the altar (*"It takes you at the altar"*).

After 2.5 s, double-blink (or press `Enter`) to keep the vigil again. You return to your post just inside the gate, and every creature is asleep again.

---

## 2. The world

| Zone | Where | What lives there |
|---|---|---|
| **The Old Rows** | The fenced ring just inside the gate (radius 23 m) | Weeping Stones |
| **The Broken Chapel** | North of the ring, ~(0, −46) | Crawlers, the Watcher |
| **The Devil's Roulette** | West side, ~(−30, −86) | Whisper-Hounds |
| **The Dead Wood** | ~(−4, −128) | The Wailing Ghost, Crawlers |
| **The Crypt Yards** | ~(17, −168) | Weeping Stones, Hollow Decoys |
| **The Altar** | (0, −212), deep in the north | The giant stalker |

The walkable area is the ring plus a 15 m half-width corridor along the path. Graves, trees, statues, walls and the fence are solid: you slide along them rather than walking through them.

---

## 3. Movement and the gaze

* **Walk** at 2.4 m/s. Walking backward is 60% speed and stepping sideways is 75%. Turning is 1.9 rad/s.
* **Gaze** = your body heading plus your head yaw (±65°). Anything within **±40°** of your gaze and within 30 m, while your eyes are open, is *watched*.
* **Blink** (`BLINK`): every awake creature gets its blink move, even the ones you are watching.
* **Grave Sight** (`LONG_CLOSE`, eyes shut for 2 s or longer): you see through your eyelids. True creatures are outlined in crimson and decoys disappear. You are blind, though, and everything that creeps creeps faster.

---

## 4. The creatures

| Creature | Wakes within | Behaviour | Answer |
|---|---|---|---|
| **Weeping Stone** | 16 m | One step toward you per blink (1.2 m at calm, up to 2.5 m at full fear). Creeps at 0.35 m/s when out of your gaze and 0.7 m/s while you are blind. Frozen while watched. | Keep it in your gaze. BEGONE, or IGNITE then REST. |
| **Crawler** | 20 m | Rushes at 2.6 m/s, faster than you walk, whenever it is **not** in your gaze. Lunges 3 m on a blink. | Turn and face it. IGNITE stuns it. |
| **Whisper-Hound** | 24 m | Blind to your gaze. Every spoken spell draws it 1.5 m, and a shout draws it 5 m. Prowls at 0.9 m/s while you are blind or above 75 fear. | SILENCE (8 s). Speak less. |
| **Wailing Ghost** | 14 m | Each blink she appears 3.2 m closer, right in front of you. Her touch (1.6 m) cannot kill, but adds +35 fear. Then she goes home and rests for 9 s. | BEGONE sends her home. |
| **Hollow Decoy** | 16 m | Moves like a Weeping Stone, with a flicker in its eyes. When it reaches you it shrieks (+25 fear) and dissolves. It cannot kill. | Grave Sight or REVEAL exposes it. BEGONE dissolves it. |

Anything that can kill (every creature except the ghost and the decoys) **catches you within 1.3 m**, and that is defeat.

---

## 5. Spells: for survival only

Speak the word, or press `1`–`5`. Hold `Shift` to shout. There is a 1.5 s cooldown; a spell cast during it fizzles, and the HUD says why.

| Spell | Effect |
|---|---|
| **BEGONE** (1) | The nearest creature in your gaze (within 15 m) is pushed back 8 m. A decoy dissolves and the ghost is sent home. |
| **IGNITE** (2) | The lantern flares. Every creature within 12 m is stunned for 3 s. Costs 30 fuel (fuel regenerates 4/s). |
| **SILENCE** (3) | Fear −25. Whisper-Hounds are silenced for 8 s. |
| **REVEAL** (4) | Every creature is outlined for 3 s. |
| **REST** (5) | Puts a **stunned** creature in your gaze to rest for good. |

**Whisper or shout.** A whispered spell still draws the hounds a little. A shouted spell (or simply raising your voice, which is edge-triggered on the mic) spikes fear by +15 and brings every hound in earshot running.

---

## 6. Fear (0–100)

* **Rises:** blinking (+2, more if you blink rapidly), shouting (+15), a killer within 5 m (+8/s), the ghost's touch (+35), a decoy's shriek (+25).
* **Falls:** 3/s while calm; SILENCE (−25).
* **Effects:** the vignette closes in, the heartbeat speeds up, film grain rises, blink steps grow longer, and above 75 the hounds prowl on their own.

---

## 7. The boss: the thing beneath the altar

1. **Trapped (6.5 s).** Your body walks to the altar and turns to face it. The slabs rise. You cannot move.
2. **It rises (4.5 s).** A giant stalker climbs 7 m up out of the ground behind the altar. Blinks are forgiven while it rises, and spells do nothing.
3. **The fight.** It starts 11 m away.
   * **While you hold it in your gaze** (eyes open), it is frozen and the **dawn meter** fills. You need **15 s** of gaze in total.
   * **Look away or close your eyes** and it circles toward your back (0.55 rad/s) and closes in at 1.15 m/s.
   * **Every blink** it lunges 2.4 m.
   * **IGNITE** pushes it back 4 m and stuns it for 3 s. **BEGONE** pushes it back 2.5 m.
   * At **one third** and **two thirds** of the meter it shrieks and calls crawlers up out of the ground.
   * It reaches you (within 2.4 m): **DEFEAT**. The meter fills: **WIN**, at dawn.

---

## 8. Subtitles: the inner monologue

Short lines in the player's own voice, shown at the bottom of the screen, for example:
* entering each zone;
* the first time each creature wakes;
* the first blink that moves something;
* the ghost close or touching you;
* a decoy dissolving;
* panic, Grave Sight, and running out of fuel;
* the trap (*"What— I can't stop. My legs are moving on their own!"*);
* the boss rising, its rule, its summons, and the boss getting close.

---

## 9. Coming next (planned, not built yet)

* More, unique monsters and ghosts, from new models already being added (`howler`, `mourner`, `pocong`, `shade`, `brute`). This includes a creature that attacks from a distance.
* **Run** (`Shift` + move), with stamina, and running makes noise.
* A subtitle as the gate opens, explaining how the graveyard pulls you in.
* A creepier metal gate sound.

---

## Change log

| Original design | Now | Why |
|---|---|---|
| Rooted in a lantern circle; ghouls advance on you | Free movement through a large graveyard | Exploration and dread build better than a fixed arena |
| Seal 5 wards with REVEAL → IGNITE → REST | Reach the hidden altar | Wards were hard to teach; a destination is clear |
| Spells seal wards | Spells are for survival only | Keeps the voice as a defence, not a chore |
| Ghouls only jump on a blink | Each creature has its own rule (crawlers move continuously, the ghost appears, hounds hear) | "More than staring": each zone needs a different answer |
| Warden staring contest (12 s, 2 grace blinks) | Trap at the altar, then a giant stalker held in your gaze for 15 s; blinks make it lunge | A fight you can lose slowly is scarier than a pass/fail timer |
| `A`/`D` and arrows turned the head | Arrows move, `A`/`D` turn the body; the webcam turns the head | Movement needs the keys |
