import type { CompetitiveProjection, CompetitiveTerminalTransition } from "./local-preview-room";
import { findBracketMatch, type ServerRoomState } from "./server-room-state";
import type { ServerTournamentState, TournamentCompetitionKind } from "./tournament-projection";

export function hasSameCanonicalRoomProjection(
  left: ServerRoomState,
  right: ServerRoomState,
): boolean {
  return (
    left.roomCode === right.roomCode &&
    left.visibility === right.visibility &&
    left.aiFillEnabled === right.aiFillEnabled &&
    left.hostPlayerId === right.hostPlayerId &&
    left.status === right.status &&
    stableJsonStringify(left.participants) === stableJsonStringify(right.participants) &&
    stableJsonStringify(left.partySnapshots) === stableJsonStringify(right.partySnapshots) &&
    stableJsonStringify(left.round) === stableJsonStringify(right.round) &&
    stableJsonStringify(left.tournament) === stableJsonStringify(right.tournament) &&
    stableJsonStringify(left.finalStandings) === stableJsonStringify(right.finalStandings)
  );
}

export function getReadyMatchIds(tournament: ServerTournamentState): Set<string> {
  return new Set(
    tournament.bracket?.currentRound?.matches
      .filter(match => {
        return match.status === "ready";
      })
      .map(match => {
        return match.matchId;
      }) ?? [],
  );
}

export function isCompetitiveProjectionAtLeastAsCurrent(
  current: CompetitiveProjection | null,
  candidate: CompetitiveProjection,
): boolean {
  if (candidate.status === "completed" || candidate.terminal !== null) {
    return false;
  }

  if (!current) {
    return true;
  }

  if (candidate.bracketMatchId !== current.bracketMatchId) {
    return true;
  }

  if (
    candidate.matchId !== current.matchId ||
    candidate.assignmentRevision !== current.assignmentRevision
  ) {
    return candidate.assignmentRevision > current.assignmentRevision;
  }

  if (candidate.currentTurn !== current.currentTurn) {
    return candidate.currentTurn > current.currentTurn;
  }

  if (candidate.turnEndsAtMs !== current.turnEndsAtMs) {
    return false;
  }

  if (candidate.stateHash !== current.stateHash) {
    return false;
  }

  const statusDifference =
    getCompetitiveStatusOrder(candidate.status) - getCompetitiveStatusOrder(current.status);
  if (statusDifference < 0) {
    return false;
  }

  const candidateSubmittedPlayerIds = new Set(candidate.submittedPlayerIds);

  return current.submittedPlayerIds.every(playerId => {
    return candidateSubmittedPlayerIds.has(playerId);
  });
}

function getCompetitiveStatusOrder(status: CompetitiveProjection["status"]): number {
  switch (status) {
    case "pending":
      return 0;
    case "active":
      return 1;
    case "completed":
      return 2;
  }
}

export function stableJsonStringify(value: unknown): string | undefined {
  const sortedObjects = new WeakMap<object, Record<string, unknown>>();

  return JSON.stringify(value, (_key, nestedValue: unknown) => {
    if (!isPlainJsonObject(nestedValue)) {
      return nestedValue;
    }

    const existing = sortedObjects.get(nestedValue);
    if (existing) {
      return existing;
    }

    const sorted = Object.create(null) as Record<string, unknown>;
    sortedObjects.set(nestedValue, sorted);
    for (const key of Object.keys(nestedValue).sort()) {
      sorted[key] = nestedValue[key];
    }
    return sorted;
  });
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

export function compareTerminalTransitions(
  left: CompetitiveTerminalTransition,
  right: CompetitiveTerminalTransition,
): number {
  return (
    left.terminalRoomRevision - right.terminalRoomRevision ||
    left.terminalEventId.localeCompare(right.terminalEventId)
  );
}

export function resolveCompetitionKind(
  state: ServerRoomState,
  previousKind: TournamentCompetitionKind,
): TournamentCompetitionKind {
  const projectedKind =
    state.competitiveAssignments[0]?.kind ??
    state.competitive?.kind ??
    state.competitiveTransitions.at(-1)?.projection.kind;

  if (projectedKind) {
    return projectedKind;
  }

  if (state.tournament.activeMatchAuthority === "server") {
    return state.tournament.bracket?.participants.length === 2
      ? "ranked-head-to-head"
      : "tournament-unranked";
  }

  return previousKind;
}

export function hasCompletedBracketMatch(state: ServerRoomState, bracketMatchId: string): boolean {
  return findBracketMatch(state, bracketMatchId)?.status === "completed";
}
