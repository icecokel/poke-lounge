import { PLAYER_PARTY_SLOT_COUNT } from "../player/player-types";
import { canPokemonBattle } from "./battle-logic";
import type { BattlePartySlot, BattlePokemon } from "./battle-types";

export const BATTLE_PARTY_SELECT_GRID = {
  columns: 3,
  rows: 2,
} as const;

export type BattlePartySelectionDirection = "up" | "down" | "left" | "right";

export interface BattlePartySlotView {
  slotIndex: number;
  pokemon: BattlePokemon | null;
  isSelected: boolean;
  isCurrent: boolean;
  isFainted: boolean;
  isEmpty: boolean;
  canSwitch: boolean;
}

export function getFirstSwitchableBattlePartySlotIndex(
  party: BattlePartySlot[],
  activePartySlotIndex: number,
): number {
  return (
    party.find(function findItem(slot) {
      return (
        slot.slotIndex !== activePartySlotIndex &&
        slot.pokemon !== null &&
        canPokemonBattle(slot.pokemon)
      );
    })?.slotIndex ?? activePartySlotIndex
  );
}

export function createBattlePartySlotViews({
  activePartySlotIndex,
  party,
  selectedPartySlotIndex,
}: {
  activePartySlotIndex: number;
  party: BattlePartySlot[];
  selectedPartySlotIndex: number;
}): BattlePartySlotView[] {
  return Array.from({ length: PLAYER_PARTY_SLOT_COUNT }, function callback(_, slotIndex) {
    const pokemon =
      party.find(function findItem(slot) {
        return slot.slotIndex === slotIndex;
      })?.pokemon ?? null;
    const isEmpty = pokemon === null;
    const isCurrent = slotIndex === activePartySlotIndex;
    const isFainted = pokemon !== null && !canPokemonBattle(pokemon);

    return {
      slotIndex,
      pokemon,
      isSelected: slotIndex === selectedPartySlotIndex,
      isCurrent,
      isFainted,
      isEmpty,
      canSwitch: !isEmpty && !isCurrent && !isFainted,
    };
  });
}

export function moveBattlePartySelection(
  currentIndex: number,
  direction: BattlePartySelectionDirection,
): number {
  const lastIndex = PLAYER_PARTY_SLOT_COUNT - 1;
  const normalizedIndex = Math.min(lastIndex, Math.max(0, Math.floor(currentIndex)));
  const column = normalizedIndex % BATTLE_PARTY_SELECT_GRID.columns;
  const row = Math.floor(normalizedIndex / BATTLE_PARTY_SELECT_GRID.columns);

  switch (direction) {
    case "left":
      return column > 0 ? normalizedIndex - 1 : normalizedIndex;
    case "right":
      return column < BATTLE_PARTY_SELECT_GRID.columns - 1 ? normalizedIndex + 1 : normalizedIndex;
    case "up":
      return row > 0 ? normalizedIndex - BATTLE_PARTY_SELECT_GRID.columns : normalizedIndex;
    case "down":
      return row < BATTLE_PARTY_SELECT_GRID.rows - 1
        ? normalizedIndex + BATTLE_PARTY_SELECT_GRID.columns
        : normalizedIndex;
  }
}
