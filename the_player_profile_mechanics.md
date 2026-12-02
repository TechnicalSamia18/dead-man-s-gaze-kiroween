# The Player: Identity, Capabilities & Constraints

## 1. Who the player is
You play **the night-watch archivist**, a mortal who came to Hollow Creek at midnight and was pulled in through the gate.
* **No weapons, no armour.** Your gaze freezes what you look at, and your voice speaks the five binding words.
* **You can move.** You walk the graveyard freely, but most of the dead are faster than you once you stop watching them.

## 2. Player state (`GameState`)
| Field | Range / type | Meaning |
| :--- | :--- | :--- |
| `player` | `{ x, z, heading }` | Position in metres. Heading 0 = north (−Z). |
| `headYaw` | −1.134 to +1.134 rad (±65°) | Head turn from the webcam, added to the heading for your gaze. |
| `eyeState` | `'OPEN' \| 'CLOSED' \| 'GRAVE_SIGHT'` | From blinks and long closes. |
| `zone` | `RING \| CHAPEL \| ROULETTE \| FOREST \| CRYPTS \| ALTAR` | Where you are. |
| `fearLevel` | 0–100 | Panic. See the gameplay doc. |
| `lanternFuel` | 0–100 | Spent by IGNITE (30). Regenerates at 4/s. |
| `phase` | `TITLE \| CALIBRATION \| PLAY \| TRAPPED \| BOSS \| WIN \| DEFEAT` | Where the night is. |
| `defeatCause` | `'REACHED' \| 'BOSS'` | Caught in the graveyard, or at the altar. |

## 3. What the player can and cannot do
* **Can walk:** 2.4 m/s forward, 60% backward, 75% sideways. You cannot walk through solid props or leave the path corridor.
* **Can freeze:** anything within ±40° of your gaze, within 30 m, while your eyes are open, is watched. Weeping Stones and crawlers stop. Hounds and the ghost do not care.
* **Cannot stop a blink's cost:** every blink gives every awake creature its blink move.
* **Can speak:** five spells, with a 1.5 s cooldown. Shouting is stronger for hounds, in the bad sense: they come running.
* **Cannot move during the trap and the boss fight.** At the altar, your body is not yours.
* **Cannot run (yet).** A run with stamina is planned.
