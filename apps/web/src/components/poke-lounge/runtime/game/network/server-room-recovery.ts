import { TERMINAL_PROJECTION_PAGE_SIZE } from "@poke-lounge/battle/tournament-bracket";
import {
  ONLINE_STALE_RECOVERY_DELAY_MS,
  RECOVERY_INITIAL_DELAY_MS,
  RECOVERY_MAX_DELAY_MS,
  SERVER_ROOM_LIVENESS_INTERVAL_MS,
} from "@poke-lounge/battle/timing";
import { exponentialBackoffDelayMs } from "./exponential-backoff";
import type { OnlineStaleRecovery } from "./server-room-stale-recovery";
import type { ServerRoomState } from "./server-room-state";

type RecoveryOrigin = "transport" | "online-probe";

interface RoomRecoveryOptions {
  /** True once the room is disposed or its cursor regressed; no recovery may start after that. */
  isStopped: () => boolean;
  hasActiveRoom: () => boolean;
  isTerminalState: () => boolean;
  getTerminalRevision: () => number;
  requestLatestRoom: () => Promise<ServerRoomState>;
  applyRecoveredRoom: (room: ServerRoomState) => boolean;
  reportApplyFailure: (error: unknown) => void;
  /** Socket subscription state stays with the socket handlers. */
  subscription: {
    isSocketConnected: () => boolean;
    isFailed: () => boolean;
    setFailed: (failed: boolean) => void;
    isRetryRequired: () => boolean;
    subscribe: () => void;
  };
  staleRecovery: OnlineStaleRecovery;
}

/** Re-reads the room over HTTP while the socket cannot be trusted, one request at a time. */
export function createRoomRecovery({
  isStopped,
  hasActiveRoom,
  isTerminalState,
  getTerminalRevision,
  requestLatestRoom,
  applyRecoveredRoom,
  reportApplyFailure,
  subscription,
  staleRecovery,
}: RoomRecoveryOptions) {
  let recoveryTimer: number | null = null;
  let recoveryAttempt = 0;
  let recoveryInFlight = false;
  let recoveryRetryQueued = false;
  let recoveryDrainQueued = false;
  let onlineRecoveryQueued = false;

  const clearRecoveryTimer = (resetAttempt = true) => {
    if (recoveryTimer !== null) {
      window.clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }

    if (resetAttempt) {
      recoveryAttempt = 0;
    }
  };

  const shouldContinueRecovery = () =>
    !isStopped() &&
    !isTerminalState() &&
    (!subscription.isSocketConnected() || subscription.isFailed());

  const scheduleRecovery = () => {
    if (!shouldContinueRecovery() || recoveryTimer !== null || recoveryInFlight) {
      return;
    }

    const delayMs = exponentialBackoffDelayMs(
      RECOVERY_INITIAL_DELAY_MS,
      recoveryAttempt,
      RECOVERY_MAX_DELAY_MS,
    );
    recoveryAttempt += 1;
    recoveryTimer = window.setTimeout(function handleTimeout() {
      recoveryTimer = null;
      if (!shouldContinueRecovery()) {
        return;
      }
      void runRecovery();
    }, delayMs);
  };

  const runRecovery = async (origin: RecoveryOrigin = "transport") => {
    if (isStopped() || !hasActiveRoom()) {
      return;
    }

    if (recoveryInFlight) {
      recoveryRetryQueued = true;
      return;
    }

    const expectationBeforeRecovery = staleRecovery.getOnlineExpectation();
    let recoverySucceeded = false;
    let onlineProbeFailed = false;
    let retryOnlineExpectation = false;
    let applyingSnapshot = false;
    recoveryInFlight = true;
    try {
      const terminalRevisionBeforeRecovery = getTerminalRevision();
      const room = await requestLatestRoom();
      applyingSnapshot = true;
      const applied = applyRecoveredRoom(room);
      applyingSnapshot = false;
      recoverySucceeded = true;
      const terminalCursorAdvanced = getTerminalRevision() > terminalRevisionBeforeRecovery;
      retryOnlineExpectation =
        expectationBeforeRecovery.repeats &&
        expectationBeforeRecovery.fingerprint !== null &&
        staleRecovery.createOnlineRecoveryFingerprint() === expectationBeforeRecovery.fingerprint &&
        !isTerminalState();

      if (subscription.isSocketConnected() && subscription.isRetryRequired()) {
        subscription.subscribe();
      } else if ((applied || terminalCursorAdvanced) && !recoveryRetryQueued) {
        subscription.setFailed(false);
        if (!shouldContinueRecovery()) {
          clearRecoveryTimer();
        }
      }
      if (
        !recoveryRetryQueued &&
        room.competitiveTransitions.length === TERMINAL_PROJECTION_PAGE_SIZE &&
        terminalCursorAdvanced
      ) {
        recoveryDrainQueued = true;
      }
    } catch (error) {
      if (applyingSnapshot) reportApplyFailure(error);
      if (origin === "online-probe") {
        onlineProbeFailed = true;
      } else {
        subscription.setFailed(subscription.isSocketConnected());
      }
    } finally {
      recoveryInFlight = false;

      if (recoveryDrainQueued) {
        recoveryDrainQueued = false;
        void runRecovery(origin);
        return;
      }

      if (recoveryRetryQueued) {
        recoveryRetryQueued = false;
      }

      if (onlineRecoveryQueued) {
        onlineRecoveryQueued = false;
        if (
          !onlineProbeFailed &&
          subscription.isSocketConnected() &&
          !isStopped() &&
          !isTerminalState()
        ) {
          void runRecovery("online-probe");
          return;
        }
      }

      const expectation = staleRecovery.getOnlineExpectation();
      const expectationUnchanged = expectation.generation === expectationBeforeRecovery.generation;
      if (
        expectationUnchanged &&
        ((recoverySucceeded && retryOnlineExpectation) ||
          (onlineProbeFailed && !shouldContinueRecovery()))
      ) {
        const delayMs = exponentialBackoffDelayMs(
          ONLINE_STALE_RECOVERY_DELAY_MS,
          expectation.attempt,
          RECOVERY_MAX_DELAY_MS,
        );
        staleRecovery.scheduleOnlineStaleRecovery(delayMs, false, true);
      } else if (
        recoverySucceeded &&
        expectationUnchanged &&
        expectationBeforeRecovery.fingerprint !== null &&
        expectation.fingerprint === expectationBeforeRecovery.fingerprint
      ) {
        staleRecovery.clearOnlineStaleRecovery();
      }

      if (recoverySucceeded && !retryOnlineExpectation) {
        staleRecovery.scheduleCurrentTurnDeadlineRecovery();
      }

      scheduleRecovery();
    }
  };

  const requestOnlineRecovery = () => {
    if (isStopped() || isTerminalState() || !hasActiveRoom()) {
      return;
    }

    if (recoveryInFlight) {
      onlineRecoveryQueued = true;
      return;
    }

    void runRecovery("online-probe");
  };

  const requestTerminalRecovery = () => {
    if (isStopped() || !hasActiveRoom()) {
      return;
    }
    subscription.setFailed(true);
    if (recoveryInFlight) {
      recoveryRetryQueued = true;
      return;
    }
    void runRecovery();
  };

  return {
    clearRecoveryTimer,
    isRecoveryInFlight: () => recoveryInFlight,
    requestOnlineRecovery,
    requestTerminalRecovery,
    runRecovery,
    scheduleRecovery,
  };
}

interface RoomLivenessCheckOptions {
  /** Null when the room no longer needs a probe: left, stopped, finished or not loaded. */
  getProbedRoomExpiresAtMs: () => number | null;
  getServerNowMs: () => number;
  probeRoom: () => Promise<void>;
}

/** Periodically confirms that the room still exists on the server. */
export function createRoomLivenessCheck({
  getProbedRoomExpiresAtMs,
  getServerNowMs,
  probeRoom,
}: RoomLivenessCheckOptions) {
  let roomLivenessTimer: number | null = null;

  const clearRoomLivenessCheck = () => {
    if (roomLivenessTimer !== null) window.clearTimeout(roomLivenessTimer);
    roomLivenessTimer = null;
  };

  const scheduleRoomLivenessCheck = (immediate = false) => {
    clearRoomLivenessCheck();
    const expiresAtMs = getProbedRoomExpiresAtMs();
    if (expiresAtMs === null) return;
    // Socket connectivity is not proof that the Redis room still exists.
    // Probe even when eliminated/spectating with no personal turn deadline.
    // Bound retries after expiry and confirm with the server to tolerate clock skew.
    const delayMs = immediate
      ? 0
      : Math.min(
          SERVER_ROOM_LIVENESS_INTERVAL_MS,
          Math.max(RECOVERY_MAX_DELAY_MS, expiresAtMs - getServerNowMs()),
        );
    roomLivenessTimer = window.setTimeout(function handleTimeout() {
      roomLivenessTimer = null;
      void probeRoom().finally(() => scheduleRoomLivenessCheck());
    }, delayMs);
  };

  return { scheduleRoomLivenessCheck, clearRoomLivenessCheck };
}
