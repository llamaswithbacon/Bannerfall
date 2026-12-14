# Bannerfall

A turn-based fantasy skirmish for one or two players. Lead Dawnspire or the Hollow Court, hire commanders, and meet your rival on a hex battlefield. Each game is a self-contained match.

**[Play the overworld](https://llamaswithbacon.github.io/Bannerfall/)** · **[Jump into a quick battle](https://llamaswithbacon.github.io/Bannerfall/#quick)** · [Download the game](https://github.com/llamaswithbacon/Bannerfall/archive/refs/heads/main.zip)

![Dawnspire and the Hollow Court face one another across the Shattered Vale](docs/vale.webp)

## Play with a friend

1. Open [Bannerfall](https://llamaswithbacon.github.io/Bannerfall/) in a modern browser. Open the menu at the top right or press **Esc**.
2. Choose **Private match → Host a match**. Select **Overworld** or **Quick battle**, pick your faction and battlefield, then choose **Create invite**.
3. Choose **Copy link** and send it privately to your opponent. They open it and choose **Join match**. If both players have the game open, **Copy code** also works. Paste the code into **Private match → Join a friend**.
4. Keep both tabs open. If a page refreshes, the game tries to reconnect. If the guest needs to change devices, wait for **Opponent away**, then use **Match details → Replace guest invite**. Closing the host tab ends a direct match.

The website serves the game files. One player's browser hosts each match. Only the first browser to join gets the guest seat. Direct games use [PeerJS](https://peerjs.com/docs/) for connection setup and a WebRTC data channel for game messages. Your network address may be visible to the other player. Share the invite only with someone you trust. Some networks restrict direct connections.

### Another way to host on Windows

If a direct connection fails, download and extract the game on a Windows x64 PC. Open **Host Private Match.cmd**. This optional launcher downloads and checks pinned versions of Node.js and cloudflared on first use. Once the browser opens, create an invitation and share the guest link from the game. Keep the command window open. The local host link printed in that window belongs to you.

The launcher uses a [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). Its HTTPS address is temporary and service availability can vary. Closing the command window ends the match. The host serves the game's allowlisted files and checks each order. This mode is also useful when the guest can only use a browser.

## Take your first turn

The first visit opens a solo overworld match. Your selected rider has a gold marker. Choose a destination to move as far as today's movement allows. On a touchscreen, tap once to preview the path and again to ride. Swipe sideways to pan a narrow map.

- **Start at home.** Choose **Town** to ride back to the gate. Build or expand one troop building per day. Buy troops for the visiting commander. Stocks grow every seven days.
- **Recruit a commander.** In the **Command hall**, a Pathfinder costs 1,100 gold and rides seven steps a day. A Spellweaver costs 1,300 gold and starts with 20 mana. Each arrives with a small army when you choose **Return to map**. Use the small portraits to switch riders.
- **Share an army.** Place two allied riders next to each other, open the selected commander's portrait, choose **Trade**, and use the sliders. Each commander must keep at least one troop.
- **Explore.** A chest gives 550 gold. A mine adds 250 gold per day until captured. A windmill restores three steps once per week. Defeat the shrine wardens to earn 800 gold and a relic that raises the winner's maximum mana by four.
- **End turn** passes control for all your commanders. Once both sides have acted, a new day brings 500 base gold, mine income and two mana per commander. Entering your town restores the visiting commander's mana.
- **Win the match.** Ride into an opposing commander to start a battle. Defeat every enemy commander, or hold the enemy town until the start of your next turn. Your surviving troops and unspent mana carry over. After 42 days the game ends in a draw.

![The two armies deployed for a quick battle in Sunfall Vale](docs/duel.webp)

## Fight a quick battle

Choose **Quick battle** in the menu. Play the computer on three difficulty levels, take turns on one device, or invite a friend. Choose **Ready-made** for six balanced stacks per side, or **Build towns** for a single pre-battle muster with four plots and 5,000 gold each.

The gold marker identifies the active stack. Select a highlighted hex to move, or choose a marked opponent to attack. Hover over a target to see expected losses. Ranged units must fight in melee when pinned by an adjacent enemy. Hover over the turn order or open a unit portrait to inspect it.

You can cast one commander spell per round before acting. **Wait** defers an action until later in the same round. **Defend** reduces troop damage by 40% until the stack acts again. Most units retaliate once each round. A battle that reaches the end of round 30 is a draw.

| Keys | Action |
| --- | --- |
| T, E | Visit town, end turn |
| S, W, D | Spellbook, wait, defend |
| I, L | Inspect active commander or troop, view log |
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

The last command creates an in-memory test room on loopback. Open the printed host URL, then use a separate browser profile for the guest. For a managed HTTPS host, set `BANNERFALL_ORIGIN` to the public origin and `BANNERFALL_PORT` to the loopback port behind the reverse proxy. The optional Node host supports one match at a time.

## Credits

All characters, factions, maps and music are original to Bannerfall. See [Art direction and asset inventory](ART.md). The local PeerJS 1.5.5 browser bundle is covered by its [MIT license](src/vendor/peerjs.LICENSE.txt). Font licenses for [Cinzel](assets/fonts/cinzel-LICENSE.txt), [Alegreya](assets/fonts/alegreya-LICENSE.txt) and [Alegreya Sans](assets/fonts/alegreya-sans-LICENSE.txt) are included.
