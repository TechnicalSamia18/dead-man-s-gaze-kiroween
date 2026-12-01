---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/ui/**", "src/audio/**"]
---

# Horror Tone & Visual Standards

## Color Palette — Never deviate from these
- Sky / deep fog: `#05070a` (near-black abyssal blue)
- Lantern light: `#ff9d42` (warm flickering amber)
- Spectral / ghost glow: `#6ee7b7` (sickly pale phosphor green)
- Grave Sight background: `#1e1b4b` (deep indigo)
- Threat outlines / crimson: `#f43f5e`
- Whisper-Hound glow: `#fde68a` (sickly yellow)

## Atmosphere Rules
- Fog is always `THREE.FogExp2` — never linear fog
- The lantern light flickers every frame with subtle noise — it never holds steady
- Ghouls never animate movement — their position *jumps* on blink, no tween, no lerp
- Silence is a weapon — ambient audio should feel oppressive, not background
- Post-processing is always on — the raw scene should never be visible to the player

## What Makes It Scary
- Uncertainty: players should never be 100% sure where ghouls are
- Helplessness: no running, no dodging — only watching and speaking
- The blink moment: the stone-scrape sound cue lands *after* the jump, reinforcing dread
