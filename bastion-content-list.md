# Bastion of Six — Spells, Monsters, and Gear

Readable reference for the Sunken Ossuary layer. Promotion spells and second-discipline access are listed as hooks only.

Playable spells: 48. Monster types: 15.

## Spells

### Mage

| Spell | Level | Mana | Use | Role | Tags | Target | Effect |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Find the Seam | 1 | 3 | utility | Detection | detect | dungeon | Reveal hidden doors on the automap for a short time. |
| Firebolt | 1 | 4 | combat | Damage | damage | singleEnemy | A lance of flame against one foe. |
| Identify | 1 | 3 | utility | Lore | identify | self | Read the true name and temper of one carried item. |
| Light | 1 | 2 | utility | Light | light | dungeon | Push back the dark for a stretch of corridors. |
| Frostbind | 2 | 5 | combat | Control | damage, control | singleEnemy | Ice shards that slow a foe. |
| Sense the Snare | 2 | 3 | utility | Detection | detect | dungeon | Mark armed traps on the automap and steady the next disarm. |
| Drowse | 3 | 5 | combat | Control | control | singleEnemy | Lull one living foe to sleep until struck. |
| Ember Sweep | 3 | 7 | combat | Damage | damage | enemyGroup | A low sheet of fire across the enemy rank. |
| Lasting Lantern | 4 | 5 | utility | Light | light | dungeon | A steadier lantern that holds the dark back for a long march. |
| Stonebind | 5 | 6 | combat | Control | control | singleEnemy | Lock a foe in place so they lose their next actions. |

### Cleric

| Spell | Level | Mana | Use | Role | Tags | Target | Effect |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cure Poison | 1 | 3 | both | Cure | cure | singleAlly | Draw venom from a companion. |
| Minor Heal | 1 | 2 | both | Healing | heal | singleAlly | A small restoration of flesh. |
| Bless | 2 | 4 | combat | Protection | buff | party | Steady the party’s aim for a few rounds. |
| Heal | 2 | 6 | both | Healing | heal | singleAlly | A stronger mending prayer. |
| Smite | 3 | 5 | combat | Holy | damage, holy | singleEnemy | Sacred force, harsher against the undead. |
| Ward Against Venom | 3 | 4 | both | Protection | resist, buff | party | A quiet blessing that turns aside poison for a while. |
| Mend the Company | 4 | 8 | both | Healing | heal | party | A shared prayer that closes lesser wounds across the company. |
| Kindle the Fallen | 4 | 14 | utility | Healing | revive, heal | singleAlly | Call a fallen companion back. Outside combat only. They rise at low health, weakened until they rest. |
| Rebuke the Restless | 4 | 6 | combat | Holy | damage, holy, control | enemyGroup | Holy pressure that scorches undead and unsettles the living. |
| Read the Unseen | 5 | 3 | utility | Detection | detect | dungeon | Sense hidden caches and name which carried pieces are touched by magic. |
| Sanctuary | 5 | 6 | combat | Protection | ward, buff | party | Raise the company’s Defense for a few rounds. |

### Aether

| Spell | Level | Mana | Use | Role | Tags | Target | Effect |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Aether Lantern | 1 | 4 | utility | Light | light, detect | dungeon | Light the way and sense hidden seams in the stone. |
| Arcane Ward | 1 | 5 | combat | Ward | ward | singleAlly | A kinetic shell that raises Defense. |
| Force Bolt | 1 | 4 | combat | Damage | damage | singleEnemy | A kinetic bolt that ignores armor’s comfort. |
| Blink Swap | 2 | 3 | both | Spatial | swap | party | Trade two chosen party slots in a blink of space. |
| Rift Pulse | 3 | 7 | combat | Damage | damage | enemyGroup | A pressure wave that strikes every foe in the rank. |
| True Sight | 3 | 5 | utility | Detection | detect | dungeon | See hidden doors, armed traps, and nearby caches at once. |
| Phase Step | 4 | 4 | combat | Ward | ward | self | Slip half a pace out of the blow and raise your own Defense. |
| Spatial Anchor | 4 | 6 | combat | Control | control | singleEnemy | Pin a foe to one point in the corridor. |
| Starlit Corridor | 5 | 5 | utility | Light | light | dungeon | Hang a cold star-light that lasts through a long descent. |

### Verdant

| Spell | Level | Mana | Use | Role | Tags | Target | Effect |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Barkskin | 1 | 4 | combat | Ward | ward | singleAlly | Harden an ally’s skin like living bark. |
| Briar Lash | 1 | 4 | combat | Damage | damage | singleEnemy | Thorny vines whip one foe. |
| Verdant Bloom | 1 | 3 | both | Healing | heal | singleAlly | Call a brief surge of living growth to close a wound. |
| Entangle | 2 | 5 | combat | Control | control | singleEnemy | Roots catch a foe and slow their next strikes. |
| Sap Mend | 2 | 3 | both | Cure | cure | singleAlly | Draw venom out through living sap. |
| Living Pulse | 3 | 5 | both | Healing | regen, heal | singleAlly | Set a slow growth that mends an ally over several rounds. |
| Venom Thorn | 3 | 5 | combat | Damage | damage, debuff | singleEnemy | A poisoned thorn. The undead shrug the venom off. |
| Grove Shelter | 4 | 6 | combat | Ward | ward | party | Living cover that raises the company’s Defense. |
| Deep Root | 5 | 7 | both | Healing | heal, regen | singleAlly | A deep mend, then a lingering pulse of growth. |

### Umbral

| Spell | Level | Mana | Use | Role | Tags | Target | Effect |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mind Hush | 1 | 4 | combat | Control | damage, control | singleEnemy | Cloud a foe’s timing and slow their next strikes. |
| Night Eye | 1 | 3 | utility | Light | light | dungeon | Let the dark itself show the corridor ahead. |
| Shade Bolt | 1 | 4 | combat | Damage | damage | singleEnemy | A lance of gathered dark against one foe. |
| Dread Whisper | 2 | 4 | combat | Control | debuff, control | singleEnemy | A whispered fear that spoils a foe’s aim. |
| Shadow Step | 2 | 3 | both | Spatial | swap | party | Trade two chosen companions through a fold of shadow. |
| Hex of Quiet | 3 | 5 | combat | Control | control | singleEnemy | A sleeping hex. Undead do not dream, and do not fall. |
| Veil of Quiet | 3 | 5 | combat | Debuff | debuff | enemyGroup | Thin the enemy’s notice so their blows land softer. |
| Gloom Sight | 4 | 4 | utility | Detection | light, detect | dungeon | See farther in the dark and notice armed traps. |
| Wither | 5 | 6 | combat | Debuff | damage, debuff | singleEnemy | Drain a foe’s strength and leave their aim unsteady. |

### Promotion hooks

- Lay Hands (paladin, level 10): A paladin’s small healing touch. Held for promotion.
- Sacred Ward (paladin, level 10): A paladin’s brief holy guard. Held for promotion.

Dual-discipline elves later pay 1 extra mana, or cast the second list at reduced power. That access is not granted in this layer.

## Monsters

| Monster | Category | Defense | HP | Damage | Special | XP | Loot |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Crypt Rat | beast | 11 | 8 | 1–3 | Pack hunters. A second rat in the fight adds a little bite. | 10 | Mostly a purse. Gear turns up now and then. |
| Ossuary Wolf | beast | 12 | 14 | 2–5 | Fast pack hunter. Extra wolves make the bite worse. | 16 | Hides and a few coins. |
| Goblin Scout | humanoid | 12 | 12 | 2–5 | A plain skirmisher with a short blade. | 14 | Often carries a few coins. |
| Road Bandit | humanoid | 13 | 16 | 2–6 | A tougher humanoid who fights for the purse. | 18 | Better coin than goblins. Gear still uncommon. |
| Rattling Skeleton | undead | 13 | 14 | 2–6 | Undead. Ignores poison and sleep. Holy harm bites harder. | 18 | Bone dust and a little coin. |
| Ossuary Orc | humanoid | 14 | 20 | 3–7 | A heavy humanoid with a hard swing. | 26 | Deeper purses. Occasional gear. |
| Bone Cultist | humanoid | 13 | 16 | 3–6 | Sometimes hurls a bone-bolt instead of striking. | 24 | Ritual scraps and coin. |
| Grave Ghoul | undead | 14 | 22 | 3–8 | Undead. A hit can chill and slow a companion. Holy harm bites harder. | 30 | Grave goods, rarely. |
| Vault Spider | beast | 13 | 15 | 2–5 | A hit can poison. Fast, and hard to pin. | 22 | Little coin. Venom is the real threat. |
| Plated Skeleton | undead | 16 | 26 | 3–8 | Armored undead. High Defense. Ignores poison and sleep. Weak to holy harm. | 34 | Old mail sometimes survives the fall. |
| Cinder Wisp | magical | 14 | 18 | 3–7 | A magical spark. Hits can add a shock of extra harm. | 32 | Sometimes leaves a charged trinket. |
| Ossuary Reliquary | constructed | 16 | 30 | 3–7 | A slow construct with thick Defense. | 36 | Worked stone and fittings. |
| Barrow Wight | undead | 15 | 28 | 4–9 | Undead. A hit drinks a little life back. Weak to holy harm. | 40 | Barrow coin and rare grave-gear. |
| Fallen Knight | undead | 16 | 32 | 4–10 | A heavy undead blade. Ignores poison and sleep. Weak to holy harm. | 44 | The best ordinary chance at arms. |
| Warden of the Ossuary | boss | 12 | 136 | 16–23 | Boss undead. Sweeps every hero in the front rank, and a lighter blow carries into the back rank. Drains once from the deepest wound. Near half health, calls one skeleton. Parties of one to four face 136 hit points. A party of five faces 180 hit points and still calls only that one skeleton. A party of six faces 228 hit points, and the Warden calls a second skeleton near a quarter health. Weak to holy harm. | 240 | The Warden’s coffer always holds a good piece, and can hold a relic. |

### Floor encounter tables

Floor 1:
- rat, rat
- goblin
- skeleton
- wolf
- bandit
- goblin, rat
- wolf, rat

Floor 2:
- orc
- cultist, cultist
- ghoul
- spider
- bandit, wolf
- orc, skeleton
- spider, spider

Floor 3:
- wight
- plated
- spider, spider
- wisp
- cultist, ghoul
- reliquary
- knight
- wight, ghoul

Party size, locked when the expedition starts, changes how many monsters appear and how often in ordinary fights. Monster stats stay fixed. The Warden keeps the same Defense, Accuracy, and damage for every party. A party of five faces more hit points. A party of six faces still more hit points and a second summoned skeleton.

Hearthwatch buildings: The Lantern Lodge (Lodge), The Stillwater Sanctum (Sanctum), The Brass Needle (Outfitter), The Sixfold Hall (Mentors' Hall), The Gilded Flagon (Tavern). Unknown gear is named at The Brass Needle or with Identify. Breaking a curse costs 70 gold, and the owner keeps the cleansed piece. Mercenary recovery stays at the Sanctum. The Sanctum no longer raises the fallen for a flat fee.

## Light and walls

Unlit sight reaches 2 tiles. Durations count exploration steps only.

| Source | Reach | Steps | Warning at | Look |
| --- | --- | --- | --- | --- |
| Pitch Torch | 3 | 40 | 8 | Warm, a little murky |
| Light | 4 | 48 | 8 | Warm and clear |
| Lasting Lantern | 5 | 96 | 12 | Warm and clear |
| Aether Lantern | 5 | 40 | 8 | Cool-warm |
| Starlit Corridor | 5 | 90 | 12 | Cool starlight |
| Night Eye | 4 | 36 | 6 | Cool darkvision |
| Gloom Sight | 5 | 40 | 8 | Cool darkvision |

New heroes start with two Pitch Torches. The Brass Needle sells more. A hired Scout carries one.

Floor walls: Ossuary Clay, Barrow Brick, Warden Stone.

## Spell Book

The book keeps five tabs in a fixed order: Attack, Control, Restore, Guard, Explore. Combat quick slots are the fast cast. Every other spell is chosen in the book, which then enters the normal targeting flow. Quick slots can be changed only outside combat. Spells that cannot be cast right now stay visible and marked unavailable.

## Hit points, hallways, and surprise

Starting HP is the class or discipline base plus the Constitution modifier. Each later level rolls that class die, keeps at least about 40% of the die, adds the Constitution modifier, and never gains less than 1. The roll is stored on the character.

Hallway tiles let only the front three strike in ordinary melee. A spear or staff can thrust from the back rank. Back ranks can still use a ranged weapon, a spell, an item, or Defend. Rooms allow melee from any slot. A Greatsword or Battleaxe hits harder in a room and is less accurate in a hallway. The wielder can draw a one-handed backup. The Brass Needle sells a Spear, a Greatsword, a Battleaxe, and a Sling, and martial heroes start with a Sling.

A torch takes one hand. The torchbearer cannot use a two-handed weapon, a bow, or a shield while holding it. Light spells need no hand. Without light, the party fights at −4 Accuracy.

Camp only in a room. One living companion may stand watch: the watcher recovers less, and the ambush chance is halved. A lone hero can rest with no watch. A mana dish returns its camp mana when camp begins, while the meal still lasts. Trap poison fades after 12 exploration steps, or when camp ends, or at the Lodge.

At 0 HP a companion is Fallen. They stay in the party and take no turns. A fallen member in the front moves to an empty back slot only while someone still stands. Living members keep their places. Healing and camping do not raise them. Kindle the Fallen, or a Stillwater Draught from The Stillwater Sanctum, brings them back at low HP and weakened until they rest. Clerics and Menders both learn Kindle the Fallen at level 4. If the hero is still fallen when the expedition ends, the hero is carried home and loses gold and loot found on that expedition. Experience and gear brought in are kept.

Ordinary fights can surprise either side, about 10% each way before modifiers. A Scout or a Rogue improves the party's odds. Exploring without light makes an enemy surprise more likely. The surprised side loses its first turn. The Warden fight has no surprise.

Combat playback shows one action at a time. Normal is 550 ms to announce the actor, 500 ms to show the target, and 850 ms to hold the result. Fast is 280 / 240 / 420. Step by step waits for Space or a click.

## Generated gear

Common pieces have no affixes. Fine pieces carry one or two. Rare pieces carry several and a generated name. Relics are hand-made.
Accuracy affixes stay at +1, and generated weapons cap Accuracy at +2.

Bases: Dagger, Short Sword, Mace, Spear, Greatsword, Battleaxe, Shortbow, Aether Wand, Leather Armor, Chain Shirt, Buckler, Kite Shield.

Affixes: Honed (damage), Heavy (damage), True-Edged (accuracy), Warded (defense), Close-Banded (defense), Vital (hp), of the Ossuary (damage), of Warding (defense), of Vigor (hp), of Focus (mp), of Venomward (poisonResist), of the Steady Hand (accuracy).

Relics:
- Warden Blade: Damage 5–12, Accuracy +1, HP +2. The last blade the Warden trusted. It still remembers the stair.
- Warden Mail: Defense +6, HP +4. Rings taken from the Warden’s watch. They sit cold and sure.
- Hearthwatch Aegis: A town shield carried down and never carried back up.

Most ordinary fights leave gold or a draught. Equipment turns up about once every 5 to 7 fights. If the first fights find nothing, fight 3 grants a piece, and a tenth fight without gear always yields one. A gear find arrives in a coffer. Room chests remain a strong source. The Warden always leaves at least one good piece. Shop pieces and generated bases share the same damage, Accuracy, Defense, and price. A Dagger is Accuracy +2. A Chain Shirt has no Accuracy penalty. Shop relics and generated relics share the same combat stats.

## Formation, attributes, and arts

The hero leads the company and may stand in any of the six slots. While the hero stands in the front row, every party member gains +1 Accuracy. Combat notes and the fight log show that leadership. With companions, casters default toward the back. The back rank has no Defense penalty. A new Mage starts with three healing potions. Other new heroes start with two.

Each attribute starts at 8. Creation spends 24 points. Scores above 13 cost more, and creation stops at 16 before race. Humans add +2 total: +2 to one attribute, or +1 to two. Elves gain +2 DEX and +2 INT, and lose 2 STR and 2 CON. The hard cap is 18. Ordinary levels grant no attribute points. Luck helps trap work, shrugging off poison, chill, and drain, and a small lift to found gear. Luck adds half its modifier, rounded down, to a chest disarm. Luck does not improve critical hits. Old saves keep their scores, clamped to 18, and may take one free respec at The Sixfold Hall.

Walking restores no hit points. Mana returns at 0.4% of maximum mana per step. Fractions accumulate, and there is no 1-point minimum. A meal’s mana bonus applies to that recovery. Healing cast outside combat uses the same level bonus as healing in combat.

The company may try to flee once each round. A failed retreat costs the acting companion’s turn. Defend lasts until that companion’s next turn. Every member receives the same experience from a fight. Scaled fights pay from the unscaled group. Wandering fights also offset the encounter rate, so each character earns about the same experience per step at every party size. A typical playthrough walks 72 steps on floor 1, 80 on floor 2, and 76 on floor 3, fights the fixed encounter on each floor, and then faces the Warden. That route reaches the Warden around level 5 or 6 and finishes the dungeon around level 6 or 7. Level 2 needs 70 XP, level 3 needs 200, level 4 needs 380, level 5 needs 600, level 6 needs 740, level 7 needs 1000, level 8 needs 1280, and level 9 needs 1600. Level 9 is the highest rank until promotion rites open. Experience past that does not raise the level, and the sheet and Mentors’ Hall show max level. Existing saves keep the level they already earned, including a save already past 9. The Warden and other unscaled fights pay in full. A skeleton called up by the Warden gives no experience.

Fighters and Rogues learn arts that spend no mana. Each art’s current numbers are shown in combat, and an art that cannot be used from that slot stays disabled with the reason. Opening bolts were eased so a new Mage is closer to the other callings: Firebolt, Force Bolt, Briar Lash, and Shade Bolt now start from 5. Verdant Bloom starts from 8. Weapon damage grows a little faster with level.

| Art | Class | Level | Uses | Effect |
| --- | --- | --- | --- | --- |
| Hold Fast | Fighter | 1 | 2 per fight | A harder guard than Defend. +5 Defense at level 1, rising by 1 every two levels, until the next turn |
| Sundering Blow | Fighter | 3 | 1 per fight | A melee blow with extra damage equal to 4 plus level. Hallway rank rules still apply |
| Stand Between | Fighter | 5 | 1 per fight | Until the next turn, blows aimed at an adjacent ally land on the Fighter, who also gains Defense |
| Low Cut | Rogue | 1 | 2 per fight | A melee cut. Grave-oil bites for 1 plus half level, rounded down, each round for 3 rounds |
| Set the Ambush | Rogue | 3 | 1 per fight | An attack with a small damage bonus. If it connects, the next strike is a critical hit |
| Open the Guard | Rogue | 5 | 1 per fight | An attack that lowers the foe’s Defense by 2. The next hit against that foe is a critical hit |

Promotion paths and auras are shown on the character sheet and at The Sixfold Hall, and marked as coming later. Human paths: Knight or Paladin, High Priest or Inquisitor, Archmage or Chronomancer, Master Thief or Assassin. An elf later adds a second discipline. Hybrid directions are Aether + Verdant, Aether + Umbral, and Verdant + Umbral. Auras will touch the 2×3 neighbors: beside you, and the slot in front or behind.

## Tavern fare

No dish is strictly worse than a cheaper one. The quiet effects are:

| Fare | Price | Quiet effect |
| --- | --- | --- |
| Lantern Tea | 4 | Mana returns a little sooner while walking, and camp starts with 2 mana |
| Hearthwatch Cider | 5 | Defense +1 |
| Brown Bread and Soft Cheese | 6 | Trap work +1 |
| Ossuary Dark Stout | 6 | Accuracy +1 |
| Honeyed Mead | 7 | Mana returns sooner while walking, and camp starts with 4 mana |
| Spiced Mulled Wine | 8 | Defense +1, mana returns a touch sooner, and camp starts with 2 mana |
| Pickled River Roots | 8 | Trap work +2 |
| Mushroom-and-Barley Stew | 10 | Defense +1 and trap work +1 |
| Smoked Ossuary Trout | 11 | Mana returns sooner while walking than Honeyed Mead, and camp starts with 6 mana |
| Roast Boar Plate | 14 | Accuracy +1 and Defense +1 |

Combat equipment chances:
- combat_f1_beast: gear 10% per fight, consumable coffer 18% when no gear drops
- combat_f1_humanoid: gear 11% per fight, consumable coffer 20% when no gear drops
- combat_f1_undead: gear 11% per fight, consumable coffer 20% when no gear drops
- combat_f1_magical: gear 10% per fight, consumable coffer 18% when no gear drops
- combat_f1_constructed: gear 10% per fight, consumable coffer 18% when no gear drops
- combat_f2_beast: gear 11% per fight, consumable coffer 20% when no gear drops
- combat_f2_humanoid: gear 12% per fight, consumable coffer 22% when no gear drops
- combat_f2_undead: gear 12% per fight, consumable coffer 22% when no gear drops
- combat_f2_magical: gear 11% per fight, consumable coffer 20% when no gear drops
- combat_f2_constructed: gear 11% per fight, consumable coffer 20% when no gear drops
- combat_f3_beast: gear 12% per fight, consumable coffer 22% when no gear drops
- combat_f3_humanoid: gear 13% per fight, consumable coffer 24% when no gear drops
- combat_f3_undead: gear 13% per fight, consumable coffer 24% when no gear drops
- combat_f3_magical: gear 12% per fight, consumable coffer 22% when no gear drops
- combat_f3_constructed: gear 12% per fight, consumable coffer 22% when no gear drops
- combat_boss: always a coffer with at least one fine or better piece

Chest and cache gear chances:
- chest_f1: gear 70%
- chest_f2: gear 75%
- chest_f3: gear 80%
- cache_f1: gear 45%
- cache_f2: gear 50%
- cache_f3: gear 55%
