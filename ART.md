# Bannerfall art direction

The game uses original fantasy artwork generated with the built-in OpenAI image generation tool. This guide groups the production prompts by asset family and condenses repeated directions. It describes how to recreate each set.

Newer sets were generated as HD pixel-art PNG sheets with transparent backgrounds, then sliced and exported to WebP with [Sharp](https://sharp.pixelplumbing.com/). The game only loads the exported WebP files.

## Shared direction

Paint an original high-fantasy skirmish in the spirit of elaborate 16-bit and 32-bit strategy sprite work. Preserve deliberate pixel clusters, crisp silhouettes, readable equipment, dramatic rim light and carefully chosen color ramps at high resolution. Design for small on-screen characters, clear poses and a slightly elevated view. Keep text, logos, player controls, branding and grid lines out of the illustration. Leave breathing room around separate game pieces. No existing franchise art or characters.

Give **Dawnspire** a heraldic sun, brilliant royal blue cloth, pale stone, gilt armor and warm sunlight. Give the **Hollow Court** pointed black stone, bone, deep violet cloth, cold silver and a bright lavender magical glow. Each player seat has its own banner color. Heartbough uses golden seeds, leaf roofs, white blossoms and emerald light. The Plague Baron rules Mirekeep with tarnished copper, fly emblems, oxblood banners and acidic green lamps.

The new troop sheets each contain six poses on navy. Isolate them with transparent edges and use the approved poses for movement and attack animations. Hart Lancers and Mire Knights also represent commanders on the map. Each town has two sets of six isolated buildings, a castle icon, a painted backdrop and three commander portraits.

## Battlefields and scenery

- `assets/battlefields/sungate.webp` — Paint a wide summer valley with a sunlit distant fortress, richly layered woods and mountains. Reserve the lower field for open, even grass. Place the distant vista high enough to leave the ranks unobstructed.
- `assets/battlefields/frost.webp` — Keep the same camera and play area in a snowbound mountain pass with frosted evergreens, atmospheric blue depth and late sunlight.
- `assets/battlefields/ember.webp` — Keep the same play area in a volcanic valley at dusk. Emphasize a glowing distant horizon, dark crags, orange reflected light and ash-covered ground.
- `assets/battlefields/crags.webp`, `pillar.webp`, `stone.webp` and `stump.webp` — Make isolated terrain objects with rugged shapes and a visible footprint. Each occupies one hex. Use a consistent light direction and transparent edges.

## Two armies and the wilds

Paint a matching set of six units for each side, arranged in evenly spaced cells. Separate the figures and show each complete silhouette from head to foot or wingtip. Dawnspire faces right and the Hollow Court faces left. Use a stronger painted finish for the unit illustrations and a sharp pixel-art finish for the battlefield poses.

| Slot | Dawnspire asset | Hollow Court asset | Wild guardian |
| --- | --- | --- | --- |
| Guard | `guard`, gold and blue heavy infantry | `sentinel`, bone-armored undead guard | `mossback`, moss golem |
| Archer | `ranger`, hooded longbow archer | `stalker`, spectral archer | `quillboar`, quill-shooting boar |
| Flyer | `griffin`, golden eagle and lion | `gargoyle`, stone-winged beast | `stormwing`, storm bird |
| Cavalry | `cavalier`, mounted knight | `reaver`, armored dread rider | `direwolf`, dire wolf |
| Caster | `sage`, robed archmage | `lich`, undead sorcerer | `wildwisp`, grove wisp |
| Elite | `seraph`, radiant winged champion | `dragon`, skeletal dragon | `firedrake`, ember drake |

The six wild guardians are untamed creatures with natural palettes of moss, stone, storm blue and ember orange. Each has a ready, moving and action pose like the army units.

Use each asset name with a `.webp` extension in these four directories.

- `assets/units/` — Full painted character art for portraits and town cards. Keep faces and identifying equipment visible when cropped.
- `assets/sprites/` — Ready stance, weight grounded, wings folded or raised to frame the silhouette.
- `assets/march/` — A separate moving pose for the same figure. Step forward with a planted foot, extend a galloping stride or beat the wings. Preserve armor, palette, proportions, and facing.
- `assets/action/` — A distinct action pose with a clear line of motion. Shift the torso and limbs into a swing, cast, shot, charge or swoop while keeping the same recognizable figure.

## Towns and buildings

- `assets/towns/dawn.webp` — A sweeping view of a prosperous white castle with blue spires and bright banners, bridges, waterfalls and alpine peaks. Place the focal architecture in the open upper-left and central area of the town screen.
- `assets/towns/dusk.webp` — A dark high citadel with violet windows and needle towers in a moonlit valley. Match the scale and camera of the daylight town.
- `assets/towns/dawn-court.webp` and `dusk-court.webp` — Open courtyards that frame the troop buildings on the town screen.
- `assets/buildings/<dawn|dusk>-<0..5>.webp` and `-up.webp` — One 3x2 sheet per tradition for the six troop buildings, plus a matching sheet for their upgraded forms. Keep the footprint and camera identical between the two states.
- `assets/castles/house-<0..7>.webp` — Map keeps for all eight banners, painted on transparent 2x2 sheets. Each castle carries its house color and crest. Castle art follows the house that built a town, not its current owner. If a painting is missing, the map falls back to the dawn or dusk keep in `assets/world/`.

## Overland maps

- `assets/world/valley.webp` — A panoramic top-down adventure map with autumn gold to the west and violet woods to the east. A river flows down the middle. Two stone bridges carry winding roads across it. Leave broad clearings on both sides for the towns, treasure and riders. Use detailed tree clusters, rock ledges, waterfalls and paths in a richly shaded pixel-art style.
- `assets/world/dawn.webp`, `dusk.webp`, `mine.webp`, `mill.webp`, `shrine.webp` and `chest.webp` — Create isolated miniature map objects for the two castles, a timber-framed gold mine, a windmill, a glowing turquoise crystal on a dais and an open treasure chest. Preserve recognizable shapes at map scale.
- `assets/terrain/` — The four- and eight-banner maps are painted by code. `tools/paint-realms.cjs` reads the boards in `src/realms.js` and blends generated ground, water and decor textures (`meadow`, `snow`, `ash`, `river`, `ice`, `magma`, `oak`, `pine`, `maple`, `peaks`, `basalt` and `wildflowers`) to follow the playable terrain and roads. It writes a full painting and a small overview for each map, splitting the Eight Crowns into four quarters. The tool is optional and needs `@napi-rs/canvas` 1.2.1. Gameplay only uses its WebP output.

## Commanders

Create paired square character portraits and matching mounted sprites. Give each commander a distinctive face, headpiece, silhouette and faction banner. Face the two factions toward one another. Show the horses and riders in full, with a stationary pose and two separate stride poses at the same scale and footing.

| Role | Dawnspire | Hollow Court |
| --- | --- | --- |
| Starting commander | Lady Elara, `elara` | Lord Vael, `vael` |
| Pathfinder | Sir Garran, `garran` | Lady Vesper, `vesper` |
| Spellweaver | Nerys, `nerys` | Malrec, `malrec` |

Portraits use `assets/portraits/<name>.webp`. Mounted figures use `assets/world/<name>0.webp` through `<name>2.webp`. Officers of the other six banners and the free-city wardens and mages ride the matching Dawnspire or Hollow Court mounts.

The newer officers were painted as PNG portrait sheets. Each 3x2 sheet holds a single role across six banners. The 4x4 sheets hold the free-city officers. Each face is exported as `assets/portraits/officer-<id>.webp`, matching the officer ID in `src/world.js`.

## Controls

Create a set of small jeweled spell and order icons. Use sculpted gold edges and luminous color against a clean black field, readable at button size. Export to `assets/icons/` as `book.webp`, `wait.webp`, `defend.webp`, `log.webp`, `bolt.webp`, `mend.webp`, `fury.webp` and `ward.webp`. The retreat icon, `retreat.svg`, is hand-coded SVG.

The game draws the interface, route overlays, hexes, highlights, small line icons and effects in HTML, CSS, SVG and JavaScript. The pictures in `docs/` are screenshots from the running game.
