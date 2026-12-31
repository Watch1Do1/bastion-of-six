import { xpToReach } from '../data/progression';
import { findMember, partyMembers } from './party';
import { partyLeader } from './leader';
import { pushLog } from './stateUtil';
import type { GameState, PartyChatMessage } from './types';

export function postChat(
  state: GameState,
  text: string,
  opts: { fromId?: string | null; kind?: PartyChatMessage['kind']; offer?: PartyChatMessage['offer']; offerOpen?: boolean; offerId?: string } = {},
): void {
  const from = opts.fromId ? findMember(state.party, opts.fromId) : null;
  const message: PartyChatMessage = {
    id: `chat_${state.partyChat?.length ?? 0}_${state.rngCursor}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    t: Date.now(),
    fromId: from?.id ?? opts.fromId ?? null,
    fromName: from?.name ?? (opts.kind === 'system' || !opts.fromId ? 'Party' : 'Companion'),
    text,
    kind: opts.kind ?? 'chat',
    offer: opts.offer,
    offerOpen: opts.offerOpen,
    offerId: opts.offerId,
  };
  state.partyChat = [...(state.partyChat ?? []), message].slice(-40);
}

export function closeOffers(state: GameState, offer: PartyChatMessage['offer'], resolved?: string): void {
  state.partyChat = (state.partyChat ?? []).map((message) =>
    message.offer === offer && message.offerOpen
      ? { ...message, offerOpen: false, resolved: resolved ?? message.resolved }
      : message,
  );
}

export function sendChat(state: GameState, text: string, fromId?: string): void {
  const trimmed = text.trim().slice(0, 180);
  if (!trimmed) return;
  const speaker = findMember(state.party, fromId ?? state.selectedCharacterId) ?? partyLeader(state.party);
  postChat(state, trimmed, { fromId: speaker?.id ?? null, kind: 'chat' });
}

export function noteReadyToTrain(state: GameState): void {
  for (const member of partyMembers(state.party)) {
    if (member.mercRole || member.dead) continue;
    if (member.level >= 9) continue;
    if (member.xp >= xpToReach(member.level + 1) && !member.fieldTrained) {
      const line = `${member.name} is ready to train.`;
      if (!state.log.some((entry) => entry.text === line)) {
        pushLog(state, line);
        postChat(state, line, { kind: 'system' });
      }
    }
  }
}
