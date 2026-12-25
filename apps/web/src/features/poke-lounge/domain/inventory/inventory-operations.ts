import type { ConsumeInventoryItemResult, LocalPlayerState } from "../../contracts/game-state";

import type { PlayerChange } from "../player/player-change";

import { isPositiveInteger } from "../player/player-helpers";

export function consumeInventoryItem(
  localPlayer: LocalPlayerState,
  itemId: string,
  quantity: number,
): PlayerChange<ConsumeInventoryItemResult> {
  if (!isPositiveInteger(quantity)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-quantity" },
    };
  }
  const currentQuantity = localPlayer.inventory[itemId] ?? 0;
  if (currentQuantity < quantity) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "insufficient-quantity" },
    };
  }
  const nextQuantity = currentQuantity - quantity;
  const nextInventory = { ...localPlayer.inventory };
  if (nextQuantity > 0) {
    nextInventory[itemId] = nextQuantity;
  } else {
    delete nextInventory[itemId];
  }
  return {
    player: {
      ...localPlayer,
      inventory: nextInventory,
    },
    changed: true,
    result: { ok: true },
  };
}
