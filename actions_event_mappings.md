# Actions & Input-to-Game Mappings

Every sensor action in **Dead Man's Gaze** goes through the event bus (`src/input/events.ts`). Walking does not: the movement keys are read directly each frame by `src/ui/movementKeys.ts` and passed to the game as a movement intent.

## 1. Master action table

| Player action | Webcam / mic | Keyboard | Event | What happens in the game |
| :--- | :--- | :--- | :--- | :--- |
| **Walk forward / back** | — | `↑` / `↓` | *(movement intent)* | Walk at 2.4 m/s. Backward is at 60% speed. You slide along graves, trees and walls. |
| **Step sideways** | — | `←` / `→` | *(movement intent)* | Strafe at 75% speed. |
| **Turn** | — | `A` / `D` | *(movement intent)* | Turn your body at 1.9 rad/s. |
| **Glance** | Turn your head | — | `HEAD_YAW` | Your gaze = body heading + head yaw (±65°). |
| **Blink** | Eyes closed 60–2000 ms | `Space` | `BLINK` | Every awake creature gets its blink move. Fear +2 (more for rapid blinks). In the boss fight, it lunges. |
| **Grave Sight** | Eyes closed > 2000 ms | Hold `C` | `LONG_CLOSE` | You see through your eyelids. Creatures are outlined in crimson and decoys vanish. Everything that creeps creeps faster. |
| **Confirm** | Two blinks within 500 ms | `Enter` | `DOUBLE_BLINK` | Restart from an end screen. |
| **BEGONE** | Say *"begone"* | `1` | `SPELL_SPOKEN` | Pushes the nearest creature in your gaze back 8 m. |
| **IGNITE** | Say *"ignite"* | `2` | `SPELL_SPOKEN` | Stuns everything within 12 m for 3 s. Costs 30 fuel. |
| **SILENCE** | Say *"silence"* | `3` | `SPELL_SPOKEN` | Fear −25. Hounds are deaf for 8 s. |
| **REVEAL** | Say *"reveal"* | `4` | `SPELL_SPOKEN` | Outlines every creature for 3 s. |
| **REST** | Say *"rest"* | `5` | `SPELL_SPOKEN` | Puts a stunned creature in your gaze to rest for good. |
| **Shout** | Speak loudly (mic RMS) | `Shift` + `1`–`5` | `VOLUME` / spell volume | Fear +15. Every hound in earshot comes running. The mic counts only the moment you *start* shouting. |
| **Begin** | — | Any key or click at the title | — | Asks for the camera and mic, then opens the gate. |

## 2. Blink timing rules
* **Under 60 ms:** ignored as sensor noise.
* **60–2000 ms:** one `BLINK`, sent when the eyes reopen.
* **Two blinks within 500 ms:** also a `DOUBLE_BLINK`.
* **Over 2000 ms:** `LONG_CLOSE { active: true }` at the 2-second mark, then `LONG_CLOSE { active: false }` when the eyes open.

Vision runs at 20 detections per second, so any blink of 50 ms or longer is seen at least once.

## 3. Planned
* `Shift` + walk to **run**, with stamina. Running makes noise.
