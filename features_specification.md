# Features Specification

## 1. Blink-Stepped Ghoul AI ("Quantum Stalking")
* **Behavior:** Ghouls remain completely frozen as statues while the player's eyes are open.
* **Trigger:** Every `BLINK` event advances active ghouls along their path toward the player's lantern circle by a calculated step distance.
* **Escalation:** While eyes remain closed during a `LONG_CLOSE`, ghouls advance continuously at a steady creep rate, creating a risk-reward tension between seeing hidden clues and staying safe.

## 2. Grave Sight (`LONG_CLOSE` Mechanic)
* **Activation:** Closing eyes for more than `2000 ms` transitions the screen to an inverted, spectral etheric filter with positional audio cues.
* **Utility:** Reveals invisible spirit sigils, highlights which ghoul is the true physical threat versus a decoy phantom, and uncovers the weak-point spell required to banish nearby entities.
* **Risk:** You cannot see physical ghouls approaching while your eyes are shut.

## 3. Phonetic Voice Spellcasting
Five distinct words chosen for maximum phonetic separation to prevent speech-recognition false positives:
1. **`BEGONE`** — Pushes back and banishes standard approaching ghouls in the player's current gaze cone.
2. **`IGNITE`** — Flares the player's oil lantern, temporarily blinding shadow-stalkers and lighting dark fog.
3. **`SILENCE`** — Suppresses ambient haunting whispers and lowers the player's Fear Meter spike.
4. **`REVEAL`** — Sends out an acoustic pulse that briefly outlines hidden ghouls in the fog without requiring you to close your eyes.
5. **`REST`** — Seals purified graves and anchors spirit ward stones during the final ritual phase.

## 4. Whisper vs. Shout Volume Mechanic
* **Whisper Zone (Safe):** Speaking spells softly (`rms` above noise floor but below shout threshold) casts the spell cleanly without alerting distant entities.
* **Shout Zone (Danger):** Panicking and yelling a spell (`isShouting: true`) casts the spell at wider radius *but* immediately alerts dormant ghouls across the graveyard and spikes the Fear Meter.

## 5. Dynamic Fear Meter
* **Inputs:** Tracks blink frequency (rapid nervous blinking), ghoul proximity, and loud microphone spikes.
* **Effects:** High fear narrows the player's visual field of view (vignette pulse), intensifies heartbeat audio, distorts lantern flicker, and slightly increases ghoul step distance on blinks.

## 6. Climax Boss: The Staring Contest
* **Trigger:** Occurs after surviving the initial waves and sealing the graveyard wards.
* **Mechanic:** The **Warden of the Hollow** manifests inches from the lantern. The player must hold their eyes open (`0` blinks allowed) for **10 to 15 seconds** while the screen warps, chromatic aberration pulses, and binaural whispers try to force a flinch.
* **Outcome:** Holding gaze completes the final banishment; blinking resets/damages the ward and brings the Warden lethal inches closer.

## 7. Hands-Free UI & Keyboard Parity
* **Hands-Free Navigation:** `HEAD_YAW` highlights menu buttons; `DOUBLE_BLINK` confirms selections.
* **Keyboard Fallback:** Full keybindings (`Space` = Blink, `Hold C` = Grave Sight, `1–5` = Cast Spells, `Arrow Left/Right` = Look, `Shift` = Loud Cast) ensure 100% playability without peripherals.