import { BATTLE_END_CONFIRM_MESSAGE } from "@poke-lounge/battle/adventure/battle/battle-logic";
import type {
  BattleMove,
  BattlePokemon,
  BattleScreenState,
} from "@poke-lounge/battle/adventure/battle/battle-types";
import {
  planBattlePartyProgression,
  type LearnedBattleMove,
} from "@poke-lounge/battle/adventure/battle/level-up-progression";
import type { PokemonEvolutionTable } from "@poke-lounge/battle/adventure/battle/pokemon-evolution";
import type {
  RomPersonalRecordCollection,
  RomRefinedMoveCollection,
} from "@poke-lounge/battle/adventure/battle/wild-battle-factory";
import type { PlayerPokemon } from "@poke-lounge/battle/adventure/player/pokemon-types";
export interface PendingMoveLearning {
  slotIndex: number;
  pokemonName: string;
  newMove: BattleMove;
}
export interface BattleEvolutionTransition {
  fromPokemon: BattlePokemon;
  toPokemon: BattlePokemon;
}
export interface PostBattleProgression {
  state: BattleScreenState;
  pendingMoveLearnings: PendingMoveLearning[];
  learnedMoves: LearnedBattleMove[];
  evolutionTransitions: BattleEvolutionTransition[];
}
export function planPostBattleProgression({
  state,
  localPlayer,
  tournamentPreviousLevels,
  moveRecords,
  personalRecords,
  evolutionTable,
}: {
  state: BattleScreenState;
  tournamentPreviousLevels: ReadonlyMap<number, number>;
  localPlayer: {
    playerId: string;
    party: Array<{ slotIndex: number; pokemon: PlayerPokemon | null }>;
  };
  moveRecords: RomRefinedMoveCollection;
  personalRecords: RomPersonalRecordCollection;
  evolutionTable: PokemonEvolutionTable;
}): PostBattleProgression | null {
  if (state.battleKind === "wild" && state.player.playerId !== localPlayer.playerId) return null;
  const plan = planBattlePartyProgression({
    state,
    previousParty: localPlayer.party,
    tournamentPreviousLevels,
    evolutionTable,
    moveRecords,
    personalRecords,
  });
  if (!plan) return null;
  const pendingMoveLearnings = plan.changes.flatMap(change =>
    change.pendingMoveLearnings.map(({ newMove }) => ({
      slotIndex: change.slotIndex,
      pokemonName: change.pokemon.name,
      newMove,
    })),
  );
  const messages = insertMessagesBeforeBattleEndConfirm(
    state.messageQueue,
    plan.changes.flatMap(change => change.messages),
  );
  return {
    state: {
      ...state,
      player: plan.player,
      phase: pendingMoveLearnings.length ? "move-replace-select" : state.phase,
      messageQueue: pendingMoveLearnings.length
        ? removeBattleEndConfirmMessage(messages)
        : messages,
    },
    pendingMoveLearnings,
    learnedMoves: plan.changes.flatMap(change => change.learnedMoves),
    evolutionTransitions: plan.changes.flatMap(({ fromPokemon, pokemon }) =>
      fromPokemon.speciesId !== pokemon.speciesId ? [{ fromPokemon, toPokemon: pokemon }] : [],
    ),
  };
}

function insertMessagesBeforeBattleEndConfirm(
  messageQueue: string[],
  messages: string[],
): string[] {
  const confirmMessageIndex = messageQueue.lastIndexOf(BATTLE_END_CONFIRM_MESSAGE);

  if (confirmMessageIndex === -1) {
    return [...messageQueue, ...messages];
  }

  return [
    ...messageQueue.slice(0, confirmMessageIndex),
    ...messages,
    ...messageQueue.slice(confirmMessageIndex),
  ];
}
function removeBattleEndConfirmMessage(messages: string[]): string[] {
  return messages.filter(function filterItem(message) {
    return message !== BATTLE_END_CONFIRM_MESSAGE;
  });
}
