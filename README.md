# Bastion of Six

A browser first-person grid dungeon crawler. This layer is solo, local, and playable start to finish: raise a company, outfit in Hearthwatch, delve the Sunken Ossuary, camp, level, and save.

## Run

```bash
npm install
npm run dev
```

Open the URL Vite prints (default `http://localhost:3000`).

```bash
npm test
npm run build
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

1. **New Company** and raise up to six adventurers. Humans choose Fighter, Cleric, Mage, or Rogue from class cards; Elves choose Aether, Verdant, or Umbral. Each card shows the role, key stats, starters, and the two later paths. Slots 1–3 are the front row.
2. In town: Inn (safe full recovery + save), Temple, Store, Training Grounds, and **The Gilded Flagon**. One companion enters the tavern; the others wait outside. Order a named dish or drink — any small benefit lasts for the next expedition.
3. Enter the **Sunken Ossuary**. WASD or arrows move and turn; Q/E strafe. Search, disarm, camp, and cast utility magic from the dungeon screen. The entrance stair returns to Hearthwatch. Stairs down and stairs up are marked in the 3D view and on the automap; stepping onto one asks before the company moves. **Party (P)** opens a character sheet. **Spell Book (B)** lists known spells and quick-cast slots. Keys 1–3 fire exploration slots.
4. Combat is turn-based: d20 + capped Accuracy vs Defense. Natural 20 crits; natural 1 misses; missing by 1–2 glances. Each companion acts when their turn comes. Click a foe in the view or the list to attack, or use Attack on the highlighted target. Ally spells and draughts ask you to click a party card (or press its slot number). A turn timer defaults to 25 seconds; if it runs out, that companion makes a basic attack. Pause happens while Party, Spell Book, or Options is open, and Options can change or turn off the timer. The play-by-play sits on the right. Hits flash on the view with MISS, GLANCE, CRIT, or a damage number. After a fight, some foes leave a coffer. Inspect, disarm, or open it, then watch the spoils revealed one at a time and hand each piece to a companion.
5. Rooms hold chests, and some caches stay hidden until Search or Detect. Unknown gear can be identified by a Mage, the Store, or the Temple. Stairs link three 16×16 floors. The Warden waits on floor 3.
6. Spell lists grow with level. The Spell Book groups utility, mixed, and combat spells. Most ordinary fights leave gold or a draught; equipment turns up about once every 5 to 7 fights, with an early find and a cap on long dry spells. Room chests remain a strong source, and the Warden always leaves a good piece. See `bastion-content-list.md` for every spell and monster.

Saves live in `localStorage` under `bastion-of-six-save-v1`.

## Architecture

- `src/data` — classes, spells, items, loot tables, monsters, maps, town stock
- `src/rules` — pure, serializable actions/events and combat math
- `src/render` — first-person canvas view and automap
- `src/ui` — React screens

The rules module is host-shaped on purpose: later co-op can treat `applyAction` as the authority, with the leader issuing movement and everyone else casting, using items, and chatting.

## This layer stubs

- Tavern LFG, chat, and capacity limits
- Promotions (Lv 10–12), second elf discipline, Dwarf/Halfling creation, auras (Lv 16)
- Overworld travel and player-made dungeons
- Multiplayer
