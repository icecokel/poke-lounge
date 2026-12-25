import type {
  GameState,
  LocalPlayerState,
  PlayerCompetitiveStats,
  PlayerGuideState,
} from "@/features/poke-lounge/contracts/game-state";
import { isValidPartySlotIndex } from "@/features/poke-lounge/domain/player/player-helpers";
import type { PlayerPokemon } from "@poke-lounge/battle/adventure/player/pokemon-types";
import { isSupportedPokemonSpeciesId } from "../battle/pokemon-species";
import type { PlayerPokemonSlot } from "../player/player-types";
import {
  createDefaultCompetitiveStats,
  createDefaultLocalPlayer,
  createDefaultPlayerGuideState,
  createDefaultPlayerInventory,
} from "./game-state-defaults";

export function ensureCurrentPlayerExists(state: GameState): GameState {
  const playersById = Object.fromEntries(
    Object.entries(state.playersById).map(function mapItem([playerId, localPlayer]) {
      return [playerId, ensureLocalPlayerDefaults(localPlayer)];
    }),
  );

  if (state.playersById[state.currentPlayerId]) {
    return {
      ...state,
      playersById,
    };
  }

  return {
    ...state,
    playersById: {
      ...playersById,
      [state.currentPlayerId]: createDefaultLocalPlayer(state.currentPlayerId),
    },
  };
}

function ensureLocalPlayerDefaults(localPlayer: LocalPlayerState): LocalPlayerState {
  const activePokemon = findSupportedActivePartyPokemon(
    localPlayer.party,
    localPlayer.activePartySlotIndex,
  );
  const party = normalizePokemonParty(localPlayer.party);

  return {
    ...localPlayer,
    party,
    activePartySlotIndex:
      party.find(function findItem(slot) {
        return slot.pokemon === activePokemon;
      })?.slotIndex ??
      party[0]?.slotIndex ??
      0,
    inventory: createDefaultPlayerInventory(),
    pokemonBox: normalizePokemonBox(localPlayer.pokemonBox),
    competitive: normalizeCompetitiveStats(
      localPlayer.competitive ?? createDefaultCompetitiveStats(),
    ),
    guide: normalizePlayerGuideState(localPlayer.guide ?? createDefaultPlayerGuideState()),
  };
}

function normalizePokemonBox(pokemonBox: unknown): PlayerPokemon[] {
  if (!Array.isArray(pokemonBox)) {
    return [];
  }

  return pokemonBox.filter(function filterItem(pokemon): pokemon is PlayerPokemon {
    return isPlayerPokemonRecord(pokemon);
  });
}

function normalizePokemonParty(party: unknown): Array<PlayerPokemonSlot<PlayerPokemon>> {
  if (!Array.isArray(party)) {
    return [];
  }

  const occupiedSlotIndices = new Set<number>();

  return party
    .flatMap(function mapItem(slot) {
      if (
        typeof slot !== "object" ||
        slot === null ||
        !("slotIndex" in slot) ||
        typeof slot.slotIndex !== "number" ||
        !isValidPartySlotIndex(slot.slotIndex) ||
        occupiedSlotIndices.has(slot.slotIndex) ||
        !("pokemon" in slot) ||
        !isPlayerPokemonRecord(slot.pokemon)
      ) {
        return [];
      }

      occupiedSlotIndices.add(slot.slotIndex);

      return [{ slotIndex: slot.slotIndex, pokemon: slot.pokemon }];
    })
    .sort(function compareItems(left, right) {
      return left.slotIndex - right.slotIndex;
    });
}

function findSupportedActivePartyPokemon(
  party: unknown,
  activePartySlotIndex: unknown,
): PlayerPokemon | null {
  if (!Array.isArray(party)) {
    return null;
  }

  const activeSlot = party.find(function findItem(slot) {
    return (
      typeof slot === "object" &&
      slot !== null &&
      "slotIndex" in slot &&
      slot.slotIndex === activePartySlotIndex
    );
  });

  if (!activeSlot || !("pokemon" in activeSlot)) {
    return null;
  }

  return isPlayerPokemonRecord(activeSlot.pokemon) ? activeSlot.pokemon : null;
}

function isPlayerPokemonRecord(value: unknown): value is PlayerPokemon {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const pokemon = value as Partial<PlayerPokemon>;

  return (
    isSupportedPokemonSpeciesId(pokemon.speciesId) &&
    typeof pokemon.name === "string" &&
    pokemon.name.trim().length > 0 &&
    typeof pokemon.level === "number" &&
    Number.isFinite(pokemon.level)
  );
}

function normalizeCompetitiveStats(
  stats: Partial<{ rank: unknown; score: unknown }>,
): PlayerCompetitiveStats {
  return {
    rank: normalizeRank(stats.rank),
    score: normalizeScore(stats.score),
  };
}

function normalizePlayerGuideState(
  guide: Partial<{ shortcutGuideViewed: unknown }>,
): PlayerGuideState {
  return {
    shortcutGuideViewed: guide.shortcutGuideViewed === true,
  };
}

function normalizeRank(rank: unknown): number | null {
  if (rank === null || rank === undefined || rank === "") {
    return null;
  }

  const parsedRank = typeof rank === "number" ? rank : Number(rank);

  if (!Number.isFinite(parsedRank)) {
    return null;
  }

  const normalizedRank = Math.floor(parsedRank);

  return normalizedRank >= 1 ? normalizedRank : null;
}

export function normalizeScore(score: unknown): number {
  const parsedScore = typeof score === "number" ? score : Number(score);

  if (!Number.isFinite(parsedScore)) {
    return 0;
  }

  return Math.max(0, parsedScore);
}

export function normalizePositiveInteger(value: unknown): number | null {
  const parsedValue = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  const normalizedValue = Math.floor(parsedValue);

  return normalizedValue >= 1 ? normalizedValue : null;
}

export function normalizeTimestampMs(nowMs: number): number {
  return Math.max(0, Math.trunc(Number.isFinite(nowMs) ? nowMs : 0));
}
