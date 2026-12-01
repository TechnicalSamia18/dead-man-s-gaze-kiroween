# Asset Credits

Prefer CC0 / public domain. CC-BY assets are allowed **only with the attribution below**,
which must also appear in the Devpost write-up and the in-game credits.
Every model in `public/assets/models/` is generated from `stuff/` by `npm run assets:build`
(`scripts/build-assets.mjs`): simplified, re-textured as WebP and meshopt-compressed.

## Creatures & set pieces (CC-BY-4.0)

| File | Title & author | Source URL | Used as |
|------|----------------|-----------|---------|
| `gravestone_golem.glb` | "Gravestone Golem - Cemetery Guardian" by Pigcraft | https://sketchfab.com/3d-models/gravestone-golem-cemetery-guardian-955bcbfe310f459f8ff26d918985cd6e | Weeping Stone / Decoy |
| `shadow_stalker.glb` | "Shadow Stalker – Horror Creature 3D Model" by DevPoly3D | https://sketchfab.com/3d-models/shadow-stalker-horror-creature-3d-model-298b244a438949f99a6869961186bf99 | Weeping Stone / Decoy |
| `monster_spider.glb` | "monster spider" by aziz | https://sketchfab.com/3d-models/monster-spider-ed23ab8edd2641bfbda34d8e03a5e686 | Whisper-Hound |
| `ghost.glb` | "Horror Ghost Character - Blood Stained Spirit" by adhamasalah | https://sketchfab.com/3d-models/horror-ghost-character-blood-stained-spirit-ed1a90be19404450935720f7abaae471 | Wandering spectres |
| `gravekeeper.glb` | "Dark Fantasy Gravekeeper with Lantern" by Pigcraft | https://sketchfab.com/3d-models/dark-fantasy-gravekeeper-with-lantern-4dc301aae86d49dc8fc1b8b03536a73b | The Warden (boss) |
| `chapel_ruin.glb` | "Collapsed Gothic Chapel Ruin" by Pigcraft | https://sketchfab.com/3d-models/collapsed-gothic-chapel-ruin-993a5bada2bd4f34846051f497eb38b3 | Central chapel |
| `graveyard_entrance.glb` | "Graveyard Entrance" by Reydara | https://sketchfab.com/3d-models/graveyard-entrance-e0aa0d480159465fa26795c26546a3b6 | Side gates |
| `roulette_kit.glb` | "Devil's Roulette - Graveyard" by Romeo rios vr | https://sketchfab.com/3d-models/devils-roulette-graveyard-ab7ff36d6659498da4f6e7fa5b95a107 | Devil statues, broken tombs, crypt yards, coffins, spiders, candles, pumpkins (pieces extracted) |
| `halloween_pumpkin.glb` | "Halloween pumpkin" by Nick Kotik | https://sketchfab.com/3d-models/halloween-pumpkin-fc004242f4984d129c6a174ffcf5c0f7 | Jack-o'-lanterns |

## ⚠ Non-commercial licence

| File | Title & author | Source URL | Licence |
|------|----------------|-----------|---------|
| `cemetery_statue.glb` | "Cemetery Statuary - Burton" by misterdevious | https://sketchfab.com/3d-models/cemetery-statuary-burton-f948f8da850c463193bc7a9db97ad6b6 | **CC-BY-NC-SA-4.0** — no commercial use; adaptations must be shared under the same licence. Fine for a non-commercial hackathon demo with credit; replace before any commercial release. |

## Graveyard kits — source & licence still needed

These are in the game. Fill in the source and licence, or replace any that can't be confirmed.

| File | Built from (`stuff/`) | Status |
|------|----------------------|--------|
| `cemetery_kit.glb` | `Cemetery.obj` + `Textures/*.jpg` (headstones, gates, fences, coffins, grave ground) | Unknown |
| `graveyard_props.glb` | `Graveyard/Graveyard/*` Unity pack (graves, cross, skull, rock, wall, paving, cow skeleton) | Unknown. Its FBX files reference a Depositphotos stock texture (not CC0) — that texture is **not** used; each prop uses the pack's own baked textures. |
| `darkest_kit.glb` | `asset-graveyard-the-darkest-red/` (sarcophagi, fences, grave mounds, headstones) | Unknown |
| `dead_tree.glb` | `cgtrader_optimized_Tree.fbx` + `Textures/Textures/tree_*` | Unknown (CGTrader — check its licence) |
| `street_lamp.glb` | `Street_Lamp_FBX/` + `1k/1k/*` | Unknown |
