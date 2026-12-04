import type { LocalPlayerState } from "@/features/poke-lounge/contracts/game-state";
import { isBattleReadyPartySlot } from "@/features/poke-lounge/domain/player/player-helpers";

/**
 * The Pokemon the player leads with: the lead chosen in the party menu while it can battle,
 * otherwise the first party member, in slot order, that can.
 */
export function resolveLeadPartySlot(
  player: Pick<LocalPlayerState, "activePartySlotIndex" | "party"> | undefined,
): LocalPlayerState["party"][number] | undefined {
  if (!player) return undefined;
  const chosen = player.party.find(slot => slot.slotIndex === player.activePartySlotIndex);
  if (isBattleReadyPartySlot(chosen)) return chosen;
  return [...player.party].sort((a, b) => a.slotIndex - b.slotIndex).find(isBattleReadyPartySlot);
}
