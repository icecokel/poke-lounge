import type { BattleAnimationCue } from "@poke-lounge/battle/battle-presentation";
import type { BattlePokemonStatus } from "./battle-types";

/**
 * The engine writes a status change back into the move that caused it, before the sentence that
 * reports it. Only a faint and the steps that carry their own status animation show at once.
 */
export function waitsForStatusMessage(
  shown: BattlePokemonStatus,
  next: BattlePokemonStatus,
  animation: BattleAnimationCue | undefined,
): boolean {
  return (
    shown !== next && next !== "fainted" && shown !== "fainted" && animation?.kind !== "status"
  );
}
