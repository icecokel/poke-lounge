import type {
  ApplyTournamentCompletedFromRoomInput,
  GameState,
  LocalPlayerState,
} from "@/features/poke-lounge/contracts/game-state";
import type { TournamentParticipant } from "@poke-lounge/battle/tournament-bracket";
import {
  rankCumulativeTournamentScores,
  type CumulativeTournamentScoreRank,
  type TournamentRoundScore,
} from "@poke-lounge/battle/tournament-scoring";
import type {
  TournamentRoomParticipant,
  TournamentStateRoomPayload,
} from "../network/tournament-projection";
import type { GameRoundState } from "../round/round-state";
import { normalizePositiveInteger, normalizeScore } from "./game-state-normalization";

export function resolveServerTournamentRoundPhase(
  input: TournamentStateRoomPayload,
): GameRoundState["phase"] {
  if (input.roomStatus === "tournament") {
    return input.tournament.bracket?.status === "completed" ? "round-result" : "tournament";
  }

  if (input.roomStatus === "completed") {
    return "game-result";
  }

  if (input.roomStatus === "round-started") {
    return "preparation";
  }

  return "waiting";
}

export function hasSameCanonicalTournamentProjection(
  left: TournamentStateRoomPayload,
  right: TournamentStateRoomPayload,
): boolean {
  return (
    left.roundIndex === right.roundIndex &&
    left.roomCode === right.roomCode &&
    left.hostPlayerId === right.hostPlayerId &&
    left.roomStatus === right.roomStatus &&
    JSON.stringify(left.roomRound) === JSON.stringify(right.roomRound) &&
    JSON.stringify(left.participants) === JSON.stringify(right.participants) &&
    JSON.stringify(left.tournament) === JSON.stringify(right.tournament) &&
    JSON.stringify(left.finalStandings) === JSON.stringify(right.finalStandings)
  );
}

export function normalizeUniquePlayerIds(
  playerIds: unknown,
  minCount: number,
  maxCount: number,
): string[] | null {
  if (!Array.isArray(playerIds)) {
    return null;
  }

  const seenPlayerIds = new Set<string>();
  const normalizedPlayerIds: string[] = [];

  for (const playerId of playerIds) {
    if (typeof playerId !== "string") {
      return null;
    }

    const normalizedPlayerId = playerId.trim();

    if (!normalizedPlayerId || seenPlayerIds.has(normalizedPlayerId)) {
      return null;
    }

    seenPlayerIds.add(normalizedPlayerId);
    normalizedPlayerIds.push(normalizedPlayerId);
  }

  if (normalizedPlayerIds.length < minCount || normalizedPlayerIds.length > maxCount) {
    return null;
  }

  return normalizedPlayerIds;
}

export function normalizeRoomTournamentStandingRows(
  state: GameState,
  standings: ApplyTournamentCompletedFromRoomInput["standings"],
  canonicalParticipants?: ReadonlyArray<TournamentParticipant>,
  roomParticipants?: ReadonlyArray<Pick<TournamentRoomParticipant, "playerId" | "displayName">>,
): CumulativeTournamentScoreRank[] | null {
  if (!Array.isArray(standings) || standings.length < 2 || standings.length > 8) {
    return null;
  }

  const seenPlayerIds = new Set<string>();
  const rows: CumulativeTournamentScoreRank[] = [];
  let offStandingCount = 0;

  for (const [index, standing] of standings.entries()) {
    const playerId = typeof standing.playerId === "string" ? standing.playerId.trim() : "";
    const rank = normalizePositiveInteger(standing.rank);

    if (!playerId || rank === null || seenPlayerIds.has(playerId)) {
      return null;
    }

    const canonicalParticipant = canonicalParticipants?.find(function findItem(participant) {
      return participant.playerId === playerId;
    });
    const roomParticipant = roomParticipants?.find(function findItem(participant) {
      return participant.playerId === playerId;
    });

    if (canonicalParticipants && !canonicalParticipant) {
      if (!roomParticipant) {
        return null;
      }

      offStandingCount += 1;
    }

    seenPlayerIds.add(playerId);
    rows.push({
      playerId,
      displayName:
        canonicalParticipant?.displayName ??
        roomParticipant?.displayName ??
        resolvePlayerDisplayName(state, playerId),
      seed:
        canonicalParticipant?.seed ??
        (canonicalParticipants
          ? canonicalParticipants.length + offStandingCount
          : readExistingTournamentSeed(state, playerId) || index + 1),
      rank,
      score: normalizeScore(standing.score),
    });
  }

  return rows.sort(function compareItems(left, right) {
    return left.rank - right.rank || left.seed - right.seed;
  });
}

export function createRoomCumulativeStandingRows(
  input: TournamentStateRoomPayload,
): CumulativeTournamentScoreRank[] | null {
  const scores = input.tournament.cumulativeScores;
  // A participant who left mid-game stays on the roster (connected=false) but is not in the
  // bracket, so it never gets a score key. Rank only the scored participants instead of
  // requiring every roster member to have a score; the server ranks final standings the same way.
  const participants = input.participants.filter(function filterItem(participant) {
    return participant.role === "participant" && Object.hasOwn(scores, participant.playerId);
  });
  const scorePlayerIds = Object.keys(scores);
  const participantPlayerIds = new Set(
    participants.map(function mapItem(participant) {
      return participant.playerId;
    }),
  );

  if (
    participants.length < 2 ||
    scorePlayerIds.some(function testItem(playerId) {
      return !participantPlayerIds.has(playerId);
    })
  ) {
    return null;
  }

  return rankCumulativeTournamentScores(
    input.tournament.cumulativeScores,
    participants.map(function mapItem(participant, index) {
      return {
        playerId: participant.playerId,
        displayName: participant.displayName,
        seed: participant.seed ?? index + 1,
      };
    }),
  );
}

export function createRoundScoresFromCumulativeRows(
  previousScores: Readonly<Record<string, number>>,
  rows: ReadonlyArray<CumulativeTournamentScoreRank>,
): TournamentRoundScore[] {
  return rows.map(function mapItem(row) {
    return {
      playerId: row.playerId,
      displayName: row.displayName,
      seed: row.seed,
      rank: row.rank,
      score: Math.max(0, row.score - normalizeScore(previousScores[row.playerId])),
    };
  });
}

export function hasAppliedTournamentRoundResult(state: GameState, roundIndex: number): boolean {
  return (
    state.round.roundIndex === roundIndex &&
    (state.round.phase === "round-result" || state.round.phase === "game-result") &&
    state.tournament.lastRoundScores.length > 0
  );
}

export function resolvePlayerDisplayName(
  state: GameState,
  playerId: string,
  fallback = playerId,
): string {
  const participant = state.tournament.serverProjection?.participants.find(
    participant => participant.playerId === playerId,
  );
  if (participant) return participant.displayName;
  const localDisplayName = state.playersById[playerId]?.displayName;

  if (localDisplayName) {
    return localDisplayName;
  }

  return (
    Object.values(state.remotePlayers).find(function findItem(player) {
      return player.playerId === playerId;
    })?.displayName ?? fallback
  );
}

export function readExistingTournamentSeed(state: GameState, playerId: string): number {
  return (
    state.tournament.session?.tournament.participants.find(function findItem(participant) {
      return participant.playerId === playerId;
    })?.seed ?? 0
  );
}

export function upsertTournamentScoreRow<
  T extends TournamentRoundScore | CumulativeTournamentScoreRank,
>(rows: ReadonlyArray<T>, row: T): T[] {
  const replacedRows = rows.filter(function filterItem(candidate) {
    return candidate.playerId !== row.playerId;
  });
  return [...replacedRows, row].sort(function compareItems(left, right) {
    return left.rank - right.rank || left.seed - right.seed;
  });
}

export function applyFinalTournamentCompetitiveStats(
  playersById: Record<string, LocalPlayerState>,
  standings: ReadonlyArray<CumulativeTournamentScoreRank>,
): Record<string, LocalPlayerState> {
  let nextPlayersById = playersById;

  for (const row of standings) {
    if (!Object.hasOwn(playersById, row.playerId)) {
      continue;
    }

    const localPlayer = playersById[row.playerId];

    if (!localPlayer) {
      continue;
    }

    if (nextPlayersById === playersById) {
      nextPlayersById = { ...playersById };
    }

    nextPlayersById[row.playerId] = {
      ...localPlayer,
      competitive: {
        rank: row.rank,
        score: row.score,
      },
    };
  }

  return nextPlayersById;
}
