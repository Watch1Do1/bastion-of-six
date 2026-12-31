import { describe, expect, it } from 'vitest';
import { createCharacter } from '../rules/character';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { itemAffixOverlays, itemCardModel, itemCardText, itemShowsAffixVisuals } from '../rules/itemCard';
import { ossuaryBonus, poisonDurationFor } from '../rules/affixEffects';
import type { Character, GameState, GeneratedGear, ItemInstance } from '../rules/types';

function hero(): Character {
  return createCharacter({
    id: 'chr_hero',
    name: 'Aldric',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 16, dex: 12, con: 14, int: 10, faith: 10, luk: 10 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
}

function company(): GameState {
  let state = createNewGame(13, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero() }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
  return state;
}

function gear(partial: Partial<GeneratedGear> & Pick<GeneratedGear, 'name' | 'affixes'>): GeneratedGear {
  return {
    baseId: 'base_battleaxe',
    itemLevel: 3,
    rarity: 'fine',
    unidentifiedName: 'Unknown Great Axe',
    category: 'weapon',
    reach: 'frontOnly',
    damageMin: 4,
    damageMax: 14,
    accuracyMod: -1,
    defenseMod: 0,
    hpBonus: 0,
    mpBonus: 0,
    poisonResist: 0,
    cursed: false,
    valueGold: 190,
    ...partial,
  };
}

function axe(identified: boolean, cursed = false): ItemInstance {
  return {
    instanceId: 'ossuary_axe',
    templateId: 'wpn_battleaxe',
    isIdentified: identified,
    quantity: 1,
    generated: gear({
      name: cursed ? 'Ill-Omened Honed Battleaxe of the Ossuary' : 'Honed Battleaxe of the Ossuary',
      cursed,
      curseNote: cursed ? 'The haft clings.' : undefined,
      affixes: [
        { id: 'pre_honed', label: 'Honed', kind: 'prefix', stat: 'damage', value: 2 },
        { id: 'suf_ossuary', label: 'of the Ossuary', kind: 'suffix', stat: 'damage', value: 1 },
      ],
    }),
  };
}

describe('v13 item cards', () => {
  it('hides every stat and affix line on an unidentified card', () => {
    const owner = hero();
    const item = axe(false);
    const model = itemCardModel(item, owner);
    const text = itemCardText(model);
    expect(model.name).toBe('Unknown Great Axe');
    expect(model.unknownLine).toBe('Unknown properties');
    expect(model.stats).toEqual([]);
    expect(model.affixLines).toEqual([]);
    expect(model.flavorLines).toEqual([]);
    expect(model.comparison).toBeNull();
    expect(text).not.toMatch(/Honed|Ossuary|Damage|Accuracy|gold|Weight/i);
    expect(model.overlays).toEqual(['pre_honed', 'suf_ossuary']);
  });

  it('shows the identified card, suffix flavor, and a slot comparison', () => {
    const owner = hero();
    const item = axe(true);
    owner.inventory.push(item);
    const model = itemCardModel(item, owner);
    expect(model.name).toBe('Honed Battleaxe of the Ossuary');
    expect(model.affixCount).toBe(2);
    expect(model.nameTone).toBe('two');
    expect(model.stats.join(' ')).toMatch(/Damage 4–14/);
    expect(model.stats.join(' ')).toMatch(/Both hands/);
    expect(model.stats.join(' ')).toMatch(/Hallway accuracy/);
    expect(model.stats.join(' ')).toMatch(/Room damage/);
    expect(model.affixLines.some((line) => line.startsWith('Honed'))).toBe(true);
    expect(model.flavorLines).toContain('+2 damage against the undead');
    expect(model.comparison).toMatch(/vs\. Short Sword/);
  });

  it('renders a cursed piece with no affix overlays until it is identified', () => {
    const hidden = axe(false, true);
    const shown = axe(true, true);
    expect(itemShowsAffixVisuals(hidden)).toBe(false);
    expect(itemAffixOverlays(hidden)).toEqual([]);
    expect(itemCardModel(hidden, hero()).overlays).toEqual([]);
    expect(itemShowsAffixVisuals(shown)).toBe(true);
    expect(itemAffixOverlays(shown)).toEqual(['pre_honed', 'suf_ossuary']);
  });

  it('lets the player equip an unidentified piece', () => {
    let state = company();
    const owner = state.party.find((slot) => slot?.name === 'Aldric')!;
    owner.inventory.push({
      instanceId: 'unknown_axe',
      templateId: 'wpn_battleaxe',
      isIdentified: false,
      quantity: 1,
      generated: gear({ name: 'Battleaxe', affixes: [] }),
    });
    state = applyAction(state, { type: 'EQUIP', characterId: owner.id, instanceId: 'unknown_axe' }).state;
    const after = state.party.find((slot) => slot?.name === 'Aldric')!;
    expect(after.equipment.mainHand).toBe('unknown_axe');
    expect(state.equipNotice).toBeNull();
  });

  it('adds ossuary damage against the undead and shortens venomward poison', () => {
    const owner = hero();
    const weapon = axe(true);
    owner.inventory.push(weapon);
    owner.equipment.mainHand = weapon.instanceId;
    expect(ossuaryBonus(owner, true)).toBe(2);
    expect(ossuaryBonus(owner, false)).toBe(0);

    const mail: ItemInstance = {
      instanceId: 'venom_mail',
      templateId: 'arm_leather',
      isIdentified: true,
      quantity: 1,
      generated: {
        ...gear({
          name: 'Leather Armor of Venomward',
          baseId: 'base_leather',
          category: 'armor',
          unidentifiedName: 'Unknown Hide',
          damageMin: 0,
          damageMax: 0,
          affixes: [{ id: 'suf_venomward', label: 'of Venomward', kind: 'suffix', stat: 'poisonResist', value: 1 }],
        }),
        poisonResist: 1,
      },
    };
    owner.inventory.push(mail);
    owner.equipment.armor = mail.instanceId;
    expect(poisonDurationFor(owner, 12)).toBe(10);
    expect(itemCardModel(mail, owner).flavorLines).toContain('Poison that takes hold fades 2 sooner');
  });
});
