# The World & Visual Atmosphere

## 1. Setting: Hollow Creek Graveyard
A fog-choked Victorian cemetery at midnight, under a low full moon. A walled ring of old graves sits just inside the gate. From there, one winding way runs north for about 210 m: past a ruined chapel, a devil's gambling table, a dead wood and crypt yards, to a stone altar ringed with hellfire.

## 2. Zones
1. **The Old Rows:** a fenced ring (radius 23 m) of tilted headstones, mounds, pumpkins on graves and broken fences. The main gate is at the south, and a second gate opens north onto the way.
2. **The Broken Chapel:** a roofless chapel ruin beside the path, where the Watcher stands.
3. **The Devil's Roulette:** a roulette table and arena among the graves on the west side, lit by candles.
4. **The Dead Wood:** two ranks of dead trees close on both sides of the path, with wisps between them.
5. **The Crypt Yards:** sarcophagi, open coffins, statues and walls.
6. **The Altar:** a sacrificial altar in a clearing (radius 13 m) with hellfire around it. During the trap, 16 stone slabs rise from the ground to seal it.

Along the whole way: paving, two rows of graves, statues, coffins, pumpkins, spiders and walls. Street lamps line the path, and every third lamp is dead.

## 3. Light and colour
* **Moon:** a large, cold disc with a halo, low in the sky. It is the only shadow-casting light and follows the player.
* **Lantern:** warm amber (`#ff9d42`), flickering.
* **Point lights:** many light sources (lamps, candles, wisps, hellfire, the boss's red glow) share a pool of 6 real lights, given to the sources nearest the player.
* **Fog:** exponential fog, plus a low ground mist and drifting spectres around the player.
* **Creature eyes:** each creature has glowing eyes. The decoys' eyes flicker.
* **Grave Sight:** deep indigo (`#1e1b4b`) with crimson (`#f43f5e`) outlines.
* **Dawn (win):** the sky warms, and the boss breaks into embers.
* **Defeat:** the light dies.

## 4. Post-processing
Bloom, a vignette that tightens with fear, film grain, chromatic aberration (during the boss and close calls), an outline pass (REVEAL and Grave Sight), hue/saturation, and AGX tone mapping. Post-processing is always on.

## 5. Sound (synthesised with Web Audio)
* **Gate:** a long creak as it opens, a latch, and a slam behind you. A creepier metal gate sound is planned.
* **Boss:** a deep rise as it climbs out, and a surge on each lunge.
* **Spells:** a cue per spell, and a dry fizzle when one fails.
* **Endings:** a swell at dawn, and a defeat sting.
* **Heartbeat:** speeds up with fear.
