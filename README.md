# Bastion of Six

A browser first-person grid dungeon crawler. This layer is solo, local, and playable start to finish: raise a hero, hire mercenaries in Hearthwatch, delve the Sunken Ossuary, camp, level, and save.

## Run

```bash
npm install
npm run dev
```

Open the URL Vite prints (default `http://localhost:3000`).

```bash
npm test
npm run build
npm run sim:warden -- 6 100
```

## Run locally on macOS

1. Install [Node.js LTS](https://nodejs.org/) (the macOS installer or `brew install node`).
2. Unzip `bastion-of-six-source.zip` and open Terminal in that folder.
3. Run:

```bash
npm install
npm run dev
```

4. Open the localhost URL Vite prints, usually `http://localhost:3000`.

To play the production build instead, unzip `bastion-of-six-build.zip` and serve that folder with any static server, for example:

```bash
npx --yes serve .
```

The production build uses relative asset paths (`base: './'`), so it works from any folder.

## Play

1. **New Hero** and raise one adventurer. A player may keep up to six heroes, each with a separate purse, pack, and mercenary roster. Switch heroes only in town. Humans choose Fighter, Cleric, Mage, or Rogue from class cards; Elves choose Aether, Verdant, or Umbral. Each card shows the role, key stats, starters, and the two later paths. Attributes are bought with 24 points. The hero leads the company and may stand in any slot.
2. In town, each building has a proper name and a small generic subtitle. Hearthwatch keeps **The Lantern Lodge** (Lodge: safe full recovery + save), **The Stillwater Sanctum** (Sanctum: healing, curse-breaking, and mercenary recovery), **The Brass Needle** (Outfitter: gear, supplies, and naming unknown items), **The Sixfold Hall** (Mentors' Hall: spend XP), and **The Gilded Flagon** (Tavern). The hero takes the stool. Hire mercenaries from a board that always offers a Guardian, Striker, Mender, and Scout near the hero’s level. A new hero can take two starter companions for no fee. A broke hero with no mercenaries can always get one free. Each mercenary has a one-time fee, a short backstory, and a stance: Aggressive, Balanced, or Cautious. Roster cap 8, field cap 5. Fallen mercenaries need a small Sanctum fee. The Stillwater Sanctum also sells a Stillwater Draught that raises a fallen companion outside combat. Dismissing one returns their gear. Relics stay with the hero.
3. Enter the **Sunken Ossuary**. WASD or arrows move and turn; Q/E strafe. Search, disarm, camp, and cast utility magic from the dungeon screen. A fielded Scout helps with traps. Without a light the party sees one square ahead, dimly. A Pitch Torch, sold at The Brass Needle and given to new heroes, opens about three tiles for 40 exploration steps. The torch takes one hand. Without light, the party fights at −4 Accuracy. Camp only in a room, and a posted watch lowers the ambush chance. Light spells last longer and reach farther; Night Eye and Gloom Sight stay cooler. Light spends only on steps, not while standing, turning, camping, or fighting. The heading shows the remaining steps, warns shortly before the light fades, and logs when it goes out. Each floor has its own wall set. The automap reveals a square once the party has stepped on it or seen it within the current light. The entrance stair climbs up to Hearthwatch. Standing on the stairs shows “Stairs up to Hearthwatch,” and the action is Climb to Hearthwatch. Stairs down and stairs up are marked in the 3D view and on the automap; stepping onto one asks before the party moves. **Party (P)** opens a parchment character sheet. Each character can pick a handwriting and a placeholder portrait. The sheet and combat controls both open the **Spell Book**. The book keeps a fixed role order, so a caster can learn where each spell lives. Keys 1–3 fire quick slots. Every other spell is cast from the book, which goes straight into targeting. Quick slots can be changed only outside combat. At 0 HP a companion is Fallen: they stay in the party, take no turns, and a fallen front member moves to an empty back slot while someone still stands. Healing and camping do not raise them. A Cleric who has reached level 4 can cast Kindle the Fallen outside combat, or the party can use a Stillwater Draught. Either leaves the companion at low HP and weakened until they rest. If the hero is still fallen when the expedition ends, or the whole party falls, the hero is carried home and loses gold and loot found on that expedition. Experience and gear brought in are kept. A fallen mercenary does not cost the hero that loot; one still fallen at the end needs the Sanctum recovery fee.
4. Combat is turn-based: d20 + capped Accuracy vs Defense. Natural 20 crits; natural 1 misses; missing by 1–2 glances. One action plays at a time, about 1.9 seconds by default: the actor, then the target, then the result. Options can set Fast or Step by step, where Space or a click advances. The banner, the highlighted actor, and the panel share one message. Before the hero acts, a short recap covers what happened since the last turn. The turn timer starts after playback finishes. When an ally is hit, the attacker is highlighted, the ally card shakes, a large damage number appears, and the HP bar drains. Commands are Attack, Spells, Item, Defend, and Flee. Fighters and Rogues also have a few arts that spend no mana. Each art’s effect is written under the buttons, and an art that cannot be used from that slot stays disabled with the reason. Click a foe in the view or the list to attack, or use Attack on the highlighted target. Choosing a spell starts a cast: enemy spells ask for a target, one living foe is taken at once, and self or company spells cast immediately. The chosen spell stays selected, and Attack does not replace it. Ally spells and draughts ask you to click a party card (or press its slot number). A turn timer defaults to 25 seconds; if it runs out with a spell and a target chosen, that spell is cast, otherwise the hero makes a basic attack. The log names the spell and the mana spent, or says the blow was a melee attack. Pause happens while Party or Options is open. The Spell Book keeps the turn timer running and visible. Options can change the timer, playback speed, and whether dice math is shown. The play-by-play sits on the right in plain language. After a fight, some foes leave a coffer. Inspect, disarm, or open it, then watch the spoils revealed one at a time and hand each piece to a companion. Every member receives the same experience from a fight. Scaled fights pay from the unscaled group, and wandering fights also offset the encounter rate, so each character earns about the same experience per step. The Warden and other unscaled fights pay in full. A skeleton called up by the Warden gives no experience.
5. Rooms hold chests, and some caches stay hidden until Search or Detect. Unknown gear can be named by the Identify spell in the field, or at The Brass Needle. The Stillwater Sanctum does not identify items. Stairs link three 16×16 floors. The Warden waits on floor 3.
6. Spell lists grow with level. The Spell Book groups spells by role in a fixed order. Spells that cannot be cast right now stay visible and marked unavailable. Most ordinary fights leave gold or a draught; equipment turns up about once every 5 to 7 fights, with an early find and a cap on long dry spells. Room chests remain a strong source, and the Warden always leaves a good piece. See `bastion-content-list.md` for every spell and monster.

Saves live in `localStorage` under `bastion-of-six-save-v1`.

## Architecture

- `src/data` — classes, spells, items, loot tables, monsters, maps, town stock
- `src/rules` — pure, serializable actions/events and combat math
- `src/render` — first-person canvas view and automap
- `src/ui` — React screens

The rules module is host-shaped on purpose: later co-op can treat `applyAction` as the authority, with other players filling the same party slots mercenaries use now. The played hero leads the company from whichever slot they occupy. Area and floor fix monster types and stats. Party size, locked when the expedition starts, changes only how many monsters appear and how often in ordinary fights. The Warden keeps the same Defense, Accuracy, and damage for every party. A company of five faces more hit points. A company of six faces still more hit points and a second summoned skeleton.

## This layer stubs

- Tavern LFG, chat, and capacity limits
- Promotions (Lv 10–12), second elf discipline, Dwarf/Halfling creation, auras (Lv 16). Paths and example auras are previewed only.
- Overworld travel and player-made dungeons
- Multiplayer
