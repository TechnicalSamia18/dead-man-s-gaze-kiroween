---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/ui/**", "src/audio/**"]
---

# Horror Tone & Visual Standards

## Color Palette — keep to these
- Sky / deep fog: `#05070a` (near-black abyssal blue)
- Lantern light: `#ff9d42` (warm flickering amber)
- Spectral / ghost glow: `#6ee7b7` (sickly pale phosphor green)
- Grave Sight background: `#1e1b4b` (deep indigo)
- Threat outlines / crimson: `#f43f5e`
- Whisper-Hound glow: `#fde68a` (sickly yellow)
- The moon is a cold, pale disc with a halo — never a bright bulb

## Atmosphere Rules
- Fog is always `THREE.FogExp2` — never linear fog — plus low ground mist around the player
- The lantern flickers every frame with subtle noise — it never holds steady
- Blink moves *jump*: a Weeping Stone or the ghost changes position on a blink with no tween.
  Crawlers and the boss may move continuously — but only while you are not watching them
- Something watched never visibly moves
- Silence is a weapon — ambient audio should feel oppressive, not background
- Post-processing is always on — the raw scene should never be visible to the player
- Subtitles are the player's inner voice: short, first person, frightened — never game-speak

## What Makes It Scary
- Uncertainty: players should never be 100% sure where the dead are, or which statues are real
- Helplessness: no weapons — only watching, speaking and walking. Running (planned) must cost
  something (stamina, noise)
- The blink moment: the stone-scrape sound cue lands *after* the jump, reinforcing dread
- Loss of control at the altar: the body walks on its own
