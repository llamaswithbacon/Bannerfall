# Bannerfall

A turn-based fantasy strategy game for one to eight players. Lead your banner across an overworld, seize towns, hire commanders and meet your rivals on a hex battlefield. Each game is a self-contained match.

**[Play Bannerfall](https://llamaswithbacon.github.io/Bannerfall/)** · **[Jump into a quick battle](https://llamaswithbacon.github.io/Bannerfall/#quick)** · [Download the game](https://github.com/llamaswithbacon/Bannerfall/archive/refs/heads/main.zip)

![Dawnspire and the Hollow Court face one another across the Shattered Vale](docs/vale.webp)

Choose **New game**, **Private match** or **Quick battle** on the title screen. Continue a saved adventure or battle there, or use **Esc → Title screen** during local play.

Towns reveal a radius of four tiles and commanders reveal five. Unexplored land is black. Grey land shows the last known landmarks, with enemy commanders hidden until spotted again. Each banner has its own exploration history. Computer players scout along known roads, remember landmarks, and lose sight of armies that leave their view. In older saves computers start with the ground they can currently see. Private match clients still receive the full game state.

After combat, the report lists each side’s starting forces, losses and survivors by troop type. Retreats list deserters separately.

The final report compares each banner’s victories, troop losses, captures, construction, hiring and finances. Gold earned includes daily income, treasure and shrine rewards. Gold per day divides that total by days active, including day one. Starting gold is excluded. Elapsed time runs from deployment to the last order, including time away. Matches saved before tracking was added show partial totals.

## Choose your faction

Use the selector under each portrait to choose a faction for that player or computer. Players may pick the same faction. In a private room, choose before the last guest joins.

**Heartbough** grows large armies. Keep wounded troops beside Barkwardens for regeneration. Send Sunmoths into a fight beside allies, or use Grove Druids to heal from a distance. Elderwing Owls can regrow once per battle.

**The Plague Baron** fights by attrition. Send Plague Doctors against clustered enemies. Deathknells block healing for two rounds, even from Restoration. Mire Knights slow pursuers while Bloodgnats heal with each strike.

## Choose a realm

| Map | Banners | Terrain |
| --- | --- | --- |
| The Shattered Vale | 2 | A duel across twin bridges |
| King’s Crossing | 4 | Rivers meet at a contested crossroads |
| Glasswater | 4 | A frozen lake with island causeways |
| Cinder March | 4 | Volcanic passes around the central mines |
| The Eight Crowns | 8 | Eight kingdoms around an inland sea |

On the larger maps, choose one to eight human players up to the map’s capacity. Fill the remaining seats with computer players. Human players can share one device locally or use separate browsers in a private match.

Overworld matches have **no day limit** by default and continue until one banner remains. For a timed game, set **Day limit** to 42, 70 or 112 days during setup. If several banners are still standing after the last day, the match is a draw.

## Play with a friend

1. Open [Bannerfall](https://llamaswithbacon.github.io/Bannerfall/) in a modern browser.
2. Choose **Private match → Host a match**. Select **Overworld** or **Quick battle**, then pick your realm and banner. On larger maps, mark each seat as a guest or a computer player. Then choose **Create invite**.
3. Choose **Copy link** and send it privately to your guests. Every guest uses the same link and chooses an open seat. Guests can open the invitation in a browser. **Copy code** also works. Paste it into **Private match → Join a friend**.
4. The match begins when every guest seat is filled. The host can also choose **Start now** to give empty seats to the computer.
5. Keep every tab open. If a page refreshes, the game tries to reconnect. If a guest needs to change devices, wait until they show as away, then replace their invite in **Match details**. A guest who leaves a larger match hands their banner to the computer. Closing the host tab ends a direct match.

The website serves the game files. One player's browser hosts each match. Direct games use [PeerJS](https://peerjs.com/docs/) for connection setup and a WebRTC data channel for game messages. Your network address may be visible to the other players. Share the invite only with people you trust. Some networks restrict direct connections.

### Another way to host on Windows

If a direct connection fails, download and extract the game on a Windows x64 PC. Open **Host Private Match.cmd**. This optional launcher downloads and checks pinned versions of Node.js and cloudflared on first use. Once the browser opens, create an invitation and share the guest link from the game. Keep the command window open. The local host link printed in that window belongs to you.

The launcher uses a [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). Its HTTPS address is temporary and service availability can vary. Closing the command window ends the match. The host serves the game's allowlisted files and checks each order. This mode is also useful when a guest can only use a browser.

## Play on a phone or tablet

1. Open [Bannerfall](https://llamaswithbacon.github.io/Bannerfall/) in Chrome or Safari. There is nothing to install, so you don't need the ZIP on a phone.
2. To keep it handy, use **Share → Add to Home Screen** in Safari or **⋮ → Add to Home screen** in Chrome. It still needs an internet connection to load.
3. Tap a place on the map to preview the route and tap it again to ride. Drag to pan. Use the **+** and **−** buttons to zoom and the overview to jump.
4. Both orientations work. Turn the phone sideways for a wider battlefield.

To join a private match, open the invitation link on the phone. A computer is the better choice for hosting because the host's tab must stay open. Phones often pause a browser when the screen locks or you switch apps.

Solo progress is saved in that phone's browser. It doesn't sync with other devices, and private browsing may discard it.

## Take your first turn

The first visit opens a solo match on the Shattered Vale. You start with 2,400 gold and one commander. Your selected rider has a gold marker. Choose a destination to move as far as today's movement allows. On a touchscreen, tap once to preview the path and again to ride. Drag to pan a larger map, scroll to zoom and select the overview to jump.

- **Run your towns.** **Town** opens a town screen from anywhere and **Ride home** sends the selected commander there. If you hold several towns, both buttons first ask which one. Build or expand one troop building per town each day. Buildings cost 200 to 800 gold and expansions 200 to 450. Troop prices follow their strength, from about 23 gold for a Bone Guard to 575 for a Bone Dragon. Stocks grow every seven days.
- **Hire commanders.** A new or returning commander arrives inside the hiring town. Move the commander out before hiring another there. Each town's **Command hall** has two recruiting slots. A fresh officer of the same specialty takes each hired officer’s place. Returning commanders remain available separately. A Pathfinder costs 1,100 gold and rides seven steps a day. A Spellweaver costs 1,300 gold and starts with 20 mana. If both original officers have left and you have no active or returning commander, a Watch captain leads six guards for 1,000 gold.
- **Mix your armies.** A commander leads up to six troop types, and a captured town still trains its founders' troops. Troops from all four factions can march side by side. Each town also keeps a garrison of up to four stacks. Ride in to move troops between the commander and the garrison.
- **Share an army.** Select a commander and tap **Trade** beside the commander portraits. If needed, choose a ride to get closer and tap **Trade** again once the two riders are on adjacent tiles. Move the sliders and confirm with **Exchange**. Each commander must keep at least one troop.
- **Explore.** A chest gives 550 gold. A mine adds 250 gold per day until someone else claims it. A windmill restores three steps once per week. Defeat the shrine wardens to earn 800 gold and a relic that raises the winner's maximum mana by four. The computer controls both shrine wardens and wild creatures, including in two-player games. Wild creatures guard some chests, mines and free cities. They stay at their post and keep their losses until someone beats them.
- **Seize towns.** Ride into an undefended rival or free town to claim it at once. A defended town falls as soon as you win the battle. Captured towns keep their buildings, stock and officers. Free cities on the larger maps work just like a home town, with their own economy and two local officers for hire.
- **End turn** passes control for all your commanders. Once every banner has acted, a new day brings 500 gold per town, mine income and two mana per commander. Entering one of your towns restores the visiting commander's mana.
- **Win the match.** A banner is out when it holds no towns and has no commanders in the field. Be the last banner standing. Your surviving troops and unspent mana carry over between battles.

![The two armies deployed for a quick battle in Sunfall Vale](docs/duel.webp)

## Fight a battle

Choose **Quick battle** in the menu. Play the computer on three difficulty levels, take turns on one device, or invite a friend. Choose **Ready-made** for six balanced stacks per side, or **Build towns** for a single pre-battle muster with four plots and 5,000 gold each.

The gold marker identifies the active stack. Select a highlighted hex to move, or choose a marked opponent to attack. Hover over a target to see expected losses. Ranged units must fight in melee when pinned by an adjacent enemy. Hover over the turn order or open a unit portrait to inspect it.

You can cast one commander spell per round before acting. **Wait** defers an action until later in the same round. **Defend** reduces troop damage by 40% until the stack acts again. Most units retaliate once each round. A battle that reaches the end of round 30 is a draw.

In an overworld battle, **Retreat** sends your commander back to the Command hall. Each surviving stack keeps 75% of its troops, rounded to the nearest whole troop. Any town garrison stays behind to fight. Rehire the commander from any town you hold. Your starting commander costs 1,000 gold and other officers keep their original price. They keep their mana and relics.

| Keys | Action |
| --- | --- |
| T, H, E | Open town, ride home, end turn |
| Home, +, - | Center on your commander, zoom (larger maps) |
| S, W, D, R | Spellbook, wait, defend, retreat |
| I, L | Inspect commander or troop, view log |
| M, Esc | Toggle sound, open menu or cancel |
| ? | Open the field manual |

Sound effects start after an interaction. Music is optional. The menu also controls playback speed, grid lines and automatic combat in solo battles.

## Offline and development

Extract the ZIP before opening **index.html**. The game needs no build step, package installation or network connection for solo and local play. The browser saves one overworld and one quick battle separately when storage is available. Starting another game of the same type replaces that save. Your saves stay in that browser.

With Node.js 22 or newer, run the following from the game folder.

```sh
node --test
node tests/balance.cjs 40
node host/start.cjs --local --no-open
```

The last command creates an in-memory test room on loopback. Open the printed host URL, then use a separate browser profile for each guest. For a managed HTTPS host, set `BANNERFALL_ORIGIN` to the public origin and `BANNERFALL_PORT` to the loopback port behind the reverse proxy. The optional Node host supports one match at a time.

## Credits

All characters, factions, maps and music are original to Bannerfall. See [Art direction and asset inventory](ART.md). The local PeerJS 1.5.5 browser bundle is covered by its [MIT license](src/vendor/peerjs.LICENSE.txt). Font licenses for [Cinzel](assets/fonts/cinzel-LICENSE.txt), [Alegreya](assets/fonts/alegreya-LICENSE.txt) and [Alegreya Sans](assets/fonts/alegreya-sans-LICENSE.txt) are included.
