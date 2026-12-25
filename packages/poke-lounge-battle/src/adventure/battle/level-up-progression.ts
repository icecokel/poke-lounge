import type { PlayerPokemon, PlayerPokemonMove } from "../player/pokemon-types";
import type { PlayerPokemonSlot } from "../player/player-types";
import type { BattleMove, BattlePokemon, BattleScreenState } from "./battle-types";
import {
  formatLearnedMoveMessage,
  planLevelUpBattleMoves,
  planLevelUpPlayerMoves,
} from "./level-up-moves";
import {
  applyLevelUpEvolution,
  applyPlayerLevelUpEvolution,
  type PokemonEvolutionTable,
} from "./pokemon-evolution";
import type { RomPersonalRecordCollection, RomRefinedMoveCollection } from "./wild-battle-factory";

export interface PendingBattleMoveLearning {
  pokemonName: string;
  newMove: BattleMove;
}

export interface LearnedBattleMove extends PendingBattleMoveLearning {
  message: string;
}

export interface PlanLevelUpBattleProgressionResult {
  pokemon: BattlePokemon;
  pendingMoveLearnings: PendingBattleMoveLearning[];
  learnedMoves: LearnedBattleMove[];
  messages: string[];
  evolved: boolean;
}

export interface PlanLevelUpPlayerProgressionResult<
  TPokemon extends PlayerPokemon = PlayerPokemon,
> {
  pokemon: TPokemon;
  pendingMoveReplacements: PlayerPokemonMove[];
  messages: string[];
  evolved: boolean;
}

/** Wild results describe only the active slot. Check each ally even if the active fainted. */
export function planBattlePartyProgression({
  state,
  previousParty,
  tournamentPreviousLevels,
  evolutionTable,
  moveRecords,
  personalRecords,
}: {
  state: BattleScreenState;
  previousParty: readonly PlayerPokemonSlot<PlayerPokemon>[];
  tournamentPreviousLevels?: ReadonlyMap<number, number>;
  evolutionTable: PokemonEvolutionTable;
  moveRecords: RomRefinedMoveCollection;
  personalRecords: RomPersonalRecordCollection;
}) {
  const { player, result } = state;
  if (!result) return null;
  const wild = state.battleKind === "wild";
  if (wild) {
    if (result.reason !== "faint" || result.winnerPlayerId !== player.playerId) return null;
  } else if (
    state.battleKind !== "trainer" ||
    !state.tournamentMatchId ||
    (result.experienceGained ?? 0) <= 0
  ) {
    return null;
  }

  const activeLevelsGained = result.levelsGained ?? 0;
  const changes: Array<
    PlanLevelUpBattleProgressionResult & {
      slotIndex: number;
      fromPokemon: BattlePokemon;
    }
  > = [];
  function progress(slotIndex: number, pokemon: BattlePokemon): BattlePokemon {
    const before = previousParty.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    const fallback = slotIndex === player.activePartySlotIndex ? activeLevelsGained : 0;
    const previousLevel =
      (!wild ? tournamentPreviousLevels?.get(slotIndex) : undefined) ??
      (before?.speciesId === pokemon.speciesId && Number.isFinite(before.level)
        ? before.level
        : Math.max(1, pokemon.level - fallback));
    if (previousLevel >= pokemon.level) return pokemon;
    const change = planLevelUpBattleProgression({
      pokemon,
      previousLevel,
      // Tournament experience unlocks moves, but evolution happens in the field.
      evolutionTable: wild ? evolutionTable : {},
      moveRecords,
      personalRecords,
    });
    changes.push({ slotIndex, fromPokemon: pokemon, ...change });
    return change.pokemon;
  }
  const party = player.party.map(slot =>
    slot.pokemon ? { ...slot, pokemon: progress(slot.slotIndex, slot.pokemon) } : slot,
  );
  const active =
    party.find(slot => slot.slotIndex === player.activePartySlotIndex)?.pokemon ??
    progress(player.activePartySlotIndex, player.pokemon);
  return { player: { ...player, party, pokemon: active }, changes };
}

export function planLevelUpBattleProgression({
  evolutionTable,
  moveRecords,
  personalRecords,
  pokemon,
  previousLevel,
}: {
  evolutionTable: PokemonEvolutionTable;
  moveRecords: RomRefinedMoveCollection;
  personalRecords: RomPersonalRecordCollection;
  pokemon: BattlePokemon;
  previousLevel: number;
}): PlanLevelUpBattleProgressionResult {
  return planProgression<BattleMove, BattlePokemon>({
    pokemon,
    previousLevel,
    planMoves: (current, currentLevel) =>
      planLevelUpBattleMoves({
        currentLevel,
        pokemon: current,
        previousLevel: currentLevel - 1,
        moveRecords,
      }),
    evolve: current =>
      applyLevelUpEvolution({
        currentLevel: pokemon.level,
        evolutionTable,
        personalRecords,
        pokemon: current,
        previousLevel,
      }),
  });
}

export function planLevelUpPlayerProgression<TPokemon extends PlayerPokemon>({
  pokemon,
  pokemonData,
  previousLevel,
  evolves = true,
}: {
  pokemon: TPokemon;
  pokemonData: unknown;
  previousLevel: number;
  /** False after a lost battle: the evolution waits for the next level-up. */
  evolves?: boolean;
}): PlanLevelUpPlayerProgressionResult<TPokemon> {
  const progression = planProgression<PlayerPokemonMove, TPokemon>({
    pokemon,
    previousLevel,
    planMoves: (current, currentLevel) =>
      planLevelUpPlayerMoves({
        currentLevel,
        pokemon: current,
        previousLevel: currentLevel - 1,
      }),
    evolve: evolves
      ? current =>
          applyPlayerLevelUpEvolution({
            currentLevel: pokemon.level,
            pokemon: current,
            pokemonData,
            previousLevel,
          })
      : undefined,
  });

  return {
    pokemon: progression.pokemon,
    pendingMoveReplacements: progression.pendingMoveLearnings.map(({ newMove }) => newMove),
    messages: progression.messages,
    evolved: progression.evolved,
  };
}

/** 전투와 저장용 포켓몬이 함께 쓰는 레벨업 순서. 기술표와 진화표를 읽는 방법만 호출자가 정한다. */
function planProgression<
  TMove extends { id: number; name: string },
  TPokemon extends { name: string; level: number; moves?: TMove[] },
>({
  pokemon,
  previousLevel,
  planMoves,
  evolve,
}: {
  pokemon: TPokemon;
  previousLevel: number;
  planMoves(
    pokemon: TPokemon,
    currentLevel: number,
  ): { pokemon: TPokemon; pendingMoves: TMove[]; messages: string[] };
  evolve?(pokemon: TPokemon): { pokemon: TPokemon; messages: string[]; evolved: boolean };
}) {
  let nextPokemon = pokemon;
  const pendingMoveLearnings: Array<{ pokemonName: string; newMove: TMove }> = [];
  const learnedMoves: Array<{ pokemonName: string; newMove: TMove; message: string }> = [];
  const messages: string[] = [];
  const knownMoveIds = new Set(
    (pokemon.moves ?? []).map(function mapItem(move) {
      return move.id;
    }),
  );
  let evolved = false;

  function learnMovesAt(currentLevel: number): void {
    const moveLearningResult = planMoves(nextPokemon, currentLevel);
    for (const move of moveLearningResult.pokemon.moves ?? []) {
      if (
        !nextPokemon.moves?.some(function sameMove(known) {
          return known.id === move.id;
        })
      ) {
        learnedMoves.push({
          pokemonName: nextPokemon.name,
          newMove: move,
          message: formatLearnedMoveMessage(nextPokemon.name, move.name),
        });
      }
    }
    nextPokemon = moveLearningResult.pokemon;
    nextPokemon.moves?.forEach(function visitItem(move) {
      return knownMoveIds.add(move.id);
    });
    messages.push(...moveLearningResult.messages);

    moveLearningResult.pendingMoves.forEach(function visitItem(move) {
      if (knownMoveIds.has(move.id)) {
        return;
      }

      knownMoveIds.add(move.id);
      pendingMoveLearnings.push({
        pokemonName: nextPokemon.name,
        newMove: move,
      });
    });
  }

  for (let currentLevel = previousLevel + 1; currentLevel <= pokemon.level; currentLevel += 1) {
    learnMovesAt(currentLevel);
  }

  // As in the original, one battle evolves a Pokémon once, at its final level, and the new form
  // learns only the moves of that exact level. A further stage, or an evolution a loss held back,
  // comes with the next level gained: the rule (pokemon-evolution.ts) asks for a level gained and a
  // level high enough, not for crossing it now. At level 100 a Pokémon keeps its form, as it does
  // in the original.
  const evolutionResult = evolve?.(nextPokemon);
  if (evolutionResult?.evolved) {
    evolved = true;
    nextPokemon = evolutionResult.pokemon;
    messages.push(...evolutionResult.messages);
    learnMovesAt(pokemon.level);
  }

  return {
    pokemon: nextPokemon,
    pendingMoveLearnings,
    learnedMoves,
    messages,
    evolved,
  };
}
