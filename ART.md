# Bannerfall art direction

The game uses original fantasy artwork generated with the built-in OpenAI image generation tool. This guide groups the production prompts by asset family and condenses repeated directions. It describes how to recreate each set.

## Shared direction

Paint an original high-fantasy skirmish in the spirit of elaborate 16-bit and 32-bit strategy sprite work. Preserve deliberate pixel clusters, crisp silhouettes, readable equipment, dramatic rim light and carefully chosen color ramps at high resolution. Design for small on-screen characters, clear poses and a slightly elevated view. Keep text, logos, player controls, branding and grid lines out of the illustration. Leave breathing room around separate game pieces. No existing franchise art or characters.

Give **Dawnspire** a heraldic sun, brilliant royal blue cloth, pale stone, gilt armor and warm sunlight. Give the **Hollow Court** pointed black stone, bone, deep violet cloth, cold silver and a bright lavender magical glow.

## Battlefields and scenery

- `assets/battlefields/sungate.webp` — Paint a wide summer valley with a sunlit distant fortress, richly layered woods and mountains. Reserve the lower field for open, even grass. Place the distant vista high enough to leave the ranks unobstructed.
- `assets/battlefields/frost.webp` — Keep the same camera and play area in a snowbound mountain pass with frosted evergreens, atmospheric blue depth and late sunlight.
- `assets/battlefields/ember.webp` — Keep the same play area in a volcanic valley at dusk. Emphasize a glowing distant horizon, dark crags, orange reflected light and ash-covered ground.
- `assets/battlefields/crags.webp`, `pillar.webp`, `stone.webp` and `stump.webp` — Make isolated terrain objects with rugged shapes and a visible footprint. Each occupies one hex. Use a consistent light direction and transparent edges.

## Two armies

Paint a matching set of six units for each side, arranged in evenly spaced cells. Separate the figures and show each complete silhouette from head to foot or wingtip. Dawnspire faces right and the Hollow Court faces left. Use a stronger painted finish for the unit illustrations and a sharp pixel-art finish for the battlefield poses.

| Slot | Dawnspire asset | Hollow Court asset |
| --- | --- | --- |
| Guard | `guard`, gold and blue heavy infantry | `sentinel`, bone-armored undead guard |
| Archer | `ranger`, hooded longbow archer | `stalker`, spectral archer |
| Flyer | `griffin`, golden eagle and lion | `gargoyle`, stone-winged beast |
| Cavalry | `cavalier`, mounted knight | `reaver`, armored dread rider |
| Caster | `sage`, robed archmage | `lich`, undead sorcerer |
| Elite | `seraph`, radiant winged champion | `dragon`, skeletal dragon |

Use each asset name with a `.webp` extension in these four directories.

- `assets/units/` — Full painted character art for portraits and town cards. Keep faces and identifying equipment visible when cropped.
- `assets/sprites/` — Ready stance, weight grounded, wings folded or raised to frame the silhouette.
- `assets/march/` — A separate moving pose for the same figure. Step forward with a planted foot, extend a galloping stride or beat the wings. Preserve armor, palette, proportions, and facing.
- `assets/action/` — A distinct action pose with a clear line of motion. Shift the torso and limbs into a swing, cast, shot, charge or swoop while keeping the same recognizable figure.

## Towns and overland map

- `assets/towns/dawn.webp` — A sweeping view of a prosperous white castle with blue spires and bright banners, bridges, waterfalls and alpine peaks. Place the focal architecture in the open upper-left and central area of the town screen.
- `assets/towns/dusk.webp` — A dark high citadel with violet windows and needle towers in a moonlit valley. Match the scale and camera of the daylight town.
- `assets/world/valley.webp` — A panoramic top-down adventure map with autumn gold to the west and violet woods to the east. A river flows down the middle. Two stone bridges carry winding roads across it. Leave broad clearings on both sides for the towns, treasure and riders. Use detailed tree clusters, rock ledges, waterfalls and paths in a richly shaded pixel-art style.
- `assets/world/dawn.webp`, `dusk.webp`, `mine.webp`, `mill.webp`, `shrine.webp` and `chest.webp` — Create isolated miniature map objects for the two castles, a timber-framed gold mine, a windmill, a glowing turquoise crystal on a dais and an open treasure chest. Preserve recognizable shapes at map scale.

## Commanders

Create paired square character portraits and matching mounted sprites. Give each commander a distinctive face, headpiece, silhouette and faction banner. Face the two factions toward one another. Show the horses and riders in full, with a stationary pose and two separate stride poses at the same scale and footing.

| Role | Dawnspire | Hollow Court |
| --- | --- | --- |
| Starting commander | Lady Elara, `elara` | Lord Vael, `vael` |
| Pathfinder | Sir Garran, `garran` | Lady Vesper, `vesper` |
| Spellweaver | Nerys, `nerys` | Malrec, `malrec` |

Portraits use `assets/portraits/<name>.webp`. Mounted figures use `assets/world/<name>0.webp` through `<name>2.webp`.

## Controls

Create a set of small jeweled spell and order icons. Use sculpted gold edges and luminous color against a clean black field, readable at button size. Export to `assets/icons/` as `book.webp`, `wait.webp`, `defend.webp`, `log.webp`, `bolt.webp`, `mend.webp`, `fury.webp` and `ward.webp`.

The game draws the interface, route overlays, hexes, highlights, small line icons and effects in HTML, CSS, SVG and JavaScript. The pictures in `docs/` are screenshots from the running game.
