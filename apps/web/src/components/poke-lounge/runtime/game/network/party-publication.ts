import {
  PARTY_PUBLICATION_RETRY_DELAY_MS,
  TOURNAMENT_PROGRESSION_DEADLINE_MS,
} from "@poke-lounge/battle/timing";
import { recordClientBreadcrumb, reportClientDiagnostic } from "@/lib/client-diagnostics";
import { createCompetitivePartySnapshot } from "./competitive-party-snapshot";
import type { PlayerSnapshot, RoomEvent } from "./local-preview-room";
import {
  ServerRoomRequestError,
  ServerRoomTransportError,
  isRevisionConflict,
} from "./server-room-errors";
import type { ServerRoomState } from "./server-room-state";

const MAX_PARTY_SUBMISSION_ATTEMPTS = 3;

// Keep the command ID across immediate retries. A conflict may lack a fresh snapshot.
export function canRetryPartySubmission(error: unknown, attempt: number): boolean {
  return isRevisionConflict(error) && attempt < MAX_PARTY_SUBMISSION_ATTEMPTS;
}

interface PendingPartyPublication {
  snapshot: PlayerSnapshot;
  roundIndex: number | null;
  idempotencyKey: string;
  publishing: boolean;
  waitForUnlock: boolean;
  recoveryAttempts: number;
}

interface PartySnapshotBody {
  displayName: PlayerSnapshot["displayName"];
  competitiveParty: ReturnType<typeof createCompetitivePartySnapshot>;
}

interface PartyPublicationOptions {
  getServerPlayerId: () => string;
  /** True while the room is disposed or a leave was sent; a failed leave makes it false again. */
  isClosed: () => boolean;
  getLatestState: () => ServerRoomState | null;
  getServerNowMs: () => number;
  createIdempotencyKey: () => string;
  /** Queues the POST; the body is created only when its turn in the mutation queue comes. */
  postPartySnapshot: (
    createPartyBody: () => PartySnapshotBody,
    idempotencyKey: string,
  ) => Promise<ServerRoomState>;
  requestLatestRoom: () => Promise<ServerRoomState>;
  applySnapshot: (state: ServerRoomState) => boolean;
  applyAcceptedSnapshot: (state: ServerRoomState) => boolean;
  emitPartyAccepted: (acceptance: RoomEvent["PARTY_ACCEPTED"]) => void;
  reportRejected: (error: unknown) => void;
  reportFailure: (error: unknown) => void;
}

class DeferredPartySnapshot extends Error {}

/** Sends the latest local party to the server, holding it back while the round locks parties. */
export function createPartyPublication({
  getServerPlayerId,
  isClosed,
  getLatestState,
  getServerNowMs,
  createIdempotencyKey,
  postPartySnapshot,
  requestLatestRoom,
  applySnapshot,
  applyAcceptedSnapshot,
  emitPartyAccepted,
  reportRejected,
  reportFailure,
}: PartyPublicationOptions) {
  let hasSynchronizedPartySnapshot = false;
  let pendingPartyPublication: PendingPartyPublication | null = null;
  let serverPartyLockRound: number | null = null;
  let partyRetryTimer: number | null = null;

  function isPartySnapshotLocked(): boolean {
    const latestState = getLatestState();
    return (
      serverPartyLockRound === latestState?.round.index ||
      latestState?.status === "tournament" ||
      (latestState?.status === "round-started" && latestState.tournament.bracket != null) ||
      (latestState?.status === "round-started" &&
        latestState.round.endsAtMs != null &&
        getServerNowMs() >= latestState.round.endsAtMs + TOURNAMENT_PROGRESSION_DEADLINE_MS) ||
      latestState?.status === "completed" ||
      latestState?.status === "closed"
    );
  }

  function canPublishParty(entry: PendingPartyPublication): boolean {
    if (isClosed() || pendingPartyPublication !== entry) return false;
    if (!isPartySnapshotLocked()) return true;
    const latestState = getLatestState();
    // Preserve the initial reconciliation probe for an incomplete server snapshot.
    // Once a party or a lock response is known, never POST while locked.
    return (
      serverPartyLockRound !== latestState?.round.index &&
      !entry.waitForUnlock &&
      !hasSynchronizedPartySnapshot &&
      !(latestState && Object.hasOwn(latestState.partySnapshots, getServerPlayerId()))
    );
  }

  function clearPartyRetryTimer(): void {
    if (partyRetryTimer !== null) window.clearTimeout(partyRetryTimer);
    partyRetryTimer = null;
  }

  function resumePendingPartyPublication(): void {
    const entry = pendingPartyPublication;
    if (!entry || entry.publishing) return;
    const latestState = getLatestState();
    if (entry.roundIndex !== null && latestState && entry.roundIndex !== latestState.round.index) {
      pendingPartyPublication = null;
      clearPartyRetryTimer();
      return;
    }
    if (!canPublishParty(entry)) return;
    clearPartyRetryTimer();
    void publishPartyEntry(entry).catch(reportFailure);
  }

  async function publishPartyEntry(entry: PendingPartyPublication): Promise<void> {
    if (entry.publishing) return;
    entry.publishing = true;
    try {
      // Each attempt is still serialized with ready/start/leave mutations. Recheck
      // inside the queue, not just when the UI originally requested a publication.
      for (let attempt = 1; ; attempt++) {
        try {
          const nextState = await postPartySnapshot(() => {
            if (!canPublishParty(entry)) throw new DeferredPartySnapshot();
            return {
              displayName: entry.snapshot.displayName,
              competitiveParty: createCompetitivePartySnapshot(entry.snapshot),
            };
          }, entry.idempotencyKey);
          hasSynchronizedPartySnapshot = true;
          if (pendingPartyPublication === entry) {
            pendingPartyPublication = null;
            if (nextState.partyAcceptance && !isClosed()) {
              emitPartyAccepted({
                submitted: createCompetitivePartySnapshot(entry.snapshot),
                ...nextState.partyAcceptance,
              });
              if (nextState.partyAcceptance.rejections.length > 0) {
                recordClientBreadcrumb("PARTY_SNAPSHOT_RECONCILED", { stage: "apply" });
                reportClientDiagnostic({
                  kind: "room",
                  code: "PARTY_SNAPSHOT_RECONCILED",
                  priority: "background",
                  error: new Error(
                    nextState.partyAcceptance.rejections.map(rejection => rejection.rule).join(","),
                  ),
                });
              }
            }
          }
          applyAcceptedSnapshot(nextState);
          return;
        } catch (error) {
          if (error instanceof DeferredPartySnapshot) {
            entry.waitForUnlock = isPartySnapshotLocked();
            return;
          }
          const response = error instanceof ServerRoomRequestError ? error.responseBody : null;
          if (
            error instanceof ServerRoomRequestError &&
            error.status === 409 &&
            response &&
            typeof response === "object" &&
            "code" in response &&
            response.code === "POKE_LOUNGE_PARTY_SNAPSHOT_LOCKED"
          ) {
            // Remember the server lock even if the refreshed snapshot has no bracket yet.
            serverPartyLockRound = getLatestState()?.round.index ?? null;
            entry.waitForUnlock = true;
            const recovered = await requestLatestRoom();
            applySnapshot(recovered);
            return;
          }
          if (!canRetryPartySubmission(error, attempt)) throw error;
        }
      }
    } catch (error) {
      if (
        error instanceof ServerRoomRequestError &&
        (error.status === 400 || error.status === 422)
      ) {
        if (pendingPartyPublication === entry) {
          pendingPartyPublication = null;
          clearPartyRetryTimer();
        }
        reportRejected(error);
        throw error;
      }
      const revisionConflict = isRevisionConflict(error);
      const retryable = error instanceof ServerRoomTransportError || revisionConflict;
      if (retryable && pendingPartyPublication !== entry) return;
      if (
        retryable &&
        pendingPartyPublication === entry &&
        !isClosed() &&
        (revisionConflict || entry.recoveryAttempts < 2)
      ) {
        clearPartyRetryTimer();
        entry.recoveryAttempts = Math.min(2, entry.recoveryAttempts + 1);
        partyRetryTimer = window.setTimeout(() => {
          partyRetryTimer = null;
          resumePendingPartyPublication();
        }, entry.recoveryAttempts * PARTY_PUBLICATION_RETRY_DELAY_MS);
        // A live room's revision contention must not replace gameplay while recovery is pending.
        return;
      }
      throw error;
    } finally {
      entry.publishing = false;
    }
  }

  const submitPartySnapshot = async (
    snapshot: PlayerSnapshot,
    idempotencyKey = createIdempotencyKey(),
  ) => {
    if (isClosed() || !(snapshot.party ?? []).some(slot => slot.pokemon != null)) return;
    clearPartyRetryTimer();
    const entry: PendingPartyPublication = {
      snapshot: structuredClone(snapshot),
      roundIndex: getLatestState()?.round.index ?? null,
      idempotencyKey,
      publishing: false,
      waitForUnlock: false,
      recoveryAttempts: 0,
    };
    pendingPartyPublication = entry;
    await publishPartyEntry(entry);
  };

  return {
    submit: submitPartySnapshot,
    isLocked: isPartySnapshotLocked,
    hasPending: () => pendingPartyPublication !== null,
    resumePending: resumePendingPartyPublication,
    /** An explicit reconnect restores the automatic retries of the waiting party. */
    resumeWithFreshAttempts: () => {
      if (pendingPartyPublication) pendingPartyPublication.recoveryAttempts = 0;
      resumePendingPartyPublication();
    },
    /** A server-confirmed party replaces the waiting one; a request in flight settles by itself. */
    dropPendingUnlessPublishing: () => {
      if (pendingPartyPublication && !pendingPartyPublication.publishing) {
        pendingPartyPublication = null;
        clearPartyRetryTimer();
      }
    },
    /** Leaving stops the retry but keeps the waiting party, because the leave request can fail. */
    cancelRetry: clearPartyRetryTimer,
    stop: () => {
      clearPartyRetryTimer();
      pendingPartyPublication = null;
      serverPartyLockRound = null;
    },
  };
}
