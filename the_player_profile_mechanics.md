# The Player: Identity, Capabilities & Constraints

## 1. Who the Player Is
You play as **the Night-Watch Archivist**, a mortal investigator trapped inside Hollow Creek Graveyard holding a consecrated brass ward-lantern.
* **Vulnerability:** You have no physical weapons, armor, or sprint ability. Your hands are bound to the lantern's handle to keep its protective ward active.
* **Power:** Your mortal gaze freezes the dead in place, and your voice channels ancient binding incantations.

## 2. Player Attributes & State Variables
| Attribute | Range / Type | Description |
| :--- | :--- | :--- |
| `eyeState` | `'OPEN' \| 'CLOSED' \| 'GRAVE_SIGHT'` | Current eyelid state tracked via MediaPipe blendshapes or keyboard. |
| `headYaw` | `-1.13` to `+1.13` rad (`±65°`) | Horizontal viewing angle across the graveyard semicircle. |
| `fearLevel` | `0` to `100` (float) | Psychological panic level. Rises on rapid blinking, close ghouls, and shouting; decays slowly while calm and whispering. |
| `lanternFuel` | `0` to `100` (float) | Energy reserve for `IGNITE` flares; regenerates slowly over time. |
| `wardsSealed` | `0` to `5` (integer) | Objective counter tracking how many cursed graves have been pacified. |
| `isAlive` | `boolean` | False if any ghoul reaches `distance <= 0` or if the player blinks during the Warden's final lethal check. |

## 3. What the Player Can Do (And Cannot Do)
* **Can Observe & Freeze:** Any ghoul inside the player's active field of view (`±40°` of current `headYaw`) cannot move while `eyeState === 'OPEN'`.
* **Can Look Around:** Turning the head shifts the freezing gaze cone—meaning looking too far left leaves ghouls on the far right in peripheral shadow, where they can creep slowly even if your eyes are open!
* **Can Channel Spells:** Speaking any of the 5 spells triggers an immediate magical effect, subject to a short `1.5s` vocal cooldown to prevent spam.
* **Cannot Outrun Threats:** Movement is rooted to the lantern circle; survival depends entirely on spatial awareness, breath/voice control, and eyelid discipline.