import {
  createStoredBattlePokemon,
  type RomPersonalRecordCollection,
  type RomRefinedMoveCollection,
} from "@poke-lounge/battle/adventure/battle/wild-battle-factory";
import type { PokeLoungeRuntimeAssets } from "@/components/poke-lounge/runtime/game/assets/poke-lounge-runtime-assets";
import type { PlayerPokemon } from "@/features/poke-lounge/contracts/game-state";

/** Battle stats of a saved Pokémon. What happens to its HP is up to the caller. */
export function createLeagueStoredPokemon(
  pokemon: PlayerPokemon,
  runtimeAssets: PokeLoungeRuntimeAssets,
) {
  return createStoredBattlePokemon({
    pokemon,
    personalRecords: runtimeAssets.json.get("romPersonalData") as RomPersonalRecordCollection,
    moveRecords: runtimeAssets.json.get("romRefinedBattleRecords") as RomRefinedMoveCollection,
  });
}
