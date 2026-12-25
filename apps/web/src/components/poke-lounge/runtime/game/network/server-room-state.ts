import { isAiDifficulty } from "@poke-lounge/battle/ai-difficulty";
import {
  normalizeCompetitiveParty,
  type CompetitivePartyInput,
} from "@poke-lounge/battle/competitive-party";
import { isStarterMode, type StarterMode } from "@poke-lounge/battle/starter-selection";
import { getBracketMatchGameRound } from "@poke-lounge/battle/tournament-bracket";
import type {
  RustPartyAcceptance,
  RustPartySubmissionSnapshot,
  RustProgressionSnapshot,
  RustRoomParticipant,
  RustRoomSnapshot,
} from "@/features/poke-lounge/contracts/rust-room";
import { isRoomRunId } from "../room-run-id";
import { parseCompetitiveRoomSnapshotContract } from "./competitive-projection";
import type { CompetitiveProjection, CompetitiveTerminalTransition } from "./local-preview-room";
import { parseServerTournamentState, type ServerTournamentState } from "./tournament-projection";

export const REVISION_CONFLICT_CODE = "POKE_LOUNGE_REVISION_CONFLICT";
export const IDEMPOTENCY_CONFLICT_CODE = "POKE_LOUNGE_IDEMPOTENCY_CONFLICT";

type ServerParticipant = Omit<RustRoomParticipant, "role"> & {
  role: RustRoomParticipant["role"] | "spectator";
};
export interface ServerRoomState
  extends
    Omit<
      RustRoomSnapshot,
      | "participants"
      | "tournament"
      | "competitiveTransitions"
      | "competitiveAssignments"
      | "competitive"
    >,
    Partial<Pick<RustProgressionSnapshot, "progressionParty">>,
    Partial<Pick<RustPartySubmissionSnapshot, "partyAcceptance">> {
  participants: ServerParticipant[];
  tournament: ServerTournamentState;
  competitiveTransitions: CompetitiveTerminalTransition[];
  competitiveAssignments: CompetitiveProjection[];
  competitive?: CompetitiveProjection;
}

export interface ServerRoomConflictResponse {
  statusCode: 409;
  code: typeof REVISION_CONFLICT_CODE | typeof IDEMPOTENCY_CONFLICT_CODE;
  message: string;
  /** Absent when the server could not show the room to this caller, or when it was malformed. */
  snapshot: ServerRoomState | null;
}

export class ServerRoomSchemaError extends Error {
  constructor() {
    super("Poke Lounge room response is malformed");
  }
}

export function parseServerRoomConflict(value: unknown): ServerRoomConflictResponse | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as Record<string, unknown>;

  if (
    record.statusCode !== 409 ||
    (record.code !== REVISION_CONFLICT_CODE && record.code !== IDEMPOTENCY_CONFLICT_CODE) ||
    typeof record.message !== "string"
  ) {
    return null;
  }

  // The server omits the snapshot when the caller may not read the room. This runs inside catch
  // blocks, so a missing or malformed snapshot must not replace the original 409.
  let snapshot: ServerRoomState | null = null;
  if (record.snapshot !== undefined && record.snapshot !== null) {
    try {
      snapshot = parseServerRoomState(record.snapshot);
    } catch {
      snapshot = null;
    }
  }

  return {
    statusCode: 409,
    code: record.code,
    message: record.message,
    snapshot,
  };
}

function parsePartyAcceptance(value: unknown): RustPartyAcceptance {
  if (!value || typeof value !== "object") throw new ServerRoomSchemaError();
  const acceptance = value as Record<string, unknown>;
  if (
    typeof acceptance.reset !== "boolean" ||
    !Array.isArray(acceptance.rejections) ||
    acceptance.rejections.length > 6 ||
    !acceptance.rejections.every(
      rejection =>
        rejection &&
        typeof rejection === "object" &&
        typeof rejection.rule === "string" &&
        rejection.rule.length > 0 &&
        rejection.rule.length <= 80 &&
        (rejection.slotIndex === undefined ||
          (Number.isSafeInteger(rejection.slotIndex) &&
            rejection.slotIndex >= 0 &&
            rejection.slotIndex <= 5)),
    )
  )
    throw new ServerRoomSchemaError();
  return {
    party: normalizeCompetitiveParty(acceptance.party as CompetitivePartyInput, {
      requireBattleReady: false,
    }),
    rejections: acceptance.rejections,
    reset: acceptance.reset,
  };
}

export function parseServerRoomState(value: unknown): ServerRoomState {
  if (!value || typeof value !== "object") {
    throw new ServerRoomSchemaError();
  }

  const room = value as Record<string, unknown>;
  if (typeof room.roomInstanceId !== "string" || !isRoomRunId(room.roomInstanceId))
    throw new ServerRoomSchemaError();

  if (
    (room.serverNowMs !== undefined &&
      (!Number.isSafeInteger(room.serverNowMs) || (room.serverNowMs as number) < 0)) ||
    typeof room.roomCode !== "string" ||
    (room.visibility !== "public" && room.visibility !== "private") ||
    (room.starterMode !== undefined && !isStarterMode(room.starterMode)) ||
    (room.aiFillEnabled !== undefined && typeof room.aiFillEnabled !== "boolean") ||
    (room.hostPlayerId !== null && typeof room.hostPlayerId !== "string") ||
    !Number.isSafeInteger(room.revision) ||
    (room.revision as number) < 0 ||
    typeof room.expiresAtMs !== "number" ||
    !Number.isFinite(room.expiresAtMs) ||
    !isServerRoomStatus(room.status) ||
    !Array.isArray(room.participants) ||
    !isRecordOfObjects(room.partySnapshots) ||
    !room.round ||
    typeof room.round !== "object" ||
    !room.tournament ||
    typeof room.tournament !== "object" ||
    !Array.isArray(room.finalStandings) ||
    !room.finalStandings.every(isFinalStandingEntry)
  ) {
    throw new ServerRoomSchemaError();
  }

  const participants = parseServerRoomParticipants(room.participants);
  if (
    room.hostPlayerId !== null &&
    !participants.some(participant => {
      return participant.playerId === room.hostPlayerId;
    })
  ) {
    throw new ServerRoomSchemaError();
  }
  const round = parseServerRoomRound(room.round);
  const roomParticipantIds = new Set(
    participants.map(participant => {
      return participant.playerId;
    }),
  );
  const tournament = parseServerTournamentState(room.tournament, round.index, roomParticipantIds);
  const competitiveContract = parseCompetitiveRoomSnapshotContract(room);
  const parsed: ServerRoomState = {
    ...(value as ServerRoomState),
    starterMode: room.starterMode === undefined ? "classic" : (room.starterMode as StarterMode),
    aiFillEnabled: room.aiFillEnabled === undefined ? true : (room.aiFillEnabled as boolean),
    participants,
    round,
    tournament,
    competitiveTransitions: competitiveContract.competitiveTransitions,
    competitiveAssignments: competitiveContract.competitiveAssignments,
    ...(room.partyAcceptance !== undefined
      ? { partyAcceptance: parsePartyAcceptance(room.partyAcceptance) }
      : {}),
    ...(room.progressionParty
      ? {
          progressionParty: normalizeCompetitiveParty(
            room.progressionParty as CompetitivePartyInput,
          ),
        }
      : {}),
  };

  if (competitiveContract.competitive) {
    parsed.competitive = competitiveContract.competitive;
  } else {
    delete parsed.competitive;
  }

  if (
    parsed.competitiveAssignments.some(projection => {
      return !isCompetitiveAssignmentConsistentWithRoom(parsed, projection);
    }) ||
    (parsed.competitive &&
      !isCompetitiveAssignmentConsistentWithRoom(parsed, parsed.competitive)) ||
    parsed.competitiveTransitions.some(transition => {
      return !isTerminalTransitionConsistentWithRoom(parsed, transition);
    })
  ) {
    throw new ServerRoomSchemaError();
  }

  return parsed;
}

/** partySnapshots is spread through as-is; only its use as a per-player map is guaranteed here. */
function isRecordOfObjects(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every(entry => {
      return entry !== null && typeof entry === "object" && !Array.isArray(entry);
    })
  );
}

/** Checks only what this module reads; the game state store validates rank and score. */
function isFinalStandingEntry(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const { playerId, left } = value as Record<string, unknown>;
  return (
    typeof playerId === "string" &&
    playerId !== "" &&
    (left === undefined || typeof left === "boolean")
  );
}

function isServerRoomStatus(value: unknown): value is ServerRoomState["status"] {
  return (
    value === "waiting" ||
    value === "round-started" ||
    value === "tournament" ||
    value === "completed" ||
    value === "closed"
  );
}

function parseServerRoomParticipants(value: unknown[]): ServerParticipant[] {
  const playerIds = new Set<string>();

  return value.map(candidate => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new ServerRoomSchemaError();
    }

    const participant = candidate as Record<string, unknown>;

    if (
      typeof participant.playerId !== "string" ||
      !participant.playerId.trim() ||
      playerIds.has(participant.playerId) ||
      typeof participant.displayName !== "string" ||
      !participant.displayName.trim() ||
      (participant.role !== "participant" && participant.role !== "spectator") ||
      typeof participant.ready !== "boolean" ||
      typeof participant.connected !== "boolean" ||
      (participant.aiDifficulty !== undefined && !isAiDifficulty(participant.aiDifficulty)) ||
      !isNonnegativeTimestamp(participant.joinedAtMs) ||
      (participant.leftAtMs !== undefined && !isNonnegativeTimestamp(participant.leftAtMs))
    ) {
      throw new ServerRoomSchemaError();
    }

    playerIds.add(participant.playerId);
    return candidate as ServerParticipant;
  });
}

function parseServerRoomRound(value: unknown): ServerRoomState["round"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ServerRoomSchemaError();
  }

  const round = value as Record<string, unknown>;
  const validPhase =
    round.phase === "waiting" ||
    round.phase === "round-started" ||
    round.phase === "tournament" ||
    round.phase === "completed";

  if (
    !Number.isSafeInteger(round.index) ||
    (round.index as number) < 1 ||
    !validPhase ||
    !Number.isSafeInteger(round.durationMs) ||
    (round.durationMs as number) < 1 ||
    (round.startedAtMs !== null && !isNonnegativeTimestamp(round.startedAtMs)) ||
    (round.endsAtMs !== null && !isNonnegativeTimestamp(round.endsAtMs))
  ) {
    throw new ServerRoomSchemaError();
  }

  return value as ServerRoomState["round"];
}

function isNonnegativeTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function parseSocketRoomEvent(value: unknown): ServerRoomState {
  if (!value || typeof value !== "object" || !("room" in value)) {
    throw new Error("Poke Lounge socket room event is malformed");
  }

  return parseServerRoomState((value as { room: unknown }).room);
}

function isCompetitiveAssignmentConsistentWithRoom(
  state: ServerRoomState,
  projection: CompetitiveProjection,
): boolean {
  const activeMatch = state.tournament.bracket?.currentRound?.matches.find(match => {
    return match.matchId === projection.bracketMatchId && match.status === "ready";
  });

  return Boolean(
    state.tournament.activeMatchAuthority === "server" &&
    activeMatch &&
    projection.bracketMatchId === activeMatch.matchId &&
    hasSamePlayerIds(projection.playerIds, activeMatch.participantIds),
  );
}

function isTerminalTransitionConsistentWithRoom(
  state: ServerRoomState,
  transition: CompetitiveTerminalTransition,
): boolean {
  const projection = transition.projection;
  const terminal = projection.terminal;
  const bracketMatch = findBracketMatch(state, projection.bracketMatchId);

  if (!terminal) {
    return false;
  }

  if (!bracketMatch) {
    return getBracketMatchGameRound(projection.bracketMatchId) < state.round.index;
  }

  return (
    bracketMatch.status === "completed" &&
    hasSamePlayerIds(projection.playerIds, bracketMatch.participantIds) &&
    terminal.winnerPlayerId === bracketMatch.winnerPlayerId &&
    terminal.loserPlayerId === bracketMatch.loserPlayerId &&
    terminal.reason === bracketMatch.resultReason
  );
}

export function findBracketMatch(state: ServerRoomState, bracketMatchId: string) {
  const bracket = state.tournament.bracket;

  return (
    bracket?.currentRound?.matches.find(match => {
      return match.matchId === bracketMatchId;
    }) ??
    bracket?.completedRounds
      .flatMap(round => {
        return round.matches;
      })
      .find(match => {
        return match.matchId === bracketMatchId;
      }) ??
    null
  );
}

function hasSamePlayerIds(left: ReadonlyArray<string>, right: ReadonlyArray<string>): boolean {
  return (
    left.length === right.length &&
    left.every(playerId => {
      return right.includes(playerId);
    }) &&
    right.every(playerId => {
      return left.includes(playerId);
    })
  );
}
