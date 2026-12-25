import { ONLINE_STALE_RECOVERY_DELAY_MS } from "@poke-lounge/battle/timing";
import type { CompetitiveProjection } from "./local-preview-room";
import { stableJsonStringify } from "./server-room-projection-comparison";
import type { ServerRoomState } from "./server-room-state";

interface OnlineRoomProgress {
  activeRoomId: string;
  latestState: ServerRoomState | null;
  roomRevision: number;
  terminalRevision: number;
  assignment: CompetitiveProjection | null;
}

interface OnlineStaleRecoveryOptions {
  /** False while the room is stopped, finished, not joined yet or without a live socket. */
  canExpectProgress: () => boolean;
  getProgress: () => OnlineRoomProgress;
  getServerNowMs: () => number;
  requestOnlineRecovery: () => void;
}

/** Asks for a recovery when a connected room shows no progress by the expected time. */
export function createOnlineStaleRecovery({
  canExpectProgress,
  getProgress,
  getServerNowMs,
  requestOnlineRecovery,
}: OnlineStaleRecoveryOptions) {
  let onlineStaleRecoveryTimer: number | null = null;
  let onlineStaleRecoveryFingerprint: string | null = null;
  let onlineStaleRecoveryDueAtMs: number | null = null;
  let onlineStaleRecoveryAttempt = 0;
  let onlineStaleRecoveryRepeats = false;
  let onlineStaleRecoveryGeneration = 0;

  const clearOnlineStaleRecovery = () => {
    if (onlineStaleRecoveryTimer !== null) {
      window.clearTimeout(onlineStaleRecoveryTimer);
      onlineStaleRecoveryTimer = null;
    }

    onlineStaleRecoveryFingerprint = null;
    onlineStaleRecoveryDueAtMs = null;
    onlineStaleRecoveryAttempt = 0;
    onlineStaleRecoveryRepeats = false;
    onlineStaleRecoveryGeneration += 1;
  };

  const createOnlineRecoveryFingerprint = (): string => {
    const { activeRoomId, latestState, roomRevision, terminalRevision, assignment } = getProgress();
    return (
      stableJsonStringify({
        roomCode: latestState?.roomCode ?? activeRoomId,
        roomRevision,
        terminalRevision,
        roomStatus: latestState?.status ?? null,
        round: latestState?.round ?? null,
        competitive: assignment
          ? {
              matchId: assignment.matchId,
              assignmentRevision: assignment.assignmentRevision,
              currentTurn: assignment.currentTurn,
              turnEndsAtMs: assignment.turnEndsAtMs,
              stateHash: assignment.stateHash,
              status: assignment.status,
              submittedPlayerIds: assignment.submittedPlayerIds,
            }
          : null,
      }) ?? ""
    );
  };

  const scheduleOnlineStaleRecovery = (
    delayMs = ONLINE_STALE_RECOVERY_DELAY_MS,
    resetAttempt = true,
    repeatUntilProgress = false,
  ) => {
    const recoveryDocument = typeof document === "undefined" ? null : document;
    if (
      !recoveryDocument ||
      recoveryDocument.visibilityState === "hidden" ||
      !canExpectProgress()
    ) {
      return;
    }

    const fingerprint = createOnlineRecoveryFingerprint();
    const normalizedDelayMs = Math.max(0, delayMs);
    const dueAtMs = Date.now() + normalizedDelayMs;
    if (resetAttempt) {
      onlineStaleRecoveryAttempt = 0;
    }
    if (
      onlineStaleRecoveryTimer !== null &&
      onlineStaleRecoveryFingerprint === fingerprint &&
      onlineStaleRecoveryDueAtMs !== null &&
      onlineStaleRecoveryDueAtMs <= dueAtMs
    ) {
      return;
    }

    if (onlineStaleRecoveryFingerprint !== fingerprint) {
      clearOnlineStaleRecovery();
    } else if (onlineStaleRecoveryTimer !== null) {
      window.clearTimeout(onlineStaleRecoveryTimer);
      onlineStaleRecoveryTimer = null;
    }
    onlineStaleRecoveryFingerprint = fingerprint;
    onlineStaleRecoveryRepeats = repeatUntilProgress;
    onlineStaleRecoveryDueAtMs = dueAtMs;
    onlineStaleRecoveryGeneration += 1;
    onlineStaleRecoveryTimer = window.setTimeout(function handleTimeout() {
      onlineStaleRecoveryTimer = null;
      onlineStaleRecoveryDueAtMs = null;
      if (createOnlineRecoveryFingerprint() !== fingerprint) {
        clearOnlineStaleRecovery();
        return;
      }

      onlineStaleRecoveryAttempt += 1;
      requestOnlineRecovery();
    }, normalizedDelayMs);
  };

  const scheduleCurrentTurnDeadlineRecovery = () => {
    const projection = getProgress().assignment;
    if (!projection || projection.status === "completed") {
      return;
    }

    const allPlayersSubmitted = projection.playerIds.every(playerId =>
      projection.submittedPlayerIds.includes(playerId),
    );
    if (allPlayersSubmitted && !onlineStaleRecoveryRepeats) {
      clearOnlineStaleRecovery();
    }
    const deadlineRecoveryDelayMs = Math.max(0, projection.turnEndsAtMs - getServerNowMs());
    scheduleOnlineStaleRecovery(
      allPlayersSubmitted
        ? ONLINE_STALE_RECOVERY_DELAY_MS
        : deadlineRecoveryDelayMs + ONLINE_STALE_RECOVERY_DELAY_MS,
      true,
      true,
    );
  };

  const clearProgressedOnlineStaleRecovery = () => {
    if (
      onlineStaleRecoveryFingerprint !== null &&
      onlineStaleRecoveryFingerprint !== createOnlineRecoveryFingerprint()
    ) {
      clearOnlineStaleRecovery();
    }
  };

  /** A copy of the current expectation; the generation changes whenever it is replaced or cleared. */
  const getOnlineExpectation = () => ({
    fingerprint: onlineStaleRecoveryFingerprint,
    attempt: onlineStaleRecoveryAttempt,
    repeats: onlineStaleRecoveryRepeats,
    generation: onlineStaleRecoveryGeneration,
  });

  return {
    clearOnlineStaleRecovery,
    clearProgressedOnlineStaleRecovery,
    createOnlineRecoveryFingerprint,
    getOnlineExpectation,
    scheduleCurrentTurnDeadlineRecovery,
    scheduleOnlineStaleRecovery,
  };
}

export type OnlineStaleRecovery = ReturnType<typeof createOnlineStaleRecovery>;
