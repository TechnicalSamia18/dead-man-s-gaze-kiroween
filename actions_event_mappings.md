# Actions & Input-to-Game Mappings

Every player action in **Dead Man's Gaze** flows through the unified Event Bus (`src/input/events.ts`). Below is the complete reference mapping physical inputs, keyboard fallbacks, emitted events, and game responses.

## 1. Master Action Matrix

| Player Action | Physical Input (Webcam / Mic) | Keyboard Fallback | Emitted Event | Game World Response |
| :--- | :--- | :--- | :--- | :--- |
| **Quick Blink** | Close eyes for `60 ms – 2000 ms` | Press `Space` | `BLINK` | All active ghouls advance 1 step forward; Fear Meter ticks up slightly if rapid. |
| **Grave Sight** | Hold eyes closed for `> 2000 ms` | Hold `C` | `LONG_CLOSE` | Toggles inverted spectral vision; reveals true vs. decoy ghouls & hidden sigils; ghouls creep slowly forward while blind. |
| **Confirm / Select** | Two blinks within `500 ms` | Press `Enter` | `DOUBLE_BLINK` | Activates highlighted menu button or confirms calibration step. |
| **Look Around** | Turn head left or right | `ArrowLeft` / `ArrowRight` or `A` / `D` | `HEAD_YAW` | Smoothly pans camera yaw (`-65°` to `+65°`) to spot flanking ghouls. |
| **Cast: Begone** | Speak `"begone"` | Press `1` | `SPELL_SPOKEN` (`begone`) | Emits shockwave cone that banishes the closest ghoul in front of you. |
| **Cast: Ignite** | Speak `"ignite"` | Press `2` | `SPELL_SPOKEN` (`ignite`) | Flares lantern brightness for 4s, stunning shadow-stalkers and burning back fog. |
| **Cast: Silence** | Speak `"silence"` | Press `3` | `SPELL_SPOKEN` (`silence`) | Quiets haunting whispers and reduces Fear Meter by 25%. |
| **Cast: Reveal** | Speak `"reveal"` | Press `4` | `SPELL_SPOKEN` (`reveal`) | Sends a sonar pulse through the fog, outlining all nearby ghouls for 3s. |
| **Cast: Rest** | Speak `"rest"` | Press `5` | `SPELL_SPOKEN` (`rest`) | Seals an active grave ward when a ghoul is stunned, advancing win progress. |
| **Whisper vs. Shout** | Mic RMS amplitude (`low` vs. `high`) | Hold `Shift` + `1–5` for Shout | `VOLUME` | Whispering casts safely; Shouting widens spell area *but* alerts distant ghouls and spikes Fear. |

## 2. Blink Hysteresis & Debounce Rules
To prevent accidental double-triggers from eyelash jitter or poor lighting:
* **Under `60 ms`:** Ignored as sensor noise.
* **`60 ms` to `2000 ms`:** Registered as a single `BLINK` upon eye reopening.
* **Two `BLINK`s within `500 ms`:** Emits `DOUBLE_BLINK` (used in menus; suppressed during active combat so double-blinks don't unfairly double-advance ghouls).
* **Over `2000 ms`:** Emits `LONG_CLOSE { active: true }` at the 2-second mark, and `LONG_CLOSE { active: false }` the instant eyes reopen.