import type { TournamentMatch } from "@poke-lounge/battle/tournament-bracket";
import type { TournamentSession } from "../tournament/tournament-session";
import {
  normalizeTournamentRoomPayload,
  normalizeId,
  type RoundScoreUpdatedRoomPayload,
  type TournamentCompletedRoomPayload,
  type TournamentMatchResultRoomPayload,
} from "./tournament-room-protocol";

export type TournamentAuthorityStanding = {
  playerId: string;
  rank: number;
  score: number;
};

export function createTournamentMatchResultAuthorityPayload({
  hostPlayerId,
  session,
  matchId,
  winnerPlayerId,
  reason,
}: {
  hostPlayerId: string;
  session: TournamentSession;
  matchId: string;
  winnerPlayerId: string;
  reason: TournamentMatchResultRoomPayload["reason"];
}): TournamentMatchResultRoomPayload | null {
  const normalizedHostPlayerId = normalizeId(hostPlayerId);
  const normalizedWinnerPlayerId = normalizeId(winnerPlayerId);
  const match = findReadyTournamentMatch(session, matchId);

  if (
    !normalizedHostPlayerId ||
    !normalizedWinnerPlayerId ||
    !isTournamentParticipant(session, normalizedHostPlayerId) ||
    !match ||
    !isMatchParticipant(match, normalizedWinnerPlayerId)
  ) {
    return null;
  }

  return normalizeTournamentRoomPayload("TOURNAMENT_MATCH_RESULT", {
    roundIndex: session.roundIndex,
    hostPlayerId: normalizedHostPlayerId,
    matchId: match.matchId,
    winnerPlayerId: normalizedWinnerPlayerId,
    reason,
  });
}

export function createTournamentCompletedAuthorityPayload({
  hostPlayerId,
  session,
  standings,
}: {
  hostPlayerId: string;
  session: TournamentSession;
  standings: ReadonlyArray<TournamentAuthorityStanding>;
}): TournamentCompletedRoomPayload | null {
  const normalizedHostPlayerId = normalizeId(hostPlayerId);

  if (
    !normalizedHostPlayerId ||
    !isTournamentParticipant(session, normalizedHostPlayerId) ||
    session.status !== "completed" ||
    !session.tournament.championPlayerId ||
    !standingsCoverTournamentParticipants(standings, session)
  ) {
    return null;
  }

  return normalizeTournamentRoomPayload("TOURNAMENT_COMPLETED", {
    roundIndex: session.roundIndex,
    hostPlayerId: normalizedHostPlayerId,
    championPlayerId: session.tournament.championPlayerId,
    standings,
  });
}

export function createRoundScoreUpdatedAuthorityPayloads({
  roundIndex,
  hostPlayerId,
  standings,
}: {
  roundIndex: number;
  hostPlayerId: string;
  standings: ReadonlyArray<TournamentAuthorityStanding>;
}): RoundScoreUpdatedRoomPayload[] {
  const normalizedHostPlayerId = normalizeId(hostPlayerId);

  if (!normalizedHostPlayerId) {
    return [];
  }

  const payloads: RoundScoreUpdatedRoomPayload[] = [];

  for (const standing of standings) {
    const payload = normalizeTournamentRoomPayload("ROUND_SCORE_UPDATED", {
      roundIndex,
      hostPlayerId: normalizedHostPlayerId,
      playerId: standing.playerId,
      rank: standing.rank,
      score: standing.score,
    });

    if (!payload) {
      return [];
    }

    payloads.push(payload);
  }

  return payloads;
}

function findReadyTournamentMatch(
  session: TournamentSession,
  matchId: string,
): TournamentMatch | null {
  if (session.status !== "in-progress") {
    return null;
  }

  const normalizedMatchId = normalizeId(matchId);

  if (!normalizedMatchId) {
    return null;
  }

  return (
    session.tournament.currentRound?.matches.find(function findItem(match) {
      return match.matchId === normalizedMatchId && match.status === "ready";
    }) ?? null
  );
}

function isTournamentParticipant(session: TournamentSession, playerId: string): boolean {
  return session.tournament.participants.some(function testItem(participant) {
    return participant.playerId === playerId;
  });
}

function isMatchParticipant(match: TournamentMatch, playerId: string): boolean {
  return match.participantA.playerId === playerId || match.participantB.playerId === playerId;
}

function standingsCoverTournamentParticipants(
  standings: ReadonlyArray<TournamentAuthorityStanding>,
  session: TournamentSession,
): boolean {
  const expectedParticipantIds = session.tournament.participants.map(function mapItem(participant) {
    return participant.playerId;
  });
  const standingPlayerIds = standings.map(function mapItem(standing) {
    return standing.playerId;
  });

  return sameStringSet(expectedParticipantIds, standingPlayerIds);
}

function sameStringSet(left: ReadonlyArray<string>, right: ReadonlyArray<string>): boolean {
  if (left.length !== right.length) {
    return false;
  }

  const rightValues = new Set(right);

  return left.every(function testItem(value) {
    return rightValues.has(value);
  });
}
