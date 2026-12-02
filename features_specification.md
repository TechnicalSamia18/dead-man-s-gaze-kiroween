# Features Specification

## 1. Free-roam exploration
* First-person movement on the keyboard: `↑`/`↓` walk, `←`/`→` strafe, `A`/`D` turn. The webcam turns your head (±65°) on top of that.
* A large graveyard about 210 m deep, in six zones along one winding way. Each zone has its own dressing and its own creatures.
* The altar, the goal, is hidden at the far end.
* Solid props with sliding collision.
* The zone name is shown in the HUD as you enter.

## 2. Gaze-bound creatures
Every creature sleeps until you come near, then follows its own rule:
* **Weeping Stone:** steps toward you on every blink, and creeps when out of your gaze.
* **Crawler:** rushes you whenever you are not looking at it.
* **Whisper-Hound:** blind, hunts by sound.
* **Wailing Ghost:** appears closer on each blink. Her touch floods you with fear.
* **Hollow Decoy:** a phantom stone that shrieks and dissolves.

Exact numbers: [complete_gameplay_loop_mechanics.md](complete_gameplay_loop_mechanics.md).

## 3. Grave Sight (`LONG_CLOSE`)
Closing your eyes for 2 seconds or longer shows the world in deep indigo. True creatures glow crimson and decoys disappear. The cost: you are blind, and things creep faster.

## 4. Voice spells: survival only
Five words chosen to sound as different from each other as possible: **begone**, **ignite**, **silence**, **reveal**, **rest**. They push back, stun, calm, reveal, and finish creatures. They do not unlock progress. There is a 1.5 s cooldown, and the HUD explains a fizzle (cooldown, no target, no fuel…). The words the mic heard are shown as a caption.

## 5. Whisper vs. shout
Every word reaches the hounds. Shouting spikes fear and brings every hound in earshot running.

## 6. Fear meter
Fear rises with blinking, shouting, nearby killers, the ghost's touch and a decoy's shriek. It drives the vignette, heartbeat, film grain and blink-step length. Above 75, the hounds prowl on their own.

## 7. Inner monologue subtitles
The player's own thoughts appear as subtitles. They cover entering each zone, the first sight of each creature, the first blink that moves something, the ghost, decoys, panic, low fuel, the trap and the boss.

## 8. The gate intro
The title is shown over the closed gate. The gate creaks open, you walk in, and it slams shut. Calibration whispers follow, so there is no setup screen.

## 9. The trap and the boss
At the altar your body walks itself to the stone, and 16 slabs rise to seal the clearing. A giant stalker climbs out of the ground. Hold it in your gaze to fill a 15 s dawn meter. Look away and it circles behind you; blink and it lunges. It summons crawlers at one third and two thirds of the meter.

## 10. The Watcher
A gravekeeper stands among the chapel stones and vanishes when you come within 10 m.

## 11. Keyboard parity
Every sensor action has a key, so the whole game can be played without a camera or mic.

## 12. Planned
* More unique monsters and ghosts, including one that attacks from a distance.
* Run with stamina.
* A gate subtitle explaining how you were pulled in.
* A metal gate sound.
