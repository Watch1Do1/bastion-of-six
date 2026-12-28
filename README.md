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

1. **New Company** and raise up to six adventurers (Human Fighter, Cleric, Mage, Rogue, or Elf). Elves choose Aether, Verdant, or Umbral. Slots 1–3 are the front row.
2. In town: Inn (safe full recovery + save), Temple, Store, Training Grounds, and **The Gilded Flagon**. One companion enters the tavern; the others wait outside. Order a named dish or drink — any small benefit lasts for the next expedition.
3. Enter the **Sunken Ossuary**. WASD or arrows move and turn; Q/E strafe. Search, disarm, camp, and cast utility magic from the dungeon screen.
4. Combat is turn-based: d20 + capped Accuracy vs Defense. Natural 20 crits; natural 1 misses; missing by 1–2 glances. The log lists turn order, each roll, damage, and HP. After a fight, Continue shows the dungeon again.
5. Stairs link three 16×16 floors. The Warden waits on floor 3.

Saves live in `localStorage` under `bastion-of-six-save-v1`.

## Architecture

- `src/data` — classes, spells, items, monsters, maps, town stock
- `src/rules` — pure, serializable actions/events and combat math
- `src/render` — first-person canvas view and automap
- `src/ui` — React screens

The rules module is host-shaped on purpose: later co-op can treat `applyAction` as the authority, with the leader issuing movement and everyone else casting, using items, and chatting.

## This layer stubs

- Tavern LFG, chat, and capacity limits
- Promotions (Lv 10–12), second elf discipline, Dwarf/Halfling creation, auras (Lv 16)
- Overworld travel and player-made dungeons
- Multiplayer
