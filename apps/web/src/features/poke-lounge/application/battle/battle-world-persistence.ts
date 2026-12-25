import type {
  AddPokemonToPartyResult,
  GameStateStore,
  LocalPlayerState,
  PlayerPokemon,
} from "@/features/poke-lounge/contracts/game-state";
import type {
  BattleParticipant,
  BattlePokemon,
} from "@poke-lounge/battle/adventure/battle/battle-types";
import { normalizeGen4Traits } from "@poke-lounge/battle/gen4/traits";
interface PersistBattlePartyToWorldInput {
  completedCompetitiveBattle: boolean;
  gameStateStore: Pick<GameStateStore, "updateActivePokemon" | "updatePokemonInPartySlot">;
  localPlayer: Pick<LocalPlayerState, "party">;
  participant: Pick<BattleParticipant, "party" | "pokemon">;
}

interface PersistCapturedPokemonToWorldInput {
  capturedPokemon: BattlePokemon | null | undefined;
  gameStateStore: Pick<GameStateStore, "addPokemonToParty">;
}

/**
 * Saves each slot in place. Switching in battle does not change the lead chosen in the party menu,
 * even if it fainted: battles start with the first able Pokémon. The server accepts a fainted lead
 * (party-acceptance.ts) and heals every party before the tournament (restoreCompetitiveParty).
 */
export function persistBattlePartyToWorld({
  completedCompetitiveBattle,
  gameStateStore,
  localPlayer,
  participant,
}: PersistBattlePartyToWorldInput): void {
  if (completedCompetitiveBattle) {
    return;
  }

  if (localPlayer.party.length === 0) {
    gameStateStore.updateActivePokemon(toPlayerPokemon(participant.pokemon));
    return;
  }

  participant.party.forEach(function visitItem(slot) {
    if (slot.pokemon) {
      gameStateStore.updatePokemonInPartySlot(slot.slotIndex, toPlayerPokemon(slot.pokemon));
    }
  });
}

export function persistCapturedPokemonToWorld({
  capturedPokemon,
  gameStateStore,
}: PersistCapturedPokemonToWorldInput): AddPokemonToPartyResult | null {
  if (!capturedPokemon) {
    return null;
  }

  return gameStateStore.addPokemonToParty(toPlayerPokemon(capturedPokemon));
}

export function toPlayerPokemon(pokemon: BattlePokemon): PlayerPokemon {
  return {
    ...normalizeGen4Traits(pokemon.speciesId, pokemon),
    speciesId: pokemon.speciesId,
    name: pokemon.name,
    level: pokemon.level,
    gender: pokemon.gender,
    maxHp: pokemon.maxHp,
    currentHp: pokemon.currentHp,
    attack: pokemon.attack,
    defense: pokemon.defense,
    speed: pokemon.speed,
    experience: pokemon.experience,
    growthRate: pokemon.growthRate,
    status: pokemon.status,
    individualValues: { ...pokemon.individualValues },
    moves: pokemon.moves.map(function mapItem(move) {
      return {
        id: move.id,
        name: move.name,
        pp: move.pp,
        maxPp: move.maxPp,
      };
    }),
  };
}
