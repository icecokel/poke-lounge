import { createDefaultLocalPlayer } from "@/components/poke-lounge/runtime/game/state/game-state-defaults";
import type { PlayerPokemon } from "@/features/poke-lounge/contracts/game-state";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { createPlayerPokemonMovesForLevel } from "@poke-lounge/battle/adventure/battle/level-up-moves";
import {
  getRuntimeGrowthExperienceTable,
  getRuntimePokemonSpeciesGrowthRate,
  getRuntimePokemonSpeciesSummary,
} from "@poke-lounge/battle/adventure/data/game-data-json";
import type { GrowthStart } from "../api/growth";
import type { LeagueGrowthScreenProps } from "../contract";
import type { LeagueSaveEnvelope } from "./league-save";
import { createLeagueStoredPokemon } from "./stored-pokemon";

/** The first save of a run: its starter alone in the party. */
export function initialSave(
  result: GrowthStart,
  userId: string,
  seasonId: number,
  nickname: string,
  runtime: LeagueGrowthScreenProps["runtime"],
): LeagueSaveEnvelope {
  const mon = result.starter;
  const growthRate = getRuntimePokemonSpeciesGrowthRate(mon.speciesId) ?? 0;
  const starter: PlayerPokemon = {
    ...mon,
    name: getRuntimePokemonSpeciesSummary(mon.speciesId)?.name ?? `#${mon.speciesId}`,
    experience: getRuntimeGrowthExperienceTable(growthRate)[mon.level] ?? 0,
    growthRate,
    happiness: 70,
    heldItemId: 0,
    effortValues: { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 },
    moves: createPlayerPokemonMovesForLevel(mon.speciesId, mon.level),
  };
  const battle = createLeagueStoredPokemon(starter, runtime.runtimeAssets);
  const player = createDefaultLocalPlayer(userId);
  player.displayName = nickname;
  player.inventory = { pokeball: 99 };
  player.party[0] = {
    slotIndex: 0,
    pokemon: {
      ...starter,
      maxHp: battle.maxHp,
      currentHp: battle.maxHp,
      attack: battle.attack,
      defense: battle.defense,
      speed: battle.speed,
      status: "normal",
    },
  };
  return {
    version: 1,
    runId: result.run.id,
    seasonId,
    userId,
    rev: 1,
    serverRev: 0,
    dirty: true,
    savedAtMs: Date.now(),
    game: { currentPlayerId: userId, playersById: { [userId]: player } },
    league: {
      monIds: { [getPokemonIdentityKey(starter)!]: mon.monId },
      pendingMints: [],
      rejectedMints: [],
      badges: result.run.badges,
      growth: result.growth,
    },
  };
}
