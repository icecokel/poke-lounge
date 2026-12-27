import type { StarterMode } from "@poke-lounge/battle/starter-selection";
import { acknowledgePreparation } from "@/features/poke-lounge/application/round/acknowledge-preparation";
import { getApiBaseUrl } from "@/lib/constants";
import {
  captureClientDiagnosticFailure,
  captureClientDiagnosticSnapshot,
  createDiagnosticRequestId,
  recordClientBreadcrumb,
  reportClientDiagnostic,
  resetClientDiagnosticContext,
  updateClientDiagnosticContext,
  type DiagnosticSnapshot,
} from "@/lib/client-diagnostics";
import { ROOM_ERROR_CODES } from "../../../poke-lounge-error-codes";
import { DEFAULT_AI_DIFFICULTY } from "@poke-lounge/battle/ai-difficulty";
import { FIELD_MAP } from "@poke-lounge/battle/adventure/world/field-map";
import { getRoundStartPosition } from "@poke-lounge/battle/round-start";
import {
  INITIAL_WORKFLOW_RETRY_MAX_DELAY_MS,
  ONLINE_STALE_RECOVERY_DELAY_MS,
  RECOVERY_INITIAL_DELAY_MS,
  SERVER_ROOM_REQUEST_TIMEOUT_MS,
} from "@poke-lounge/battle/timing";
import { sortTournamentParticipantsByJoinOrder } from "@poke-lounge/battle/tournament-seeding";
import {
  getBracketMatchGameRound,
  TERMINAL_PROJECTION_PAGE_SIZE,
} from "@poke-lounge/battle/tournament-bracket";
import { exponentialBackoffDelayMs } from "./exponential-backoff";
import { createRustRoomSocket } from "./rust-room-socket";
import { isRoomRunId } from "../room-run-id";
import { clearPendingRoomEntry } from "./room-entry-cookie";
import {
  clearStoredServerRoomResume,
  clearStoredServerRoomSession,
  readStoredIdentity,
  resolveServerIdentity,
  resolveServerRoomRunId,
  resolveUsageVisitorId,
  type StoredServerRoomResume,
} from "./server-room-identity";
import {
  CompetitiveProjectionSchemaError,
  parseCompetitiveProjection,
  parseCompetitiveProjectionContract,
  selectCompetitiveAssignment,
  selectCompetitiveViewPlayerId,
} from "./competitive-projection";
import type {
  CompetitiveProjection,
  CompetitiveTerminalTransition,
  MultiplayerRoom,
  PlayerSnapshot,
  RoomEvent,
  RoomMessage,
} from "./local-preview-room";
import {
  isLastPlayerStaying,
  mapServerTournamentPlayerIds,
  type TournamentCompetitionKind,
} from "./tournament-projection";
import { createPartyPublication } from "./party-publication";
import { createRoomClockRefresh } from "./server-room-clock-refresh";
import type { PokeLoungeServerRoomErrorDetail } from "./server-room-error-detail";
import {
  ServerRoomFetchError,
  ServerRoomRequestError,
  ServerRoomTransportError,
  createInitialWorkflowErrorDetail,
  getRoomJoinFailureCode,
  getServerRoomConflict,
  isRecoverableInitialWorkflowError,
  isRevisionConflict,
  isRoomNotFoundRequestError,
  type InitialWorkflowStage,
} from "./server-room-errors";
import {
  createServerRoomHttp,
  parseResponseJson,
  readResponseBody,
  retryOneNetworkFailure,
  unwrapApiResponse,
  type RoomHttpResponse,
} from "./server-room-http";
import {
  compareTerminalTransitions,
  getReadyMatchIds,
  hasCompletedBracketMatch,
  hasSameCanonicalRoomProjection,
  isCompetitiveProjectionAtLeastAsCurrent,
  resolveCompetitionKind,
} from "./server-room-projection-comparison";
import { createRoomLivenessCheck, createRoomRecovery } from "./server-room-recovery";
import { createRoomResumeWriter } from "./server-room-resume-writer";
import { createOnlineStaleRecovery } from "./server-room-stale-recovery";
import {
  IDEMPOTENCY_CONFLICT_CODE,
  REVISION_CONFLICT_CODE,
  parseServerRoomState,
  parseSocketRoomEvent,
  type ServerRoomState,
} from "./server-room-state";
import { createSharedWorldSync } from "./server-room-world-sync";

type Handler<T extends RoomMessage> = (payload: RoomEvent[T]) => void;
export interface ServerRoomOptions {
  accountId?: string;
  roomId?: string;
  roomInstanceId?: string;
  roomRunId?: string;
  createRoom?: boolean;
  quickPlay?: boolean;
  visibility?: "private" | "public";
  resumeRoom?: boolean;
  initialOpenCommandId?: string;
  roundDurationMs?: number;
  starterMode?: StarterMode;
  aiFillEnabled?: boolean;
  sharedWorldOnly?: boolean;
  competitiveRoundsEnabled?: boolean;
  fetch?: typeof fetch;
  idToken?: string;
  getIdToken?: () => string | undefined;
  onTransportError?: (error: Error) => void;
  socketFactory?: ServerRoomSocketFactory;
  requestTimeoutMs?: number;
}

export {
  clearStoredServerRoomResume,
  clearStoredServerRoomSession,
  consumeLegacyServerRoomIdentity,
  readStoredServerRoomResume,
  type StoredServerRoomResume,
} from "./server-room-identity";

export const POKE_LOUNGE_FRESH_SESSION_REQUIRED_EVENT =
  "poke-lounge:server-room-fresh-session-required";
export const POKE_LOUNGE_SERVER_ROOM_ERROR_EVENT = "poke-lounge:server-room-error";

export interface PokeLoungeFreshSessionRequiredDetail {
  roomCode: string | null;
  reason?: "room-expired" | "room-closed" | "opponents-left" | "room-replaced" | "entry-cancelled";
}

interface ServerRoomSocket {
  readonly connected: boolean;
  connect?(): unknown;
  readonly io?: {
    readonly engine?: {
      readonly transport?: { readonly name?: unknown };
    };
  };
  on(eventName: string, listener: ServerRoomSocketListener): ServerRoomSocket;
  off(eventName: string, listener: ServerRoomSocketListener): ServerRoomSocket;
  emit(eventName: string, payload: unknown): ServerRoomSocket;
  disconnect(): ServerRoomSocket;
}

type ServerRoomSocketListener = (() => void) | ((event: unknown) => void);

type ServerRoomSocketFactory = (url: string) => ServerRoomSocket;

const MAX_RECENT_TERMINAL_PROJECTIONS = TERMINAL_PROJECTION_PAGE_SIZE;
const PENDING_ROOM_ID = "server-pending";

/** Read-only: checking the offer must never admit a participant or replace another tab. */
export async function checkServerRoomResume(
  resume: StoredServerRoomResume,
  accountId?: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const identity = readStoredIdentity(accountId);
  if (!identity) return false;
  const response = await fetch(`${getApiBaseUrl()}/poke-lounge/rooms/${resume.roomCode}`, {
    cache: "no-store",
    headers: {
      "X-Player-Id": identity.playerId,
      "X-Session-Id": identity.sessionId,
      "X-Request-Id": createDiagnosticRequestId(),
      ...(resume.roomInstanceId ? { "X-Room-Instance": resume.roomInstanceId } : {}),
    },
    signal,
  });
  const body = unwrapApiResponse<unknown>(parseResponseJson(await readResponseBody(response)));
  if (!response.ok) {
    const error = new ServerRoomRequestError(response.status, body);
    if (
      isRoomNotFoundRequestError(error) ||
      [
        "ROOM_EXPIRED",
        "ROOM_REJOIN_BLOCKED",
        "ROOM_IDENTITY_MISMATCH",
        "ROOM_ACCESS_DENIED",
        "ROOM_SESSION_INVALID",
      ].includes(getRoomJoinFailureCode(error) ?? "")
    )
      return false;
    throw error;
  }
  const room = parseServerRoomState(body);
  return (
    room.roomCode === resume.roomCode &&
    (!resume.roomInstanceId || room.roomInstanceId === resume.roomInstanceId) &&
    room.status !== "completed" &&
    room.status !== "closed" &&
    room.participants.some(p => p.playerId === identity.playerId && p.connected)
  );
}

export function createServerRoom(options: ServerRoomOptions): MultiplayerRoom {
  resetClientDiagnosticContext();
  const identity = resolveServerIdentity(options);
  const sessionId = identity.sessionId;
  const serverPlayerId = identity.playerId;
  const roomRunId = resolveServerRoomRunId(options);
  let localPlayerId = serverPlayerId;
  let activeRoomId = options.roomId ?? PENDING_ROOM_ID;
  let roomInstanceId: string | undefined =
    options.roomInstanceId ??
    (options.resumeRoom
      ? readStoredIdentity(options.accountId)?.activeRoom?.roomInstanceId
      : undefined);
  updateClientDiagnosticContext({ roomInstanceId });
  const fetchImpl = options.fetch ?? fetch;
  const requestTimeoutMs = options.requestTimeoutMs ?? SERVER_ROOM_REQUEST_TIMEOUT_MS;
  const usageVisitorId = resolveUsageVisitorId(identity.playerId);
  const { fetchResponseWithTimeout, decodeRoomResponse } = createServerRoomHttp({
    fetchImpl,
    requestTimeoutMs,
    usageVisitorId,
    isDisposed: () => disposed,
    getRoomInstanceId: () => roomInstanceId,
    getActiveRoomId: () => activeRoomId,
  });
  const socketFactory = options.socketFactory ?? resolveServerRoomSocketFactory();
  const readIdToken = () => options.getIdToken?.() ?? options.idToken;
  const handlers = new Map<RoomMessage, Set<Handler<RoomMessage>>>();
  let disposed = false;
  let disposedRoomInstanceId: string | undefined;
  let reportedSendAfterDispose = false;
  const reportedStateApplyFailures = new Set<string>();
  const reportStateApplyFailure = (
    code: string,
    error: unknown,
    trace: { stage: "apply" | "socket"; causeType: "client" | "schema" } = {
      stage: "apply",
      causeType: "client",
    },
  ) => {
    if (disposed || leaveSent || reportedStateApplyFailures.has(code)) return;
    // Recovery can repeat indefinitely; keep only the first exception per code in this room.
    reportedStateApplyFailures.add(code);
    recordClientBreadcrumb(
      trace.stage === "socket" ? "socket.event_invalid" : "room.apply_failed",
      trace,
    );
    const snapshot = captureClientDiagnosticFailure(error, trace);
    reportClientDiagnostic({ kind: "room", code, error, snapshot, priority: "background" });
  };
  // A schema drift between the Rust events and this parser would otherwise be silently ignored.
  const reportSocketEventInvalid = (code: string, error: unknown) =>
    reportStateApplyFailure(code, error, { stage: "socket", causeType: "schema" });
  let initialWorkflowTimer: number | null = null;
  let initialWorkflowAttempt = 0;
  let initialWorkflowInFlight = false;
  let initialWorkflowRetryQueued = false;
  let initialWorkflowStage: InitialWorkflowStage = "open";
  let initialWorkflowSnapshot: PlayerSnapshot | null = null;
  let resumeRejoinedParticipant = false;
  let latestSharedWorldSnapshot: PlayerSnapshot | null = null;
  if (options.initialOpenCommandId !== undefined && !isRoomRunId(options.initialOpenCommandId)) {
    throw new Error("Poke Lounge room command requires a UUID");
  }
  const initialOpenIdempotencyKey = options.initialOpenCommandId ?? createIdempotencyKey();
  let initialPartyIdempotencyKey = createIdempotencyKey();
  let visibilityRecoveryDocument: Document | null = null;
  let moveLearningPending = false;
  let roundReadyCommand: {
    roomCode: string;
    roundIndex: number;
    idempotencyKey: string;
  } | null = null;
  let latestState: ServerRoomState | null = null;
  let serverClockOffsetMs: number | null = null;
  const getServerNowMs = () => Date.now() + (serverClockOffsetMs ?? 0);
  let currentAssignmentProjection: CompetitiveProjection | null = null;
  let recentTerminalProjections: CompetitiveTerminalTransition[] = [];
  const hydratedTournamentRewards = new Set<string>();
  const terminalMatchIds = new Set<string>();
  const completedBracketRecoveryMatchIds = new Set<string>();
  let lastAppliedRoomRevision = -1;
  let lastAppliedTerminalRevision = -1;
  let freshTerminalBaselineInitialized = false;
  let roomSocket: ServerRoomSocket | null = null;
  let socketConnected = false;
  let socketHealth: RoomEvent["CONNECTION_STATUS"]["connectionStatus"] = "online";
  let connectionStatus: RoomEvent["CONNECTION_STATUS"]["connectionStatus"] = "offline";
  let connectionStatusAnnounced = false;
  let subscriptionFailed = false;
  let subscriptionRetryRequired = false;
  let cursorRegression = false;
  let connectStarted = false;
  let mutationQueue: Promise<void> = Promise.resolve();
  let announcedCompetitiveAssignmentKey: string | null = null;
  let latestCompetitionKind: TournamentCompetitionKind = null;
  const persistRoomResume = createRoomResumeWriter({
    accountId: options.accountId,
    roomRunId,
    sessionId,
    serverPlayerId,
  });
  let leaveSent = false;
  let leavePromise: Promise<void> | null = null;
  let reconnectAttempt: Promise<boolean> | null = null;
  let finishReconnect: ((success: boolean) => void) | null = null;
  let roomEventHandlerFailures = 0;
  let handlerRecoveryRevision: number | null = null;

  const emit = <T extends RoomMessage>(type: T, payload: RoomEvent[T]) => {
    for (const handler of [...(handlers.get(type) ?? [])]) {
      try {
        handler(payload as RoomEvent[RoomMessage]);
      } catch (error) {
        roomEventHandlerFailures += 1;
        reportStateApplyFailure(`ROOM_EVENT_HANDLER_FAILED_${type}`, error);
      }
    }
  };

  const emitConnectionStatus = (nextStatus: RoomEvent["CONNECTION_STATUS"]["connectionStatus"]) => {
    if (!navigator.onLine) nextStatus = "offline";
    else if (nextStatus === "online") nextStatus = socketHealth;
    if (connectionStatusAnnounced && connectionStatus === nextStatus) {
      return;
    }

    recordClientBreadcrumb("connection." + nextStatus);
    connectionStatus = nextStatus;
    connectionStatusAnnounced = true;
    emit("CONNECTION_STATUS", { connectionStatus });
  };

  const returnToRoomEntry = () => {
    if (disposed) {
      return;
    }

    clearStoredServerRoomSession(options.accountId);
    resetClientDiagnosticContext();
    dispatchWindowEvent(POKE_LOUNGE_FRESH_SESSION_REQUIRED_EVENT, {
      roomCode: activeRoomId === PENDING_ROOM_ID ? null : activeRoomId,
      reason: "entry-cancelled",
    } satisfies PokeLoungeFreshSessionRequiredDetail);
  };

  const dispatchServerRoomError = (
    detail: Omit<PokeLoungeServerRoomErrorDetail, "cancel">,
    error?: unknown,
    snapshot = captureClientDiagnosticSnapshot(),
  ) => {
    if (disposed) return;
    reportClientDiagnostic({
      kind: "room",
      code: detail.code,
      roomInstanceId,
      roomCode: activeRoomId === PENDING_ROOM_ID ? undefined : activeRoomId,
      sessionId,
      userCode: ROOM_ERROR_CODES[detail.code],
      error,
      snapshot,
    });
    dispatchWindowEvent<PokeLoungeServerRoomErrorDetail>(POKE_LOUNGE_SERVER_ROOM_ERROR_EVENT, {
      ...detail,
      cancel: returnToRoomEntry,
    });
  };

  const reportTransportError = (error: Error) => {
    if (disposed) return;
    // Coming back to a room the server already closed is not a network fault.
    if (
      error instanceof ServerRoomRequestError &&
      error.status === 410 &&
      error.serverCode === "ROOM_CLOSED"
    ) {
      handleClosedRoom();
      return;
    }
    const snapshot = captureClientDiagnosticSnapshot();
    if (options.onTransportError) {
      options.onTransportError(error);
    } else {
      console.error(error);
    }

    const invalidParticipant =
      error instanceof ServerRoomRequestError && (error.status === 401 || error.status === 403);
    const recoverable =
      !invalidParticipant &&
      isRecoverableInitialWorkflowError(error) &&
      !leaveSent &&
      !cursorRegression &&
      latestState !== null &&
      !isTerminalState() &&
      latestState.participants.some(p => p.playerId === serverPlayerId && p.connected);
    dispatchServerRoomError(
      {
        code: !invalidParticipant
          ? "ROOM_TRANSPORT_FAILED"
          : error.status === 401
            ? "ROOM_SESSION_INVALID"
            : error.serverCode === "POKE_LOUNGE_ROOM_IDENTITY_MISMATCH"
              ? "ROOM_IDENTITY_MISMATCH"
              : "ROOM_ACCESS_DENIED",
        message: error.message,
        disconnected: !socketConnected,
        recoverable,
        ...(recoverable ? { retry: reconnectToRoom, retryKind: "reconnect" as const } : {}),
      },
      error,
      snapshot,
    );
  };

  const reconnectToRoom = (): Promise<boolean> => {
    if (reconnectAttempt) return reconnectAttempt;
    if (disposed || leaveSent || cursorRegression || !latestState || isTerminalState())
      return Promise.resolve(false);
    reconnectAttempt = (async () => {
      emitConnectionStatus("connecting");
      try {
        const room = await requestRoom(
          `/poke-lounge/rooms/${activeRoomId}?afterRevision=${Math.max(0, lastAppliedTerminalRevision)}`,
        );
        if (disposed || leaveSent || cursorRegression) return false;
        if (room.status === "closed") {
          handleClosedRoom(room);
          return false;
        }
        const own = room.participants.find(p => p.playerId === serverPlayerId);
        if (!own?.connected && room.status !== "completed") {
          dispatchServerRoomError({
            code: "CURSOR_REGRESSION",
            message: "The room participant is no longer connected",
            recoverable: false,
          });
          return false;
        }
        if (!applySnapshot(room))
          throw new ServerRoomTransportError(
            new Error("Room snapshot changed during reconnection"),
          );
        replayCompletedTerminalProjections(room);
        if (room.status === "completed") return true;

        // Confirm the existing socket subscription; never recreate a room or replay a battle action.
        const confirmation = new Promise<boolean>(resolve => {
          const timeout = window.setTimeout(() => finish(false), SERVER_ROOM_REQUEST_TIMEOUT_MS);
          const finish = (success: boolean) => {
            window.clearTimeout(timeout);
            finishReconnect = null;
            resolve(success);
          };
          finishReconnect = finish;
        });
        subscriptionFailed = true;
        subscriptionRetryRequired = true;
        const existingSocket = roomSocket;
        ensureSocket();
        existingSocket?.connect?.();
        if (socketConnected) emitRoomSubscription();
        const confirmed = await confirmation;
        if (disposed || leaveSent || cursorRegression) return false;
        if (!confirmed) throw new ServerRoomTransportError(new Error("Room reconnection failed"));
        partyPublication.resumeWithFreshAttempts();
        return true;
      } catch (error) {
        if (!disposed && !leaveSent) {
          reportTransportError(
            error instanceof Error ? error : new ServerRoomTransportError(error),
          );
        }
        return false;
      }
    })().finally(() => {
      reconnectAttempt = null;
    });
    return reconnectAttempt;
  };

  const handleMissingRoom = () => {
    // Preserve final standings and the explicit leave flow after normal cleanup.
    // A local clock or a transport failure alone must never evict a live player.
    if (disposed || leaveSent || !latestState || isTerminalState()) return;
    disposeRoom();
    clearStoredServerRoomSession(options.accountId);
    dispatchWindowEvent<PokeLoungeFreshSessionRequiredDetail>(
      POKE_LOUNGE_FRESH_SESSION_REQUIRED_EVENT,
      { roomCode: activeRoomId, reason: "room-expired" },
    );
  };

  // The server closes a room once no human has been connected for a minute and keeps the closed
  // room for one more. A player who returns in that window must not be left in a dead field.
  function handleClosedRoom(room?: ServerRoomState) {
    if (disposed || leaveSent) return;
    // Only a 410 response comes without the room. A request with an old revision gets a
    // 409 that carries the room, so the player who stayed still sees the reason.
    const closeReason = room?.closeReason;
    const stayed = room !== undefined && isLastPlayerStaying(room, serverPlayerId);
    recordClientBreadcrumb("room.closed");
    disposeRoom();
    clearStoredServerRoomSession(options.accountId);
    dispatchWindowEvent<PokeLoungeFreshSessionRequiredDetail>(
      POKE_LOUNGE_FRESH_SESSION_REQUIRED_EVENT,
      {
        roomCode: activeRoomId,
        reason: stayed
          ? "opponents-left"
          : !closeReason || closeReason === "no-human-participants"
            ? "room-closed"
            : "room-expired",
      },
    );
  }

  const requestRoom = async (path: string, init?: RequestInit): Promise<ServerRoomState> => {
    let httpResponse: RoomHttpResponse;

    try {
      httpResponse = await fetchResponseWithTimeout(`${getApiBaseUrl()}${path}`, {
        ...init,
        cache: "no-store",
        headers: {
          ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...init?.headers,
          ...(!init?.method || init.method === "GET"
            ? { "X-Player-Id": serverPlayerId, "X-Session-Id": sessionId }
            : {}),
        },
      });
    } catch (error) {
      throw new ServerRoomFetchError(error);
    }
    try {
      return decodeRoomResponse(httpResponse, parseServerRoomState);
    } catch (error) {
      if (isRoomNotFoundRequestError(error)) handleMissingRoom();
      throw error;
    }
  };

  const requestCompetitiveSeat = async (): Promise<CompetitiveProjection | null> => {
    const idToken = readIdToken();
    if (!idToken) {
      return null;
    }

    let httpResponse: RoomHttpResponse;
    try {
      httpResponse = await fetchResponseWithTimeout(
        `${getApiBaseUrl()}/poke-lounge/rooms/${activeRoomId}/competitive-seat`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${idToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sessionId }),
        },
      );
    } catch (error) {
      throw new ServerRoomFetchError(error);
    }

    return decodeRoomResponse(httpResponse, body =>
      body === null ? null : parseCompetitiveProjection(body),
    );
  };

  const enqueueMutation = <T>(operation: () => Promise<T>): Promise<T> => {
    const pending = mutationQueue.then(operation);
    mutationQueue = pending.then(
      function handleResolved() {
        return undefined;
      },
      function handleResolved() {
        return undefined;
      },
    );

    return pending;
  };

  const mutateRoom = (
    path: string,
    body: unknown | (() => unknown | Promise<unknown>),
    revisionResolver: () => number | Promise<number>,
    idempotencyKey = createIdempotencyKey(),
  ): Promise<ServerRoomState> => {
    return enqueueMutation(async function callback() {
      const resolvedBody = typeof body === "function" ? await body() : body;
      const expectedRevision = await revisionResolver();
      const send = (revision: number) =>
        requestRoom(path, {
          method: "POST",
          headers: {
            "X-Idempotency-Key": idempotencyKey,
            "If-Match-Revision": String(revision),
          },
          body: JSON.stringify(resolvedBody),
        });

      try {
        return await retryOneNetworkFailure(function callback() {
          return send(expectedRevision);
        });
      } catch (error) {
        const conflict = getServerRoomConflict(error);

        if (conflict?.snapshot) {
          applySnapshot(conflict.snapshot);
        } else if (conflict?.code === REVISION_CONFLICT_CODE && latestState) {
          // No snapshot came with the conflict; refresh so a retry can use the current revision.
          requestOnlineRecovery();
        }

        throw error;
      }
    });
  };

  /** 참가자 본인의 명령을 최신 방 버전과 새 명령 ID로 보낸다. */
  const postParticipantCommand = (
    action: string,
    fields: Record<string, unknown> = {},
  ): Promise<ServerRoomState> =>
    mutateRoom(
      `/poke-lounge/rooms/${activeRoomId}/${action}`,
      { playerId: serverPlayerId, sessionId, ...fields },
      getLatestRevision,
    );

  const mutateIdempotentRoom = (
    path: string,
    body: unknown,
    idempotencyKey: string,
  ): Promise<ServerRoomState> => {
    return enqueueMutation(async function callback() {
      try {
        return await retryOneNetworkFailure(function callback() {
          return requestRoom(path, {
            method: "POST",
            headers: { "X-Idempotency-Key": idempotencyKey },
            body: JSON.stringify(body),
          });
        });
      } catch (error) {
        const conflict = getServerRoomConflict(error);
        if (conflict?.snapshot) {
          applySnapshot(conflict.snapshot);
        }
        throw error;
      }
    });
  };

  const clearInitialWorkflowTimer = (resetAttempt = true) => {
    if (initialWorkflowTimer !== null) {
      window.clearTimeout(initialWorkflowTimer);
      initialWorkflowTimer = null;
    }

    if (resetAttempt) {
      initialWorkflowAttempt = 0;
    }
  };

  const retryInitialWorkflow = () => {
    if (disposed || initialWorkflowStage === "complete") {
      return;
    }

    clearInitialWorkflowTimer(false);
    emitConnectionStatus("connecting");
    if (initialWorkflowInFlight) {
      initialWorkflowRetryQueued = true;
      return;
    }

    void runInitialWorkflow();
  };

  const scheduleInitialWorkflowRetry = (error: unknown) => {
    if (disposed || initialWorkflowStage === "complete") {
      return;
    }

    const recoverable =
      !(
        initialWorkflowStage === "open" &&
        getServerRoomConflict(error)?.code === IDEMPOTENCY_CONFLICT_CODE
      ) && isRecoverableInitialWorkflowError(error);
    if (!recoverable) clearPendingRoomEntry(initialOpenIdempotencyKey);
    const creatingRoom =
      (options.createRoom === true || options.quickPlay === true) && options.resumeRoom !== true;
    const detail = createInitialWorkflowErrorDetail(
      initialWorkflowStage,
      error,
      recoverable,
      creatingRoom,
    );
    emitConnectionStatus("offline");
    dispatchServerRoomError(
      {
        ...detail,
        ...(initialWorkflowStage === "open" && !creatingRoom ? { entryOperation: "join" } : {}),
        ...(recoverable ? { retry: retryInitialWorkflow } : {}),
      },
      error,
    );

    if (!recoverable || initialWorkflowTimer !== null) {
      return;
    }

    const delayMs = exponentialBackoffDelayMs(
      RECOVERY_INITIAL_DELAY_MS,
      initialWorkflowAttempt,
      INITIAL_WORKFLOW_RETRY_MAX_DELAY_MS,
    );
    initialWorkflowAttempt += 1;
    initialWorkflowTimer = window.setTimeout(function handleTimeout() {
      initialWorkflowTimer = null;
      retryInitialWorkflow();
    }, delayMs);
  };

  const applyExpectedTransitionSnapshot = (
    state: ServerRoomState,
    repeatUntilProgress = false,
  ): boolean => {
    const applied = applySnapshot(state);
    if (applied) {
      scheduleOnlineStaleRecovery(ONLINE_STALE_RECOVERY_DELAY_MS, true, repeatUntilProgress);
    }

    return applied;
  };

  const updateReady = async (ready: boolean) => {
    const state = await postParticipantCommand("ready", { ready });
    applyExpectedTransitionSnapshot(state);
  };

  const partyPublication = createPartyPublication({
    getServerPlayerId: () => serverPlayerId,
    isClosed: () => disposed || leaveSent,
    getLatestState: () => latestState,
    getServerNowMs: () => getServerNowMs(),
    createIdempotencyKey: () => createIdempotencyKey(),
    postPartySnapshot: (createPartyBody, idempotencyKey) =>
      mutateRoom(
        `/poke-lounge/rooms/${activeRoomId}/party-snapshot`,
        () => ({ playerId: serverPlayerId, sessionId, ...createPartyBody() }),
        getLatestRevision,
        idempotencyKey,
      ),
    requestLatestRoom: () => requestRoom(`/poke-lounge/rooms/${activeRoomId}`),
    applySnapshot: state => !isEndedByOwnLeave(state) && applySnapshot(state),
    applyAcceptedSnapshot: state => applyExpectedTransitionSnapshot(state),
    emitPartyAccepted: acceptance => emit("PARTY_ACCEPTED", acceptance),
    reportRejected: error => reportStateApplyFailure("PARTY_SNAPSHOT_REJECTED", error),
    reportFailure: error => reportPartyPublicationFailure(error),
  });

  const isRoundReadyBlocked = () => moveLearningPending || partyPublication.hasPending();

  const updateRoundReady = async (roundIndex: number) => {
    if (isRoundReadyBlocked()) return;
    if (
      !roundReadyCommand ||
      roundReadyCommand.roomCode !== activeRoomId ||
      roundReadyCommand.roundIndex !== roundIndex
    ) {
      roundReadyCommand = {
        roomCode: activeRoomId,
        roundIndex,
        idempotencyKey: createIdempotencyKey(),
      };
    }

    const command = roundReadyCommand;
    const state = await enqueueMutation(function callback() {
      return retryOneNetworkFailure(function callback() {
        return requestRoom(`/poke-lounge/rooms/${activeRoomId}/round-ready`, {
          method: "POST",
          headers: { "X-Idempotency-Key": command.idempotencyKey },
          body: JSON.stringify({ playerId: serverPlayerId, sessionId, roundIndex }),
        });
      });
    });
    applyExpectedTransitionSnapshot(state, true);
  };

  const { scheduleRoomClockRefresh, clearRoomClockRefresh } = createRoomClockRefresh({
    getServerPlayerId: () => serverPlayerId,
    isDisposed: () => disposed,
    getLatestState: () => latestState,
    getServerNowMs: () => getServerNowMs(),
    requestRoom: path => requestRoom(path),
    applySnapshot: state => !isEndedByOwnLeave(state) && applySnapshot(state),
    isRoundReadyBlocked,
    updateRoundReady,
  });

  const isTerminalState = () =>
    latestState?.status === "completed" || latestState?.status === "closed";

  const emitRoomSubscription = () => {
    if (!roomSocket || !socketConnected || activeRoomId === PENDING_ROOM_ID) {
      return;
    }

    roomSocket.emit("room.subscribe", {
      roomCode: activeRoomId,
      playerId: serverPlayerId,
      sessionId,
      ...(usageVisitorId ? { visitorId: usageVisitorId } : {}),
      afterRevision: Math.max(0, lastAppliedTerminalRevision),
      ...(roomInstanceId ? { roomInstanceId } : {}),
    });
  };

  const hasActiveRoom = () => activeRoomId !== PENDING_ROOM_ID;

  // Leaving can end the game for the player who stays. The one leaving must not see those final
  // standings while the leave response is still on its way. A revision conflict still applies them,
  // because the next leave attempt needs that revision.
  const isEndedByOwnLeave = (room: ServerRoomState) =>
    leaveSent &&
    room.status === "completed" &&
    !room.participants.some(p => p.playerId === serverPlayerId && p.connected);

  const staleRecovery = createOnlineStaleRecovery({
    canExpectProgress: () =>
      !disposed &&
      !cursorRegression &&
      !isTerminalState() &&
      socketConnected &&
      latestState !== null &&
      hasActiveRoom(),
    getProgress: () => ({
      activeRoomId,
      latestState,
      roomRevision: lastAppliedRoomRevision,
      terminalRevision: lastAppliedTerminalRevision,
      assignment: currentAssignmentProjection,
    }),
    getServerNowMs: () => getServerNowMs(),
    requestOnlineRecovery: () => requestOnlineRecovery(),
  });
  const {
    clearOnlineStaleRecovery,
    clearProgressedOnlineStaleRecovery,
    scheduleCurrentTurnDeadlineRecovery,
    scheduleOnlineStaleRecovery,
  } = staleRecovery;

  const {
    clearRecoveryTimer,
    isRecoveryInFlight,
    requestOnlineRecovery,
    requestTerminalRecovery,
    runRecovery,
    scheduleRecovery,
  } = createRoomRecovery({
    isStopped: () => disposed || cursorRegression,
    hasActiveRoom,
    isTerminalState,
    getTerminalRevision: () => lastAppliedTerminalRevision,
    requestLatestRoom: () =>
      requestRoom(
        `/poke-lounge/rooms/${activeRoomId}?afterRevision=${Math.max(0, lastAppliedTerminalRevision)}`,
      ),
    applyRecoveredRoom: recovered => {
      if (isEndedByOwnLeave(recovered)) return false;
      const applied = applySnapshot(recovered);
      if (applied) replayCompletedTerminalProjections(recovered);
      return applied;
    },
    reportApplyFailure: error => reportStateApplyFailure("RECOVERY_SNAPSHOT_APPLY_FAILED", error),
    subscription: {
      isSocketConnected: () => socketConnected,
      isFailed: () => subscriptionFailed,
      setFailed: failed => {
        subscriptionFailed = failed;
      },
      isRetryRequired: () => subscriptionRetryRequired,
      subscribe: emitRoomSubscription,
    },
    staleRecovery,
  });

  const { scheduleRoomLivenessCheck, clearRoomLivenessCheck } = createRoomLivenessCheck({
    getProbedRoomExpiresAtMs: () =>
      disposed || leaveSent || cursorRegression || !latestState || isTerminalState()
        ? null
        : latestState.expiresAtMs,
    getServerNowMs: () => getServerNowMs(),
    probeRoom: () => runRecovery("online-probe"),
  });

  const handleVisibilityRecovery = () => {
    if (visibilityRecoveryDocument?.visibilityState !== "visible") {
      clearOnlineStaleRecovery();
      return;
    }

    scheduleRoomLivenessCheck(true);
  };

  const registerVisibilityRecovery = () => {
    if (visibilityRecoveryDocument || typeof document === "undefined") {
      return;
    }

    visibilityRecoveryDocument = document;
    visibilityRecoveryDocument.addEventListener("visibilitychange", handleVisibilityRecovery);
  };

  const handleSocketConnect = () => {
    if (disposed || cursorRegression || !roomSocket || activeRoomId === PENDING_ROOM_ID) {
      return;
    }

    socketConnected = true;
    emitConnectionStatus("connecting");
    subscriptionFailed = true;
    subscriptionRetryRequired = true;
    clearRecoveryTimer();
    emitRoomSubscription();
    void runRecovery();
    scheduleOnlineStaleRecovery();
  };

  const handleSocketDisconnect = () => {
    finishReconnect?.(false);
    socketConnected = false;
    subscriptionRetryRequired = false;
    clearResyncRequest();
    emitConnectionStatus("offline");
    clearOnlineStaleRecovery();
    scheduleRecovery();
  };

  const handleSocketConnectError = () => {
    socketConnected = false;
    subscriptionRetryRequired = false;
    clearResyncRequest();
    emitConnectionStatus("offline");
    subscriptionFailed = true;
    clearOnlineStaleRecovery();
    scheduleRecovery();
  };

  const handleSocketHealth = (status: unknown) => {
    if (disposed) return;
    if (status !== "online" && status !== "offline" && status !== "connecting") return;
    socketHealth = status;
    if (status === "offline") emitConnectionStatus("offline");
    else if (socketConnected) {
      emitConnectionStatus(status === "online" && !subscriptionFailed ? "online" : "connecting");
    }
  };

  const handleSocketReplaced = () => {
    // After a leave the server rejects this socket the same way as a replaced one. If the leave
    // fails, the socket's reconnect settles again which connection stays.
    if (disposed || leaveSent) return;
    disposeRoom();
    dispatchWindowEvent<PokeLoungeFreshSessionRequiredDetail>(
      POKE_LOUNGE_FRESH_SESSION_REQUIRED_EVENT,
      { roomCode: activeRoomId, reason: "room-replaced" },
    );
  };

  const publishSharedWorldSnapshot = (
    type: "PLAYER_MOVED" | "PLAYER_MOVEMENT_ENDED" | "PLAYER_CHANGED_MAP",
  ) => {
    if (
      leaveSent ||
      !socketConnected ||
      !roomSocket ||
      !latestSharedWorldSnapshot ||
      isTerminalState()
    ) {
      return;
    }

    const { map, x, y, facing } = latestSharedWorldSnapshot;
    roomSocket.emit("room.player-event", {
      type,
      snapshot: {
        map,
        x,
        y,
        facing,
      },
    });
  };

  // 소켓 on/off에 같은 함수 참조를 넘기도록 한 번만 꺼내 쓴다.
  const {
    clearResyncRequest,
    createCurrentPlayersPayload,
    forgetPlayer,
    handleSharedWorldEvent,
    handleWorldCursor,
    handleWorldSnapshot,
  } = createSharedWorldSync({
    serverPlayerId,
    getActiveRoomId: () => activeRoomId,
    emit,
    reportInvalid: reportSocketEventInvalid,
    canSendResync: () => socketConnected && roomSocket !== null && activeRoomId !== PENDING_ROOM_ID,
    sendResync: () => {
      roomSocket?.emit("room.world-resync", { roomCode: activeRoomId });
    },
  });

  const handleSocketSnapshot = (event: unknown) => {
    let room: ServerRoomState;

    try {
      room = parseSocketRoomEvent(event);
    } catch (error) {
      recordClientBreadcrumb("socket.snapshot_failed", { stage: "socket", causeType: "schema" });
      const snapshot = captureClientDiagnosticFailure(error, {
        stage: "socket",
        causeType: "schema",
      });
      reportClientDiagnostic({ kind: "room", code: "WS_SNAPSHOT_SCHEMA_FAILED", error, snapshot });
      subscriptionFailed = true;
      scheduleRecovery();
      return;
    }

    if (isEndedByOwnLeave(room)) return;

    const terminalRevisionBeforeSnapshot = lastAppliedTerminalRevision;
    const applied = applySnapshot(room);

    if (
      socketConnected &&
      room.roomCode === activeRoomId &&
      (applied || lastAppliedTerminalRevision > terminalRevisionBeforeSnapshot)
    ) {
      const canResume =
        room.status === "completed" ||
        (room.status !== "closed" &&
          room.participants.some(p => p.playerId === serverPlayerId && p.connected));
      finishReconnect?.(canResume);
      if (canResume) {
        subscriptionFailed = false;
        subscriptionRetryRequired = false;
        emitConnectionStatus("online");
        clearRecoveryTimer();
      }
    }

    if (room.roomCode === activeRoomId) {
      publishSharedWorldSnapshot("PLAYER_CHANGED_MAP");
    }
  };

  const handleSubscriptionError = () => {
    if (disposed || cursorRegression) {
      return;
    }

    subscriptionFailed = true;
    subscriptionRetryRequired = true;
    clearResyncRequest();
    emitConnectionStatus("connecting");
    clearOnlineStaleRecovery();
    scheduleRecovery();
  };

  const handleRevisionConflict = (event: unknown) => {
    let room: ServerRoomState;

    try {
      room = parseSocketRoomEvent(event);
    } catch (error) {
      reportSocketEventInvalid("WS_REVISION_CONFLICT_SCHEMA_FAILED", error);
      return;
    }

    if (room.roomCode !== activeRoomId || room.revision >= lastAppliedRoomRevision) {
      return;
    }

    cursorRegression = true;
    finishReconnect?.(false);
    subscriptionFailed = false;
    clearRecoveryTimer();
    clearOnlineStaleRecovery();
    clearRoomClockRefresh();
    roomSocket?.disconnect();
    clearStoredServerRoomSession(options.accountId);
    const cursorError = new Error(
      "Poke Lounge room cursor regressed; a fresh room session is required",
    );
    if (options.onTransportError) {
      options.onTransportError(cursorError);
    } else {
      console.error(cursorError);
    }
    dispatchServerRoomError(
      {
        code: "CURSOR_REGRESSION",
        message: cursorError.message,
        recoverable: false,
      },
      cursorError,
    );
    dispatchWindowEvent(POKE_LOUNGE_FRESH_SESSION_REQUIRED_EVENT, {
      roomCode: activeRoomId,
    });
    void requestLeave().catch(function handleRejected() {});
  };

  const ensureSocket = () => {
    if (roomSocket || disposed || cursorRegression || activeRoomId === PENDING_ROOM_ID) {
      return;
    }

    roomSocket = socketFactory(`${getApiBaseUrl().replace(/\/$/, "")}/poke-lounge`);
    roomSocket.on("connect", handleSocketConnect);
    roomSocket.on("connect_error", handleSocketConnectError);
    roomSocket.on("disconnect", handleSocketDisconnect);
    roomSocket.on("connection-status", handleSocketHealth);
    roomSocket.on("room.connection-replaced", handleSocketReplaced);
    roomSocket.on("room.snapshot", handleSocketSnapshot);
    roomSocket.on("room.player-event", handleSharedWorldEvent);
    roomSocket.on("room.world-snapshot", handleWorldSnapshot);
    roomSocket.on("room.world-cursor", handleWorldCursor);
    roomSocket.on("room.subscription-error", handleSubscriptionError);
    roomSocket.on("room.revision-conflict", handleRevisionConflict);

    if (roomSocket.connected) {
      handleSocketConnect();
    }
  };

  const applySnapshot = (state: ServerRoomState): boolean => {
    // Ignore in-flight responses from an expired/disposed session.
    if (disposed) return false;
    if (!state.roomInstanceId || (roomInstanceId && state.roomInstanceId !== roomInstanceId))
      return false;
    roomInstanceId = state.roomInstanceId;
    const acceptsCreatedRoom = activeRoomId === PENDING_ROOM_ID;

    if (!acceptsCreatedRoom && state.roomCode !== activeRoomId) {
      return false;
    }

    // Keep one offset per room so network jitter cannot move an unchanged revision's deadlines.
    if (serverClockOffsetMs === null && state.serverNowMs !== undefined) {
      serverClockOffsetMs = state.serverNowMs - Date.now();
    }

    if (
      latestState &&
      state.revision === lastAppliedRoomRevision &&
      !hasSameCanonicalRoomProjection(latestState, state)
    ) {
      requestTerminalRecovery();
      return false;
    }

    if (!freshTerminalBaselineInitialized) {
      lastAppliedTerminalRevision = state.revision;
      freshTerminalBaselineInitialized = true;
    }

    try {
      applyTerminalTransitions(state.competitiveTransitions);
    } catch (error) {
      reportStateApplyFailure("TERMINAL_TRANSITIONS_APPLY_FAILED", error);
      requestTerminalRecovery();
      return false;
    }

    if (state.revision < lastAppliedRoomRevision) {
      return false;
    }

    const previousState = latestState;
    const previousAssignment = currentAssignmentProjection;
    latestState = state;
    const reward = [...state.competitiveTransitions]
      .reverse()
      .find(
        transition =>
          transition.projection.playerIds.includes(serverPlayerId) &&
          transition.projection.currentState.playersById[serverPlayerId]?.team.some(
            member => (member.experienceGained ?? 0) > 0,
          ),
      );
    if (reward && !hydratedTournamentRewards.has(reward.terminalEventId)) {
      hydratedTournamentRewards.add(reward.terminalEventId);
      void room.completeTournamentProgression!(reward.projection.matchId)
        .then(party => {
          if (!disposed) {
            partyPublication.dropPendingUnlessPublishing();
            emit("TOURNAMENT_REWARD", { party });
          }
        })
        .catch(error => {
          hydratedTournamentRewards.delete(reward.terminalEventId);
          reportPartyPublicationFailure(error);
        });
    }
    // Terminal handler failures are isolated; recovery can replay cached projections.
    const handlerFailuresBefore = roomEventHandlerFailures;
    lastAppliedRoomRevision = state.revision;
    activeRoomId = state.roomCode;
    updateClientDiagnosticContext({
      roomInstanceId: state.roomInstanceId ?? roomInstanceId,
      round: state.round.index,
      phase: state.round.phase,
      revision: state.revision,
    });
    if (
      previousState?.round.index !== state.round.index ||
      previousState?.round.phase !== state.round.phase
    ) {
      recordClientBreadcrumb("round.changed");
    }
    latestCompetitionKind = resolveCompetitionKind(state, latestCompetitionKind);

    if (state.status === "closed" || state.status === "completed") {
      clearStoredServerRoomResume(options.accountId, roomRunId);
      // Leave once this snapshot has finished applying.
      if (state.status === "closed") queueMicrotask(() => handleClosedRoom(state));
    } else if (
      readStoredIdentity(options.accountId)?.dismissedRoomRunId !== roomRunId &&
      state.participants.some(function testItem(participant) {
        return participant.playerId === serverPlayerId;
      })
    ) {
      persistRoomResume(state, roomInstanceId);
    }

    emit("CURRENT_PLAYERS", createCurrentPlayersPayload());
    if (options.sharedWorldOnly && previousState) {
      const connectedPlayerIds = new Set(
        state.participants
          .filter(function filterItem(participant) {
            return participant.connected;
          })
          .map(function mapItem(participant) {
            return participant.playerId;
          }),
      );
      for (const participant of previousState.participants) {
        if (
          participant.connected &&
          participant.playerId !== serverPlayerId &&
          !connectedPlayerIds.has(participant.playerId)
        ) {
          emit("PLAYER_LEFT", { sessionId: participant.playerId });
          forgetPlayer(participant.playerId);
        }
      }
    }

    const selectedAssignment = selectCompetitiveAssignment(
      state.competitiveAssignments,
      serverPlayerId,
      state.round.index,
    );
    if (selectedAssignment) {
      applyCurrentAssignmentProjection(selectedAssignment);
    } else if (
      currentAssignmentProjection &&
      !canReplayCompetitiveAssignment(currentAssignmentProjection)
    ) {
      currentAssignmentProjection = null;
    }

    emitTournamentProjection(state);

    if (
      previousAssignment &&
      !terminalMatchIds.has(previousAssignment.matchId) &&
      hasCompletedBracketMatch(state, previousAssignment.bracketMatchId) &&
      !completedBracketRecoveryMatchIds.has(previousAssignment.matchId)
    ) {
      completedBracketRecoveryMatchIds.add(previousAssignment.matchId);
      requestTerminalRecovery();
    }

    clearProgressedOnlineStaleRecovery();

    if (isTerminalState()) {
      clearRecoveryTimer();
      clearOnlineStaleRecovery();
    }
    scheduleRoomClockRefresh();
    scheduleRoomLivenessCheck();
    if (previousState && previousState.status !== state.status && !partyPublication.isLocked()) {
      partyPublication.resumePending();
    }

    if (
      roomEventHandlerFailures !== handlerFailuresBefore &&
      handlerRecoveryRevision !== state.revision &&
      state.status !== "completed" &&
      state.status !== "closed"
    ) {
      handlerRecoveryRevision = state.revision;
      requestTerminalRecovery();
    }

    return true;
  };

  const applyTerminalTransitions = (transitions: CompetitiveTerminalTransition[]) => {
    for (const transition of transitions) {
      if (transition.terminalRoomRevision <= lastAppliedTerminalRevision) {
        continue;
      }

      mergeTerminalTransition(transition);
      lastAppliedTerminalRevision = transition.terminalRoomRevision;
    }
  };

  const mergeTerminalTransition = (transition: CompetitiveTerminalTransition): boolean => {
    const cachedByEvent = recentTerminalProjections.find(function findItem(cached) {
      return cached.terminalEventId === transition.terminalEventId;
    });
    const cachedByMatch = recentTerminalProjections.find(function findItem(cached) {
      return cached.projection.matchId === transition.projection.matchId;
    });

    if (cachedByEvent || cachedByMatch) {
      if (
        cachedByEvent?.projection.matchId !== transition.projection.matchId ||
        cachedByMatch?.terminalEventId !== transition.terminalEventId
      ) {
        throw new CompetitiveProjectionSchemaError();
      }
      return false;
    }

    const previousCache = recentTerminalProjections;
    recentTerminalProjections = [...recentTerminalProjections, transition]
      .sort(compareTerminalTransitions)
      .slice(-MAX_RECENT_TERMINAL_PROJECTIONS);
    rebuildTerminalCacheKeys();

    try {
      emit("COMPETITIVE_STATE", createCompetitivePayload(transition.projection));
    } catch (error) {
      recentTerminalProjections = previousCache;
      rebuildTerminalCacheKeys();
      throw error;
    }

    return true;
  };

  const rebuildTerminalCacheKeys = () => {
    terminalMatchIds.clear();
    for (const transition of recentTerminalProjections) {
      terminalMatchIds.add(transition.projection.matchId);
    }
  };

  const replayTerminalProjection = (matchId: string): boolean => {
    const transition = recentTerminalProjections.find(
      cached => cached.projection.matchId === matchId,
    );
    if (!transition) return false;
    emit("COMPETITIVE_STATE", createCompetitivePayload(transition.projection));
    return true;
  };

  const replayCompletedTerminalProjections = (state: ServerRoomState): void => {
    for (const transition of recentTerminalProjections) {
      if (
        hasCompletedBracketMatch(state, transition.projection.bracketMatchId) ||
        getBracketMatchGameRound(transition.projection.bracketMatchId) < state.round.index
      ) {
        emit("COMPETITIVE_STATE", createCompetitivePayload(transition.projection));
      }
    }
  };

  const applyCurrentAssignmentProjection = (projection: CompetitiveProjection) => {
    if (
      !canReplayCompetitiveAssignment(projection) ||
      !isCompetitiveProjectionAtLeastAsCurrent(currentAssignmentProjection, projection)
    ) {
      return;
    }

    const previousCompetitionKind = latestCompetitionKind;
    latestCompetitionKind = projection.kind;
    currentAssignmentProjection = projection;
    const payload = createCompetitivePayload(projection);
    const assignmentKey = `${projection.matchId}:${projection.assignmentRevision}`;

    if (announcedCompetitiveAssignmentKey !== assignmentKey) {
      announcedCompetitiveAssignmentKey = assignmentKey;
      emit("COMPETITIVE_ASSIGNMENT", payload);
    }
    emit("COMPETITIVE_STATE", payload);
    if (!isRecoveryInFlight()) {
      scheduleCurrentTurnDeadlineRecovery();
    }

    if (latestState && previousCompetitionKind !== latestCompetitionKind) {
      emitTournamentProjection(latestState);
    }
  };

  const createTournamentProjectionPayload = (
    state: ServerRoomState,
  ): RoomEvent["TOURNAMENT_STATE"] => {
    const tournament = mapServerTournamentPlayerIds(
      state.tournament,
      mapServerPlayerIdForLocalStore,
    );
    const seedByPlayerId = new Map(
      tournament.bracket?.participants.map(function mapItem(participant) {
        return [participant.playerId, participant.seed];
      }) ?? [],
    );

    return {
      revision: state.revision,
      roomCode: state.roomCode,
      hostPlayerId: state.hostPlayerId ? mapServerPlayerIdForLocalStore(state.hostPlayerId) : null,
      roundIndex: state.round.index,
      roomStatus: state.status,
      // Only compared with known reasons: an unknown one shows the standings without a notice.
      ...(state.closeReason ? { closeReason: state.closeReason } : {}),
      aiFillEnabled: state.aiFillEnabled,
      starterSelection: {
        mode: state.starterMode,
        seed: `${state.roomInstanceId}:${serverPlayerId}`,
      },
      roomRound: {
        ...state.round,
        startedAtMs:
          state.round.startedAtMs === null
            ? null
            : state.round.startedAtMs - (serverClockOffsetMs ?? 0),
        endsAtMs:
          state.round.endsAtMs === null ? null : state.round.endsAtMs - (serverClockOffsetMs ?? 0),
      },
      // Seed order must use server IDs, not the local-save alias assigned below.
      participants: sortTournamentParticipantsByJoinOrder(state.participants).map(
        function mapItem(participant) {
          const playerId = mapServerPlayerIdForLocalStore(participant.playerId);

          return {
            playerId,
            startPosition: getRoundStartPosition(
              participant.playerId,
              state.participants.filter(p => p.role === "participant").map(p => p.playerId),
            ),
            displayName: participant.displayName,
            ...(participant.controller === "ai"
              ? {
                  controller: "ai" as const,
                  aiDifficulty: participant.aiDifficulty ?? DEFAULT_AI_DIFFICULTY,
                }
              : {}),
            role: participant.role,
            ready: participant.ready,
            partyReady: Object.hasOwn(state.partySnapshots, participant.playerId),
            connected: participant.connected,
            seed: seedByPlayerId.get(playerId) ?? null,
          };
        },
      ),
      tournament,
      ownPlayerId: localPlayerId,
      competitionKind: latestCompetitionKind,
      finalStandings: state.finalStandings.map(function mapItem(standing) {
        return {
          ...standing,
          playerId: mapServerPlayerIdForLocalStore(standing.playerId),
        };
      }),
    };
  };

  const emitTournamentProjection = (state: ServerRoomState) => {
    emit("TOURNAMENT_STATE", createTournamentProjectionPayload(state));
  };

  const createCompetitivePayload = (
    projection: CompetitiveProjection,
  ): RoomEvent["COMPETITIVE_STATE"] => {
    const spectating = !projection.playerIds.includes(serverPlayerId);
    return {
      projection: {
        ...projection,
        turnEndsAtMs: projection.turnEndsAtMs - (serverClockOffsetMs ?? 0),
      },
      ownPlayerId: serverPlayerId,
      viewPlayerId: selectCompetitiveViewPlayerId(projection, serverPlayerId),
      spectating,
    };
  };

  const canReplayCompetitiveAssignment = (projection: CompetitiveProjection): boolean =>
    projection.status !== "completed" &&
    latestState?.tournament.activeMatchAuthority === "server" &&
    getReadyMatchIds(latestState.tournament).has(projection.bracketMatchId);

  const replayLatestEvent = (type: RoomMessage, handler: Handler<RoomMessage>) => {
    if (type === "CONNECTION_STATUS" && connectionStatusAnnounced) {
      handler({ connectionStatus });
      return;
    }

    if (latestState && type === "CURRENT_PLAYERS") {
      handler(createCurrentPlayersPayload());
      return;
    }

    if (latestState && type === "TOURNAMENT_STATE") {
      handler(createTournamentProjectionPayload(latestState));
      return;
    }

    if (type === "COMPETITIVE_STATE") {
      for (const transition of recentTerminalProjections) {
        handler(createCompetitivePayload(transition.projection));
      }
      if (currentAssignmentProjection) {
        handler(createCompetitivePayload(currentAssignmentProjection));
      }
      return;
    }

    if (
      currentAssignmentProjection &&
      type === "COMPETITIVE_ASSIGNMENT" &&
      canReplayCompetitiveAssignment(currentAssignmentProjection)
    ) {
      handler(createCompetitivePayload(currentAssignmentProjection));
    }
  };

  function reportPartyPublicationFailure(error: unknown): void {
    reportTransportError(
      error instanceof Error ? error : new Error("Party synchronization failed"),
    );
  }

  const emitActionFailed = (
    command: RoomEvent["COMPETITIVE_ACTION"],
    status: number | null,
    message: string,
  ) => {
    emit("COMPETITIVE_ACTION_FAILED", {
      matchId: command.matchId,
      turn: command.turn,
      assignmentRevision: command.assignmentRevision,
      clientCommandId: command.clientCommandId,
      status,
      message,
    });
  };

  const submitCompetitiveAction = async (
    command: RoomEvent["COMPETITIVE_ACTION"],
  ): Promise<void> => {
    const projection = currentAssignmentProjection;
    if (
      projection?.matchId === command.matchId &&
      projection.assignmentRevision === command.assignmentRevision &&
      projection.currentTurn === command.turn &&
      getServerNowMs() >= projection.turnEndsAtMs
    ) {
      if (!replayTerminalProjection(command.matchId)) {
        emitActionFailed(command, null, "서버 상태를 다시 불러오는 중...");
      }
      requestOnlineRecovery();
      return;
    }

    let actionTrace: DiagnosticSnapshot["request"];
    const send = async () => {
      const idToken = readIdToken();
      const actionPath = idToken ? "actions" : "session-actions";
      const body = JSON.stringify({
        assignmentRevision: command.assignmentRevision,
        turn: command.turn,
        clientCommandId: command.clientCommandId,
        action: command.action,
        ...(!idToken ? { sessionId } : {}),
      });

      let httpResponse: RoomHttpResponse;
      try {
        httpResponse = await fetchResponseWithTimeout(
          `${getApiBaseUrl()}/poke-lounge/rooms/${activeRoomId}/matches/${command.matchId}/${actionPath}`,
          {
            method: "POST",
            headers: {
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
              "Content-Type": "application/json",
            },
            body,
          },
          command.clientCommandId,
        );
      } catch (error) {
        throw new ServerRoomFetchError(error);
      }

      actionTrace = { ...httpResponse.trace, stage: "apply", causeType: "client" };
      return decodeRoomResponse(httpResponse, parseCompetitiveProjectionContract);
    };

    try {
      const parsed = await retryOneNetworkFailure(send);
      if (disposed || leaveSent) return;
      const projection = parsed.projection;

      if (
        projection.matchId !== command.matchId ||
        projection.assignmentRevision !== command.assignmentRevision
      ) {
        throw new CompetitiveProjectionSchemaError();
      }

      if (projection.status !== "completed") {
        applyCurrentAssignmentProjection(projection);
        clearOnlineStaleRecovery();
        scheduleOnlineStaleRecovery(ONLINE_STALE_RECOVERY_DELAY_MS, true, true);
        return;
      }

      if (parsed.terminalMetadataState === "legacy-recovery-required") {
        requestTerminalRecovery();
        return;
      }

      if (
        parsed.terminalMetadataState !== "stable" ||
        typeof projection.terminalEventId !== "string" ||
        typeof projection.terminalRoomRevision !== "number"
      ) {
        throw new CompetitiveProjectionSchemaError();
      }

      mergeTerminalTransition({
        terminalEventId: projection.terminalEventId,
        terminalRoomRevision: projection.terminalRoomRevision,
        projection,
      });
      lastAppliedTerminalRevision = Math.max(
        lastAppliedTerminalRevision,
        projection.terminalRoomRevision,
      );
      clearOnlineStaleRecovery();
      scheduleOnlineStaleRecovery(ONLINE_STALE_RECOVERY_DELAY_MS, true, true);
    } catch (error) {
      if (disposed || leaveSent) return;
      const snapshot = captureClientDiagnosticSnapshot(actionTrace);
      reportClientDiagnostic({ kind: "room", code: "COMPETITIVE_ACTION_FAILED", error, snapshot });
      if (
        error instanceof ServerRoomRequestError &&
        error.status === 400 &&
        error.serverCode === "INVALID_INPUT"
      ) {
        emitActionFailed(command, error.status, "선택한 행동을 사용할 수 없습니다.");
        return;
      }
      if (!replayTerminalProjection(command.matchId)) {
        emitActionFailed(
          command,
          error instanceof ServerRoomRequestError ? error.status : null,
          "서버 상태를 다시 불러오는 중...",
        );
      }
      requestOnlineRecovery();
    }
  };

  const room: MultiplayerRoom = {
    get roomId() {
      return activeRoomId;
    },
    get roomInstanceId() {
      return roomInstanceId;
    },
    sessionId,
    async setLobbyReady(ready) {
      await updateReady(ready);
    },
    async setPreparationReady(roundIndex) {
      return acknowledgePreparation({
        isNeeded: () =>
          !disposed &&
          latestState?.status === "round-started" &&
          latestState.round.index === roundIndex &&
          latestState.round.startedAtMs === null &&
          !latestState.participants.find(p => p.playerId === serverPlayerId)?.ready,
        submit: () => postParticipantCommand("ready", { ready: true, roundIndex }),
        apply: applyExpectedTransitionSnapshot,
        isRevisionConflict,
      });
    },
    async startChampionship() {
      const state = await postParticipantCommand("start");
      applyExpectedTransitionSnapshot(state);
    },
    async addAiParticipant() {
      const state = await postParticipantCommand("ai-participants");
      applyExpectedTransitionSnapshot(state);
    },
    async setAiFillEnabled(enabled) {
      const state = await postParticipantCommand("ai-fill", { enabled });
      applyExpectedTransitionSnapshot(state);
    },
    async setAiDifficulty(aiPlayerId, difficulty) {
      const send = () =>
        postParticipantCommand(`ai-participants/${encodeURIComponent(aiPlayerId)}/difficulty`, {
          difficulty,
        });
      try {
        applyExpectedTransitionSnapshot(await send());
      } catch (error) {
        const snapshot = getServerRoomConflict(error)?.snapshot;
        if (!isRevisionConflict(error) || !snapshot || disposed) throw error;
        // mutateRoom already applied the conflict snapshot. A player's admission can advance
        // the room revision without invalidating this difficulty change.
        const ai = latestState?.participants.find(
          participant => participant.playerId === aiPlayerId && participant.controller === "ai",
        );
        if (
          latestState?.status !== "waiting" ||
          latestState.hostPlayerId !== serverPlayerId ||
          !ai
        ) {
          throw error;
        }
        if (ai.aiDifficulty !== difficulty) applyExpectedTransitionSnapshot(await send());
      }
    },
    async removeAiParticipant(aiPlayerId) {
      const state = await postParticipantCommand(
        `ai-participants/${encodeURIComponent(aiPlayerId)}/remove`,
      );
      applyExpectedTransitionSnapshot(state);
    },
    getServerNowMs,
    setMoveLearningPending(pending) {
      moveLearningPending = pending;
      if (!pending) scheduleRoomClockRefresh();
    },
    async synchronizePartyForTournament(snapshot) {
      if (partyPublication.isLocked()) return;
      await partyPublication.submit(snapshot);
      if (partyPublication.hasPending() && !partyPublication.isLocked())
        throw new Error("Party synchronization is pending");
    },
    async completeTournamentProgression(matchId, party) {
      if (party == null) {
        const current = await requestRoom(
          `/poke-lounge/rooms/${activeRoomId}/matches/${matchId}/progression-party`,
        );
        applyExpectedTransitionSnapshot(current);
        if (!current.progressionParty)
          throw new Error("Missing authoritative tournament reward party");
        return current.progressionParty;
      }
      const commandId = crypto.randomUUID();
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const next = await mutateRoom(
            `/poke-lounge/rooms/${activeRoomId}/party-snapshot`,
            {
              playerId: serverPlayerId,
              sessionId,
              competitiveParty: party,
              progressionMatchId: matchId,
            },
            getLatestRevision,
            commandId,
          );
          applyExpectedTransitionSnapshot(next);
          const value = next.progressionParty;
          if (!value) throw new Error("Missing authoritative tournament reward party");
          partyPublication.dropPendingUnlessPublishing();
          return value;
        } catch (error) {
          if (isRevisionConflict(error) && attempt < 2) continue;
          throw error;
        }
      }
      throw new Error("Tournament progression could not be saved");
    },
    connect(initialSnapshot) {
      if (disposed) {
        return;
      }

      if (connectStarted) {
        if (initialSnapshot && activeRoomId !== PENDING_ROOM_ID) {
          latestSharedWorldSnapshot = structuredClone(initialSnapshot);
          publishSharedWorldSnapshot("PLAYER_CHANGED_MAP");
          if (!options.sharedWorldOnly || options.competitiveRoundsEnabled) {
            void partyPublication.submit(initialSnapshot).catch(reportPartyPublicationFailure);
          }
        }
        return;
      }

      connectStarted = true;
      registerVisibilityRecovery();
      emitConnectionStatus("connecting");
      const snapshot = initialSnapshot ?? createDefaultSnapshot(sessionId, localPlayerId);
      localPlayerId = snapshot.playerId?.trim() || localPlayerId;
      initialWorkflowSnapshot = structuredClone(snapshot);
      latestSharedWorldSnapshot = structuredClone(snapshot);
      void runInitialWorkflow();
    },
    leave() {
      return requestLeave().then(function handleResolved() {
        if (disposed) {
          // Leave succeeded after navigation. Retire only this run, keeping the new page's identity.
          clearStoredServerRoomResume(options.accountId, roomRunId);
          return;
        }
        clearOnlineStaleRecovery();
        clearRoomLivenessCheck();
        clearStoredServerRoomSession(options.accountId);
      });
    },
    dispose: disposeRoom,
    send(type, payload) {
      if (disposed) {
        if (
          !reportedSendAfterDispose &&
          type !== "PLAYER_MOVED" &&
          type !== "PLAYER_MOVEMENT_ENDED" &&
          type !== "PLAYER_CHANGED_MAP"
        ) {
          reportedSendAfterDispose = true;
          reportClientDiagnostic({
            kind: "room",
            code: "ROOM_SEND_AFTER_DISPOSE",
            error: new Error(`send after dispose: ${type}`),
            snapshot: {
              at: Date.now(),
              context: { roomInstanceId: disposedRoomInstanceId },
              breadcrumbs: [],
            },
          });
        }
        return;
      }

      if (
        type === "PLAYER_MOVED" ||
        type === "PLAYER_MOVEMENT_ENDED" ||
        type === "PLAYER_CHANGED_MAP"
      ) {
        latestSharedWorldSnapshot = structuredClone(payload as PlayerSnapshot);
        publishSharedWorldSnapshot(type);
        if (
          type === "PLAYER_CHANGED_MAP" &&
          (!options.sharedWorldOnly || options.competitiveRoundsEnabled)
        ) {
          void partyPublication
            .submit(payload as PlayerSnapshot)
            .catch(reportPartyPublicationFailure);
        }
        return;
      }

      if (type === "COMPETITIVE_ACTION") {
        void submitCompetitiveAction(payload as RoomEvent["COMPETITIVE_ACTION"]).catch(
          function handleRejected(error) {
            reportTransportError(
              error instanceof Error ? error : new ServerRoomTransportError(error),
            );
          },
        );
        return;
      }

      // The scene's own report is not sent. The server decides every tournament result: it only
      // issues activeMatchAuthority "server" (apps/api-rust/src/domain.rs, Room::snapshot) and
      // rejects POST /result outright (apps/api-rust/src/http.rs).
      if (type === "TOURNAMENT_MATCH_RESULT") return;
    },
    on(type, handler) {
      const typedHandler = handler as Handler<RoomMessage>;
      const nextHandlers = handlers.get(type) ?? new Set<Handler<RoomMessage>>();
      nextHandlers.add(typedHandler);
      handlers.set(type, nextHandlers);
      replayLatestEvent(type, typedHandler);

      return function callback() {
        nextHandlers.delete(typedHandler);
      };
    },
  };

  function disposeRoom(): void {
    if (disposed) {
      return;
    }

    disposedRoomInstanceId = roomInstanceId;
    updateClientDiagnosticContext({ roomInstanceId });
    recordClientBreadcrumb("room.disposed");
    reportClientDiagnostic({
      kind: "runtime",
      code: "ROOM_DISPOSED",
      priority: "background",
      roomInstanceId,
      error: new Error("room disposed"),
    });
    disposed = true;
    finishReconnect?.(false);
    partyPublication.stop();
    emitConnectionStatus("offline");
    clearRecoveryTimer();
    clearInitialWorkflowTimer();
    clearOnlineStaleRecovery();
    clearRoomClockRefresh();
    clearRoomLivenessCheck();
    visibilityRecoveryDocument?.removeEventListener("visibilitychange", handleVisibilityRecovery);
    visibilityRecoveryDocument = null;
    if (roomSocket) {
      roomSocket.off("connect", handleSocketConnect);
      roomSocket.off("connect_error", handleSocketConnectError);
      roomSocket.off("disconnect", handleSocketDisconnect);
      roomSocket.off("connection-status", handleSocketHealth);
      roomSocket.off("room.connection-replaced", handleSocketReplaced);
      roomSocket.off("room.snapshot", handleSocketSnapshot);
      roomSocket.off("room.player-event", handleSharedWorldEvent);
      roomSocket.off("room.world-snapshot", handleWorldSnapshot);
      roomSocket.off("room.world-cursor", handleWorldCursor);
      roomSocket.off("room.subscription-error", handleSubscriptionError);
      roomSocket.off("room.revision-conflict", handleRevisionConflict);
      roomSocket.disconnect();
      roomSocket = null;
    }
    handlers.clear();
    resetClientDiagnosticContext();
  }

  async function openServerRoom(snapshot: PlayerSnapshot): Promise<ServerRoomState> {
    const participantBody = {
      playerId: serverPlayerId,
      sessionId,
      displayName: snapshot.displayName,
    };

    if (options.resumeRoom) {
      let current: ServerRoomState;
      try {
        current = await requestRoom(`/poke-lounge/rooms/${activeRoomId}`);
      } catch (error) {
        if (!(error instanceof ServerRoomRequestError) || error.status !== 403) {
          throw error;
        }
        const rejoined = await mutateIdempotentRoom(
          `/poke-lounge/rooms/${activeRoomId}/join`,
          participantBody,
          initialOpenIdempotencyKey,
        );
        resumeRejoinedParticipant = true;
        return rejoined;
      }
      if (
        current.participants.some(function testItem(participant) {
          return participant.playerId === serverPlayerId;
        })
      ) {
        if (
          current.status !== "waiting" &&
          !current.participants.some(p => p.playerId === serverPlayerId && p.connected)
        ) {
          throw new ServerRoomRequestError(410, { code: "POKE_LOUNGE_ROOM_REJOIN_BLOCKED" });
        }
        return current;
      }
      if (current.status !== "waiting") {
        throw new ServerRoomRequestError(410, null);
      }

      applySnapshot(current);
      const rejoined = await mutateRoom(
        `/poke-lounge/rooms/${activeRoomId}/join`,
        participantBody,
        getLatestRevision,
        initialOpenIdempotencyKey,
      );
      resumeRejoinedParticipant = true;
      return rejoined;
    }

    if (options.quickPlay) {
      return mutateIdempotentRoom(
        "/poke-lounge/rooms/quick-play",
        participantBody,
        initialOpenIdempotencyKey,
      );
    }

    const body = {
      ...participantBody,
      ...(options.createRoom && activeRoomId !== PENDING_ROOM_ID ? { roomCode: activeRoomId } : {}),
      ...(options.createRoom && options.roundDurationMs
        ? { roundDurationMs: options.roundDurationMs }
        : {}),
      ...(options.createRoom ? { visibility: options.visibility ?? "private" } : {}),
      ...(options.createRoom ? { starterMode: options.starterMode ?? "classic" } : {}),
      ...(options.createRoom ? { aiFillEnabled: options.aiFillEnabled ?? true } : {}),
    };

    if (options.createRoom) {
      return mutateRoom(
        "/poke-lounge/rooms",
        body,
        function callback() {
          return 0;
        },
        initialOpenIdempotencyKey,
      );
    }

    return mutateIdempotentRoom(
      `/poke-lounge/rooms/${activeRoomId}/join`,
      body,
      initialOpenIdempotencyKey,
    );
  }

  function finishInitialWorkflowForTerminalRoom(): boolean {
    if (!isTerminalState()) {
      return false;
    }

    initialWorkflowStage = "complete";
    clearPendingRoomEntry(initialOpenIdempotencyKey);
    clearInitialWorkflowTimer();
    if (socketConnected) {
      emitConnectionStatus("online");
    }

    return true;
  }

  return room;

  async function runInitialWorkflow(): Promise<void> {
    if (disposed || initialWorkflowStage === "complete" || !initialWorkflowSnapshot) {
      return;
    }

    if (initialWorkflowInFlight) {
      initialWorkflowRetryQueued = true;
      return;
    }

    initialWorkflowInFlight = true;
    try {
      emitConnectionStatus("connecting");

      if (initialWorkflowStage === "open") {
        const opened = await openServerRoom(initialWorkflowSnapshot);
        applySnapshot(opened);
        if (initialWorkflowStage === "open") {
          initialWorkflowStage =
            (options.resumeRoom && !resumeRejoinedParticipant) ||
            (options.sharedWorldOnly && !options.competitiveRoundsEnabled)
              ? "complete"
              : readIdToken()
                ? "competitive-seat"
                : "party";
        }
      }

      if (disposed) {
        return;
      }

      ensureSocket();

      if (initialWorkflowStage === "competitive-seat") {
        try {
          const assignment = await requestCompetitiveSeat();
          if (assignment) {
            applyCurrentAssignmentProjection(assignment);
          }
        } catch (error) {
          if (error instanceof CompetitiveProjectionSchemaError) {
            const recovered = await requestRoom(`/poke-lounge/rooms/${activeRoomId}`);
            applySnapshot(recovered);
          } else if (
            !(error instanceof ServerRoomRequestError) ||
            ![401, 403, 409].includes(error.status)
          ) {
            throw error;
          }
        }
        initialWorkflowStage = "party";
      }

      if (initialWorkflowStage === "party") {
        await partyPublication.submit(initialWorkflowSnapshot, initialPartyIdempotencyKey);
        if (initialWorkflowStage === "party") {
          initialWorkflowStage = "complete";
        }
      }

      if (disposed) {
        return;
      }

      clearPendingRoomEntry(initialOpenIdempotencyKey);
      clearInitialWorkflowTimer();
      if (socketConnected && !subscriptionFailed) {
        emitConnectionStatus("online");
      }
    } catch (error) {
      if (finishInitialWorkflowForTerminalRoom()) {
        return;
      }
      if (getServerRoomConflict(error)) {
        rotateInitialWorkflowIdempotencyKey(initialWorkflowStage);
      }
      scheduleInitialWorkflowRetry(error);
    } finally {
      initialWorkflowInFlight = false;
      if (initialWorkflowRetryQueued) {
        initialWorkflowRetryQueued = false;
        retryInitialWorkflow();
      }
    }
  }

  function rotateInitialWorkflowIdempotencyKey(stage: InitialWorkflowStage): void {
    // Opening a room keeps the same command across retries and reloads.
    if (stage === "party") {
      initialPartyIdempotencyKey = createIdempotencyKey();
    }
  }

  function requestLeave(): Promise<void> {
    if (leaveSent || activeRoomId === PENDING_ROOM_ID || !latestState) {
      return leavePromise ?? Promise.resolve();
    }

    leaveSent = true;
    partyPublication.cancelRetry();
    const send = () => postParticipantCommand("leave");
    leavePromise = (async function callback() {
      try {
        try {
          await send();
        } catch (error) {
          if (!isRevisionConflict(error)) {
            throw error;
          }
          await send();
        }
      } catch (error) {
        // The session may have expired while its result screen was still open.
        // Only a room-not-found response completes leave; routing/auth/network
        // errors must remain failures so a live participant is not abandoned.
        // A room that closed in the meantime has no live participant left.
        if (isRoomNotFoundRequestError(error) || latestState?.status === "closed") {
          return;
        }
        leaveSent = false;
        leavePromise = null;
        // The server does not repeat an end of the game that was dropped while leaving.
        requestOnlineRecovery();
        throw error;
      }
    })();

    return leavePromise;
  }

  function getLatestRevision(): number {
    if (!latestState) {
      throw new Error("Poke Lounge room revision is unavailable");
    }

    return latestState.revision;
  }

  function mapServerPlayerIdForLocalStore(playerId: string): string {
    return playerId === serverPlayerId ? localPlayerId : playerId;
  }
}

function createDefaultSnapshot(sessionId: string, playerId: string): PlayerSnapshot {
  return {
    sessionId,
    playerId,
    displayName: "Player 1",
    map: FIELD_MAP.key,
    ...FIELD_MAP.fallbackSpawn,
    facing: "front",
  };
}

function dispatchWindowEvent<T>(eventName: string, detail: T): void {
  if (
    typeof window === "undefined" ||
    typeof window.dispatchEvent !== "function" ||
    typeof CustomEvent === "undefined"
  ) {
    return;
  }

  window.dispatchEvent(new CustomEvent<T>(eventName, { detail }));
}

function resolveServerRoomSocketFactory(): ServerRoomSocketFactory {
  return function callback(url) {
    return createRustRoomSocket(url);
  };
}

function createIdempotencyKey(): string {
  if (typeof crypto === "undefined" || !("randomUUID" in crypto)) {
    throw new Error("crypto.randomUUID is required for Poke Lounge room commands");
  }

  return crypto.randomUUID();
}
