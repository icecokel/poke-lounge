import { createTournamentState } from "../tournament/tournament-state";
import {
  type TournamentMatch,
  type TournamentParticipantInput,
} from "@poke-lounge/battle/tournament-bracket";
import type { TournamentSession } from "../tournament/tournament-session";
import {
  normalizeTournamentRoomPayload,
  normalizeId,
  type RoundScoreUpdatedRoomPayload,
  type TournamentCompletedRoomPayload,
  type TournamentMatchResultRoomPayload,
  type TournamentStartedRoomPayload,
} from "./tournament-room-protocol";

export interface TournamentAuthorityParticipant {
  playerId: string;
  displayName?: string | null;
  canBattle?: boolean;
}

export interface TournamentAuthorityRoster {
  hostPlayerId: string;
  participants: TournamentParticipantInput[];
}

export type TournamentAuthorityStanding = {
  playerId: string;
  rank: number;
  score: number;
};

export function createTournamentAuthorityRoster(
  participants: ReadonlyArray<TournamentAuthorityParticipant>,
): TournamentAuthorityRoster | null {
  const participantsById = new Map<string, TournamentParticipantInput>();

  for (const participant of participants) {
    if (participant.canBattle === false) {
      continue;
    }

    const playerId = normalizeId(participant.playerId);

    if (!playerId || participantsById.has(playerId)) {
      continue;
    }

    participantsById.set(playerId, {
      playerId,
      displayName: normalizeDisplayName(participant.displayName, playerId),
    });
  }

  const normalizedParticipants = Array.from(participantsById.values()).sort(comparePlayerId);

  if (normalizedParticipants.length < 2 || normalizedParticipants.length > 8) {
    return null;
  }

  return {
    hostPlayerId: normalizedParticipants[0].playerId,
    participants: normalizedParticipants,
  };
}

export function createTournamentStartedAuthorityPayload({
  roundIndex,
  participants,
}: {
  roundIndex: number;
  participants: ReadonlyArray<TournamentAuthorityParticipant>;
}): TournamentStartedRoomPayload | null {
  const roster = createTournamentAuthorityRoster(participants);

  if (!roster) {
    return null;
  }

  const tournament = createTournamentState(roster.participants, roundIndex);

  return normalizeTournamentRoomPayload("TOURNAMENT_STARTED", {
    roundIndex,
    hostPlayerId: roster.hostPlayerId,
    participantIds: roster.participants.map(function mapItem(participant) {
      return participant.playerId;
    }),
    matchIds:
      tournament.currentRound?.matches.map(function mapItem(match) {
        return match.matchId;
      }) ?? [],
  });
}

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

function comparePlayerId(
  left: TournamentParticipantInput,
  right: TournamentParticipantInput,
): number {
  return left.playerId.localeCompare(right.playerId, undefined, { numeric: true });
}

function normalizeDisplayName(value: string | null | undefined, fallback: string): string {
  const displayName = typeof value === "string" ? value.trim() : "";

  return displayName || fallback;
}
