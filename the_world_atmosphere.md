# The World & Visual Atmosphere

## 1. Setting: Hollow Creek Graveyard
A claustrophobic, fog-choked Victorian cemetery suspended in perpetual midnight. The playable area is a circular clearing surrounded by winding cobblestone paths, crooked iron fences, weeping dead trees, and crumbling stone crypts.

## 2. Spatial Zones
1. **The Lantern Circle (Safe Zone — 0m to 2m radius):** The immediate pool of warm amber light cast by the player's handheld brass lantern. If a ghoul breaches this inner ring while the player blinks, the run ends.
2. **The Mid-Ground Tombstones (2m to 12m radius):** Rows of tilted granite headstones, Celtic crosses, and low stone walls. Ghouls weave between cover here, partially obscured by ground mist.
3. **The Outer Fog Wall (12m to 25m radius):** Dense exponential fog (`THREE.FogExp2`) swallows everything beyond 20 meters into pitch black. Silhouettes appear here first as faint glowing eyes before stepping closer.
4. **The Central Crypt (North Horizon):** A looming stone mausoleum topped with a cracked bell tower—the focal point where the Warden emerges for the final staring contest.

## 3. Lighting & Post-Processing Palette
* **Color Palette:**
  * Sky & Deep Fog: `#05070a` (Near-black abyssal blue)
  * Lantern Light: `#ff9d42` (Warm flickering amber, `PointLight` with subtle noise intensity jitter)
  * Spectral / Ghost Glow: `#6ee7b7` (Sickly pale phosphor green/cyan)
  * Grave Sight (Eyes Closed): `#1e1b4b` inverted high-contrast indigo with glowing `#f43f5e` crimson threat outlines.
* **Post-Processing Stack (`postprocessing`):**
  * **Vignette:** Darkens screen edges; tightens dynamically as the Fear Meter rises.
  * **Film Grain / Noise:** Subtle analog texture (`opacity: 0.08`) that spikes during boss distortion.
  * **Selective Bloom:** Makes ghost eyes, spell runes, and lantern embers glow softly in the fog.

## 4. Audio World (3D Positional Soundscape)
* **Ambient Bed:** Low howling wind through bare branches and distant creaking iron hinges.
* **Blink Audio Cue:** A sharp, dry stone-scrape and muffled footstep thud timed precisely to every `BLINK` event, reinforcing that movement happened while your eyes were shut.
* **Spatial Whispers:** Binaural whispers pan left and right in 3D space (`Web Audio PannerNode`) to warn the player which direction a ghoul is flanking from when they turn their head (`HEAD_YAW`).