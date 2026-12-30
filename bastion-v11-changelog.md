# Bastion of Six v11

Balance and fix round on top of v10.

## Warden

Base numbers changed for every party size, because a harder sweep alone collapsed parties of three:

- Hit points 176 → 136
- Defense 15 → 12
- Damage 15–22 → 16–23
- Back-rank sweep carry 0.2 → 0.22
- Accuracy stays 9

Parties of one to four face those base stats. A party of five faces 180 hit points and only the half-health skeleton. A party of six faces 228 hit points, and the Warden calls a second skeleton near a quarter health, in addition to the half-health summon.

At level 6, a full party wins about 90 of 100. A party of three averages about 12 rounds. Some losing fights still run near 30 rounds when healing keeps the company standing.

`npm run sim:warden -- 6 100` reruns the 100-trial check.

## Company

- While the hero stands in the front row, every party member gains +1 Accuracy. Combat notes and the fight log show it.
- A new Mage starts with three healing potions. Other new heroes still start with two.
- Level 9 is the highest rank until promotion rites open. The sheet and Mentors’ Hall show max level. Existing saves keep a level already past 9.
- Chain Shirt no longer has an Accuracy penalty.

## Tavern

Lantern Tea, Honeyed Mead, Spiced Mulled Wine, and Smoked Ossuary Trout still help mana while walking. While the meal lasts, camp also starts with a flat mana return: 2, 4, 2, and 6.

## Fixes

- Warden Blade and Warden Mail use the same combat stats in the shop list and the relic list.
- The wand is named Aether Wand in both lists.
- Blink Swap and Shadow Step ask for the two slots to trade.
- Trap poison fades after 12 exploration steps, when camp ends, or at the Lodge.
