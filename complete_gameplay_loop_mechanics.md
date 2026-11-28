# Complete Gameplay Design & Loop
_Revised — issues from original design resolved (see bottom for change log)_

---

## 1. Session Flow (Start to Finish)

### Title Screen
Dark graveyard backdrop with drifting fog and a distant tolling bell. Player looks at **"BEGIN VIGIL"** and double-blinks (or presses `Enter`). No other UI — the horror starts here.

### Atmospheric Calibration (invisible to the player)
After the title fades, the player is already standing at the graveyard gate. The wrought-iron bars slam shut behind them. A whispered narration plays:

> *"The gate is sealed. Stand still. Let your eyes adjust to the dark..."*

For 5 seconds the player stands motionless in the fog while the system silently records their resting blink baseline and ambient mic noise floor. When `CALIBRATION_DONE` fires, the whisper shifts to:

> *"They are already watching."*

...and the first pair of glowing eyes blinks open in the fog. The game has begun. The player never saw a calibration UI.

If camera/mic access is denied, the game detects this within one second and shows a single line of gothic text: *"Your senses fail you. You must rely on instinct."* — then starts with keyboard fallback active.

---

### Phase 1: The Five Wards (Main Survival Loop)

**Objective:** Seal 5 cursed wards to summon the Warden and reach the final trial.

#### Core rhythm each wave:

1. **Scan** left and right (`HEAD_YAW`) — find glowing eyes in the fog before they get close.
2. **Hold your blink** — every blink costs distance. The urge to blink builds naturally with anxiety.
3. **When you must blink** — listen for the stone-scrape sound cue. Ghouls lurched closer in that fraction of a second.
4. **Cast `REVEAL`** — sends a sonar pulse that briefly outlines all nearby ghouls *and* pulses the ward sigils on the ground. This is your navigation tool. Use it when disoriented.
5. **Cast `BEGONE`** — banishes the nearest standard ghoul in front of you.
6. **Cast `IGNITE`** — flares the lantern, stunning all ghouls in its light radius for 3 seconds and burning back the fog wall.
7. **While a sigil-bearer is stunned, cast `REST`** — seals 1 ward. That's the win condition, one piece at a time.
8. **Manage your Fear Meter** — if it climbs too high, Whisper-Hounds wake up and every sound you make draws them in.

#### Gaze cone (how freezing works):
Ghouls inside your forward `±40°` gaze arc freeze while your eyes are open. Ghouls beyond `±40°` from your current head direction can creep even with eyes open — looking too far left means the right flank goes dark. The tension is about covering flanks by turning your head, not "aiming" at individual ghouls.

---

## 2. Enemy Archetypes

### The Weeping Stone (Standard Ghoul)
- Moves strictly on `BLINK` events — one step per blink.
- Completely frozen while in gaze cone with eyes open.
- Weak to `BEGONE` (instant banish).
- **Visual:** A hunched stone-grey humanoid figure. Completely still when watched. When a blink happens it doesn't animate — its position simply *jumps* closer with no transition. This is intentional and deeply unsettling.

### The Whisper-Hound (Sound Stalker)
- Blind to your gaze — the gaze cone does nothing against it.
- Reacts to *all* voice: whispering advances it slowly, shouting advances it fast.
- If the Fear Meter exceeds 75%, it activates even without voice.
- Weak to `SILENCE` (suppresses it for 8 seconds).
- **Why this matters:** Every spell cast is now a tradeoff. The spell effect is worth it — but Whisper-Hounds nearby will hear you. The player has to decide.
- **Visual:** Thin, elongated, head tilted at an unnatural angle, no eyes — just two dark voids where eyes should be. It *twitches* toward sound.

### The Hollow Decoy (Phantom)
- Looks almost identical to a Weeping Stone in normal vision — but has a very faint, slow shimmer/flicker.
- When calm (fear < 50), a careful player can spot the shimmer if they look for it.
- When panicked (fear > 60), the vignette darkens and the shimmer is much harder to see.
- Casting `BEGONE` on a decoy wastes the spell (it vanishes in smoke, no banish, 1.5s cooldown burns).
- `GRAVE_SIGHT` or `REVEAL` immediately distinguishes decoys — decoys have no crimson outline, true ghouls do.
- Decoys do not carry ward sigils. Only true Weeping Stones can be sigil-bearers.
- **Design intent:** Punishes panic-casting. Rewards using Grave Sight or Reveal before spending spells.

---

## 3. The Ward-Sealing Loop (Explicit Steps)

This is the win condition. It needs to be learnable:

1. Use `REVEAL` (press 4 / say "reveal") — ward sigils pulse red on the ground and all nearby ghouls are outlined.
2. Identify which outlined ghoul is a *sigil-bearer* — they have a faint glowing rune hovering above their head.
3. Cast `IGNITE` (press 2 / say "ignite") — stuns all ghouls in the lantern flash radius for **3 seconds**.
4. Within those 3 seconds, cast `REST` (press 5 / say "rest") — seals the ward. The sigil on the ground flares bright and extinguishes.
5. Repeat 5 times total.

If you miss the 3-second window, the ghoul recovers. `IGNITE` costs 30 lantern fuel. Fuel regenerates slowly (4 units/second) so you can't spam it — but you won't run dry if you're not panicking.

---

## 4. Difficulty & Pacing Curve

| Ward | Enemies Active | What's introduced |
|------|---------------|------------------|
| 0 (tutorial pacing) | 1–2 Weeping Stones | Blink step, `BEGONE`, basic ward seal loop |
| 1 | 2–3 Weeping Stones + 1 Decoy | Decoy shimmer, `REVEAL` utility |
| 2 | 3 Weeping Stones + 1–2 Decoys | Flanking required — `HEAD_YAW` becomes critical |
| 3 | Mix + 1 Whisper-Hound | `SILENCE` becomes important. Spell choice matters now |
| 4 | Full mix, fear decay slowed | Player must stay calm to whisper spells. Grave Sight useful for sigil-finding |
| 5 (boss) | Warden only | Staring contest |

Ghoul step distance scales with fear level — at fear=0 they lurch ~1.2m per blink, at fear=100 they lurch ~2.5m. Staying calm literally keeps them farther away.

---

## 5. Climax Boss — The Staring Contest (Revised)

After sealing all 5 wards, the graveyard goes completely silent. Every ghoul and decoy vanishes. The fog parts at the central crypt.

**The Warden of the Hollow** rises. He fills the center of your vision. Milky, unblinking eyes locked onto yours. A spectral ring appears around the screen edge — **8 seconds** to endure.

**Rules:**
- **First blink:** The Warden surges forward — now inches from your face. Screen cracks with chromatic aberration. Distortion intensifies. The 12-second timer does *not* reset — it keeps counting. You have one more chance.
- **Second blink:** Defeat. The Warden takes you.
- **Hold to 0 seconds:** Dawn. The Warden shatters into embers. You win.

**What the game throws at you during the 12 seconds:**
- Binaural whispers pan left and right to make you reflexively look away
- The Warden's face subtly shifts — an illusion of movement, like he's lunging, then he's not
- Film grain spikes and the screen edges pulse like a heartbeat
- If your fear meter is high entering the boss, the vignette is already tight — there's less screen to see

**Why 12 seconds and 2 grace blinks:**
12 seconds is the target — most people can suppress blinking for this long under focus. Two grace blinks mean the first mistake is recoverable and creates a terror spike (Warden surges close, distortion maxes), while the second blink feels like a genuine personal failure rather than a sensor false-positive ending the run.

---

## 6. Grave Sight (LONG_CLOSE) — Full Behavior

**Activation:** Eyes closed for more than 2 seconds.  
**Visual:** World inverts to deep indigo (`#1e1b4b`). True ghouls glow with crimson outlines (`#f43f5e`). Decoys show nothing. Ward sigils burn bright on the ground. Whisper-Hounds glow a sickly yellow.  
**Risk:** Ghouls continue to creep forward while your eyes are shut (at a slow continuous rate, not blink-stepped). The longer you stay in Grave Sight, the closer everything gets.  
**Exit:** Eyes open. World snaps back. The 2-second cooldown prevents instant re-entry.

---

## 7. Fear Meter — What It Actually Does

The fear meter isn't just a visual effect — it actively makes the game harder:

| Fear Level | Effect |
|------------|--------|
| 0–30 | Subtle vignette pulse. Ghoul steps ~1.2m. Decoy shimmer visible. |
| 30–60 | Vignette tightens. Heartbeat audio begins. Ghoul steps ~1.6m. |
| 60–75 | Vignette pulses hard. Decoy shimmer harder to see. Ghoul steps ~2.0m. Film grain spikes. |
| 75–100 | Whisper-Hounds activate. Ghoul steps ~2.5m. Full heartbeat thunder. Near-black screen edges. |

**What raises fear:** Rapid blinking, ghoul within 4m, shouting a spell, any spell cast while a Whisper-Hound is nearby.  
**What lowers fear:** Steady gaze (eyes open, not blinking), whispering `SILENCE`, no ghouls within 8m.  
**Fear never drops during Grave Sight** — going blind is anxious by nature.

---

## 8. What We Are Not Building (Cuts Made)

These were in the original design and have been removed because they are either not implementable in time or would not work correctly given the constraints:

| Cut | Reason |
|-----|--------|
| Peripheral gaze cone (ghouls creep even with eyes open outside ±40° based on individual ghoul tracking) | We only have head yaw, not eye direction within the head. The arc-based cone is what we can actually implement. |
| Urdu voice recognition | English-only spells to ship on time |
| Vosk offline model | Web Speech API fallback covers the demo |

---

## Change Log (from original design)

| Original | Changed to | Why |
|----------|-----------|-----|
| 12-second boss no-blink | Kept at 12 seconds, 2 grace blinks | 12s confirmed doable; first grace blink creates terror spike, second = defeat |
| Whisper-Hound only moves on shout | Moves on all voice (slow on whisper, fast on shout) | Otherwise it's never a real threat to a calm player |
| Calibration progress bar UI | Hidden inside atmospheric intro narration | Preserves horror atmosphere from the first second |
| Vague ward-sealing (REST on a ghoul) | Explicit 3-step loop: REVEAL → IGNITE to stun → REST within 3s window | Teachable, learnable, clearly communicable |
| Ghouls freeze when "aimed at" individually | Ghouls freeze when inside ±40° head yaw arc | Matches what head-tracking actually gives us |
| Boss 1 grace blink | Boss 2 grace blinks | 1 false positive from the sensor ends the run unfairly |
