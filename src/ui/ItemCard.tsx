import { useState } from 'react';
import { itemIsGear } from '../rules/gear';
import { equippedTag, wornSlotOf } from '../rules/equip';
import { itemCardModel } from '../rules/itemCard';
import { findMember, partyMembers } from '../rules/party';
import type { Character, GameAction, GameState, ItemInstance } from '../rules/types';
import { ItemArt } from './ItemArt';

function locate(state: GameState, instanceId: string): { item: ItemInstance; owner: Character | null } | null {
  for (const member of partyMembers(state.party)) {
    const item = member.inventory.find((piece) => piece.instanceId === instanceId);
    if (item) return { item, owner: member };
  }
  const lootItem = state.loot?.items.find((piece) => piece.instanceId === instanceId);
  if (lootItem) return { item: lootItem, owner: null };
  return null;
}

export function ItemCard({
  state,
  act,
  instanceId,
  comparerId,
  onClose,
}: {
  state: GameState;
  act: (action: GameAction) => void;
  instanceId: string;
  comparerId: string | null;
  onClose: () => void;
}) {
  const found = locate(state, instanceId);
  const comparer = findMember(state.party, comparerId) ?? found?.owner ?? partyMembers(state.party)[0] ?? null;
  const [giveTo, setGiveTo] = useState(
    partyMembers(state.party).find((member) => member.id !== found?.owner?.id && !member.dead)?.id ?? '',
  );
  if (!found) return null;
  const { item, owner } = found;
  const model = itemCardModel(item, comparer, owner);
  const worn = owner ? wornSlotOf(owner, item.instanceId) : null;
  const tag = owner ? equippedTag(owner, item.instanceId) : null;
  const canManage = state.screen === 'town' || state.screen === 'dungeon' || state.screen === 'camp' || state.screen === 'loot';
  const others = partyMembers(state.party).filter((member) => member.id !== owner?.id && !member.dead);

  return (
    <div className="overlay item-card-overlay" onClick={onClose}>
      <div
        className={`item-card parchment tone-${model.nameTone}`}
        role="dialog"
        aria-label={model.name}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="item-card-art">
          <ItemArt item={item} size="lg" />
        </div>
        <div className="item-card-body">
          <h2 className={`item-card-name tone-${model.nameTone}`}>{model.name}</h2>
          {tag && <span className="equip-slot-tag">{tag}</span>}
          {model.unknownLine && <p className="item-card-unknown">{model.unknownLine}</p>}
          {model.stats.length > 0 && (
            <ul className="item-card-stats">
              {model.stats.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {model.affixLines.length > 0 && (
            <ul className="item-card-affixes">
              {model.affixLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {model.flavorLines.length > 0 && (
            <ul className="item-card-flavor">
              {model.flavorLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {model.comparison && <p className="item-card-compare">{model.comparison}</p>}
          <div className="item-card-actions">
            {canManage && owner && worn && (
              <button onClick={() => act({ type: 'UNEQUIP', characterId: owner.id, slot: worn })}>Unequip</button>
            )}
            {canManage && itemIsGear(item) && !worn && owner && (
              <button
                className="primary"
                onClick={() => act({ type: 'EQUIP', characterId: owner.id, instanceId: item.instanceId })}
              >
                Equip
              </button>
            )}
            {canManage && itemIsGear(item) && !owner && state.loot && comparer && (
              <button
                className="primary"
                onClick={() => {
                  if (!state.loot?.assignments[item.instanceId]) {
                    act({ type: 'LOOT_ASSIGN', instanceId: item.instanceId, characterId: comparer.id });
                  }
                  act({ type: 'LOOT_EQUIP', instanceId: item.instanceId });
                }}
              >
                Equip
              </button>
            )}
            {canManage && owner && others.length > 0 && (
              <>
                <select value={giveTo} onChange={(event) => setGiveTo(event.target.value)} aria-label="Give to">
                  {others.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
                <button
                  disabled={!giveTo}
                  onClick={() => act({ type: 'GIVE_ITEM', fromId: owner.id, toId: giveTo, instanceId: item.instanceId })}
                >
                  Give
                </button>
              </>
            )}
            <button onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
}
