import type { PlayerPokemon } from "@/features/poke-lounge/contracts/game-state";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { createPlayerPokemonMovesForLevel } from "@poke-lounge/battle/adventure/battle/level-up-moves";
import { getRuntimePokemonMoveSummary } from "@poke-lounge/battle/adventure/data/game-data-json";
import type { LeagueTutorLesson } from "../api/tutor";
import { leagueSaveWriterId, type LeagueSaveEnvelope } from "./league-save";

export function tutorMoves(pokemon: PlayerPokemon) {
  return pokemon.moves?.length
    ? pokemon.moves
    : createPlayerPokemonMovesForLevel(pokemon.speciesId, pokemon.level);
}

export function applyTutorLessons(
  save: LeagueSaveEnvelope,
  lessons: readonly LeagueTutorLesson[],
): LeagueSaveEnvelope {
  const player = save.game.playersById[save.game.currentPlayerId];
  if (!player || !lessons.length) return save;

  const applied = new Set(save.league.appliedTutorOfferIds);
  const reconcile = (pokemon: PlayerPokemon) => {
    const key = getPokemonIdentityKey(pokemon);
    const monId = key && save.league.monIds[key];
    if (!monId) return pokemon;

    let updated = pokemon;
    for (const lesson of lessons) {
      if (lesson.monId !== monId || applied.has(lesson.offerId)) continue;
      const moves = tutorMoves(updated);
      if (moves.some(move => move.id === lesson.moveId)) {
        applied.add(lesson.offerId);
        continue;
      }
      const slot =
        lesson.forgotMoveId === null
          ? moves.length < 4
            ? moves.length
            : -1
          : moves.findIndex(move => move.id === lesson.forgotMoveId);
      // A divergent save may lack the recorded slot. Leave its current moves intact.
      if (slot < 0) continue;
      const move = getRuntimePokemonMoveSummary(lesson.moveId);
      if (!move) continue;
      const nextMoves = [...moves];
      nextMoves[slot] = { id: move.id, name: move.name, pp: move.pp, maxPp: move.pp };
      updated = { ...updated, moves: nextMoves };
      applied.add(lesson.offerId);
    }
    return updated;
  };
  const party = player.party.map(slot =>
    slot.pokemon ? { ...slot, pokemon: reconcile(slot.pokemon) } : slot,
  );
  const pokemonBox = player.pokemonBox.map(reconcile);
  if (applied.size === (save.league.appliedTutorOfferIds?.length ?? 0)) return save;
  return {
    ...save,
    rev: save.rev + 1,
    dirty: true,
    savedAtMs: Date.now(),
    writerId: leagueSaveWriterId(),
    game: {
      ...save.game,
      playersById: {
        ...save.game.playersById,
        [player.playerId]: { ...player, party, pokemonBox },
      },
    },
    league: { ...save.league, appliedTutorOfferIds: [...applied] },
  };
}
