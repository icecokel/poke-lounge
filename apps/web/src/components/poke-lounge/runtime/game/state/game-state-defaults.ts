import type {
  GameState,
  GameTournamentState,
  LocalPlayerState,
  PlayerCompetitiveStats,
  PlayerGuideState,
  PlayerInventory,
} from "@/features/poke-lounge/contracts/game-state";
import type { PlayerPokemon } from "@poke-lounge/battle/adventure/player/pokemon-types";
import { FIELD_MAP } from "@poke-lounge/battle/adventure/world/field-map";
import type { PlayerPokemonSlot } from "../player/player-types";
import { createDefaultRoundState } from "../round/round-state";

export function createDefaultGameState(): GameState {
  const localPlayer = createDefaultLocalPlayer();

  return {
    currentPlayerId: localPlayer.playerId,
    playersById: {
      [localPlayer.playerId]: localPlayer,
    },
    remotePlayers: {},
    session: {
      sessionId: null,
      roomId: null,
      connectionStatus: "offline",
    },
    round: createDefaultRoundState(),
    tournament: createDefaultGameTournamentState(),
  };
}

export function createDefaultGameTournamentState(): GameTournamentState {
  return {
    session: null,
    serverProjection: null,
    scoresByPlayerId: {},
    lastRoundScores: [],
    lastRoundResult: null,
    standings: [],
  };
}

export function createDefaultLocalPlayer(playerId = "player-1"): LocalPlayerState {
  return {
    playerId,
    displayName: formatDefaultPlayerName(playerId),
    party: createEmptyParty(),
    pokemonBox: [],
    activePartySlotIndex: 0,
    inventory: createDefaultPlayerInventory(),
    competitive: createDefaultCompetitiveStats(),
    guide: createDefaultPlayerGuideState(),
    position: {
      mapKey: FIELD_MAP.key,
      ...FIELD_MAP.fallbackSpawn,
      facing: "front",
    },
  };
}

export function createDefaultCompetitiveStats(): PlayerCompetitiveStats {
  return {
    rank: null,
    score: 0,
  };
}

export function createDefaultPlayerGuideState(): PlayerGuideState {
  return {
    shortcutGuideViewed: false,
  };
}

export function createDefaultPlayerInventory(): PlayerInventory {
  return {};
}

export function createEmptyParty(): Array<PlayerPokemonSlot<PlayerPokemon>> {
  return [];
}

function formatDefaultPlayerName(playerId: string): string {
  const match = /^player-(\d+)$/.exec(playerId);

  return match ? `Player ${match[1]}` : playerId;
}
