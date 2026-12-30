import { canonicalize } from "@poke-lounge/battle/canonical-json";
import {
  LEAGUE_REQUEST_TIMEOUT_MS,
  LEAGUE_RETRY_MAX_DELAY_MS,
  LEAGUE_SAVE_CHECKPOINT_DEBOUNCE_MS,
  LEAGUE_SAVE_UPLOAD_INTERVAL_MS,
} from "@poke-lounge/battle/timing";
import { recordClientBreadcrumb } from "@/lib/client-diagnostics";
import { isRecord } from "@/lib/is-record";
import { LeagueApiError, requestTimeoutSignal } from "../api/core";
import { loadLeagueSave, uploadLeagueSave, type LeagueSaveTrigger } from "../api/growth";
import {
  readLeagueSave,
  ownedLeagueSpecies,
  parseLeagueSave,
  type LeagueSaveEnvelope,
  type LeagueSaveStorage,
} from "./league-save";
import type { LeagueTutorLesson } from "../api/tutor";
import { refreshLeagueDexCaught } from "../dex/cache";
import { localStorageUsage, reportLeagueSaveIssue } from "./save-diagnostics";

function saveContent(save: LeagueSaveEnvelope): string {
  const normalized = parseLeagueSave(save, save.runId, save.userId);
  if (!normalized) throw new Error("LEAGUE_SAVE_INVALID");
  const { version, runId, seasonId, userId, game, league } = normalized;
  // Compare persisted content, ignoring sync metadata, undefined fields and JSON object key order.
  return canonicalize(
    JSON.parse(JSON.stringify({ version, runId, seasonId, userId, game, league })),
  );
}

function sameWriter(a: LeagueSaveEnvelope, b: LeagueSaveEnvelope): boolean {
  return a.writerId !== undefined && a.writerId === b.writerId;
}
function saveFacts(prefix: string, save: LeagueSaveEnvelope) {
  return {
    [`${prefix}Rev`]: save.rev,
    [`${prefix}Base`]: save.serverRev,
    [`${prefix}Dirty`]: save.dirty,
    [`${prefix}AgeMs`]: Date.now() - save.savedAtMs,
  };
}

export function reconcileLeagueSave(
  local: LeagueSaveEnvelope | null,
  remote: { rev: number; data: LeagueSaveEnvelope } | null,
  runId: string,
  userId: string,
): { save: LeagueSaveEnvelope | null; conflict: LeagueSaveEnvelope | null } {
  const server = remote ? parseLeagueSave(remote.data, runId, userId) : null;
  if (remote && !server) throw new Error("LEAGUE_SAVE_INVALID");
  if (server && remote) {
    server.serverRev = remote.rev;
    server.dirty = false;
  }
  if (!local) return { save: server, conflict: null };
  if (!server || !remote) return { save: { ...local, serverRev: 0, dirty: true }, conflict: null };
  if (saveContent(local) === saveContent(server))
    return { save: { ...local, serverRev: remote.rev, dirty: false }, conflict: null };
  if (local.serverRev === remote.rev) return { save: local, conflict: null };
  if (!local.dirty) return { save: server, conflict: null };
  const facts = {
    ...saveFacts("local", local),
    ...saveFacts("server", server),
    serverRev: remote.rev,
    sameWriter: sameWriter(local, server),
  };
  if (sameWriter(local, server)) {
    // One tab wrote both copies, so they lie on one history: the higher counter is newer.
    if (server.rev >= local.rev) {
      // The browser copy fell behind what was already uploaded (e.g. a lost storage write).
      const usage = localStorageUsage();
      reportLeagueSaveIssue("LEAGUE_SAVE_LOCAL_BEHIND", {
        ...facts,
        keys: usage?.keys,
        chars: usage?.chars,
      });
      return { save: server, conflict: null };
    }
    // The upload landed but its acknowledgement was lost; keep the newer local copy.
    reportLeagueSaveIssue("LEAGUE_SAVE_ACK_LOST", facts);
    return { save: { ...local, serverRev: remote.rev, dirty: true }, conflict: null };
  }
  recordClientBreadcrumb("league.save.conflict.shown", { revision: local.rev });
  reportLeagueSaveIssue("LEAGUE_SAVE_CONFLICT_SHOWN", facts);
  return { save: local, conflict: server };
}

type ExitTrigger = Extract<LeagueSaveTrigger, "hidden" | "pagehide" | "freeze" | "unmount">;

function rateLimitDelay(error: unknown): number | undefined {
  if (!(error instanceof LeagueApiError) || error.status !== 429) return;
  const detail = isRecord(error.detail) ? error.detail.retryAfterMs : undefined;
  if (typeof detail === "number" && Number.isFinite(detail) && detail >= 0) return detail;
  if (error.retryAfterMs !== undefined && Number.isFinite(error.retryAfterMs))
    return Math.max(0, error.retryAfterMs);
}

export type LeagueSaveSyncStatus = "idle" | "error" | "too-large" | { uploadingRev: number };

export function startServerSaveSync(
  storage: LeagueSaveStorage,
  onStatus: (status: LeagueSaveSyncStatus) => void,
  onConflict: (remote: LeagueSaveEnvelope, lessons: readonly LeagueTutorLesson[]) => void,
  onRunClosed: () => void,
  initialTrigger: "checkpoint" | "resolve" = "checkpoint",
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextUploadAt = 0;
  let checkpointAt: number | undefined;
  let checkpointTrigger = initialTrigger;
  let retryAt: number | undefined;
  let backoffMs = LEAGUE_SAVE_UPLOAD_INTERVAL_MS;
  const initial = storage.getEnvelope();
  let dirtySince = initial.dirty ? initial.savedAtMs : undefined;
  let busy = false;
  let stopped = false;
  let paused = false;
  let conflicting = false;
  let exitRequested: ExitTrigger | undefined;
  async function readConflict() {
    try {
      const snapshot = storage.getEnvelope();
      const remote = await loadLeagueSave(snapshot.runId);
      if (stopped) return;
      const data =
        remote.save && parseLeagueSave(remote.save.data, snapshot.runId, snapshot.userId);
      if (data && remote.save) {
        data.serverRev = remote.save.rev;
        data.dirty = false;
        const current = storage.getEnvelope();
        if (saveContent(current) === saveContent(data)) {
          storage.acknowledge(remote.save.rev, current.rev);
          paused = false;
          conflicting = false;
          onStatus("idle");
        } else if (sameWriter(current, data) && current.rev >= data.rev) {
          // This tab uploaded the server copy earlier and has kept playing since.
          reportLeagueSaveIssue("LEAGUE_SAVE_ACK_LOST", {
            ...saveFacts("local", current),
            ...saveFacts("server", data),
            serverRev: remote.save.rev,
            during: "sync",
          });
          paused = false;
          conflicting = false;
          storage.rebase(remote.save.rev);
        } else {
          recordClientBreadcrumb("league.save.conflict.shown", { revision: current.rev });
          reportLeagueSaveIssue("LEAGUE_SAVE_CONFLICT_SHOWN", {
            ...saveFacts("local", current),
            ...saveFacts("server", data),
            serverRev: remote.save.rev,
            sameWriter: sameWriter(current, data),
            during: "sync",
          });
          onConflict(data, remote.tutorLessons ?? []);
        }
      } else onStatus("error");
    } catch {
      if (!stopped) onStatus("error");
    }
  }
  async function flush(trigger: LeagueSaveTrigger) {
    const keepalive = trigger !== "checkpoint" && trigger !== "retry" && trigger !== "resolve";
    const current = storage.getEnvelope();
    if ((stopped && !keepalive) || paused || !current.dirty) return;
    if (busy) {
      if (keepalive) exitRequested = trigger;
      return;
    }
    const now = performance.now();
    if ((retryAt !== undefined && now < retryAt) || (!keepalive && now < nextUploadAt)) {
      schedule();
      return;
    }
    if (timer !== undefined) clearTimeout(timer);
    const previousCheckpointAt = checkpointAt;
    const previousRetryAt = retryAt;
    checkpointAt = undefined;
    retryAt = undefined;
    busy = true;
    nextUploadAt = now + LEAGUE_SAVE_UPLOAD_INTERVAL_MS;
    const snapshot = structuredClone(current);
    const trace = { revision: snapshot.rev };
    recordClientBreadcrumb(`league.save.upload.start.${trigger}`, trace);
    onStatus({ uploadingRev: snapshot.rev });
    try {
      const result = await uploadLeagueSave(snapshot, {
        trigger,
        keepalive,
        dirtyAgeMs: Math.max(0, Math.round(Date.now() - (dirtySince ?? snapshot.savedAtMs))),
        // A hung request would otherwise keep `busy` set and stop every later upload.
        signal: requestTimeoutSignal(LEAGUE_REQUEST_TIMEOUT_MS),
      });
      recordClientBreadcrumb(`league.save.upload.success.${trigger}`, trace);
      // The server records evolved Pokémon in the dex from the save.
      refreshLeagueDexCaught(ownedLeagueSpecies(snapshot));
      backoffMs = LEAGUE_SAVE_UPLOAD_INTERVAL_MS;
      checkpointTrigger = "checkpoint";
      if (
        stopped &&
        readLeagueSave(snapshot.runId, snapshot.userId)?.rev !== storage.getEnvelope().rev
      )
        return;
      storage.acknowledge(result.rev, snapshot.rev);
      if (!stopped) onStatus("idle");
    } catch (error) {
      recordClientBreadcrumb(`league.save.upload.failure.${trigger}`, {
        ...trace,
        status: error instanceof LeagueApiError ? error.status : undefined,
      });
      if (stopped) return;
      if (error instanceof LeagueApiError && error.code === "LEAGUE_SAVE_TOO_LARGE") {
        onStatus("too-large");
      } else if (error instanceof LeagueApiError && error.code === "LEAGUE_SAVE_KEEPALIVE_LIMIT") {
        // Keep an existing foreground upload pending when the exit snapshot cannot use keepalive.
        checkpointAt ??= previousCheckpointAt;
        retryAt = previousRetryAt;
        onStatus("idle");
      } else if (error instanceof LeagueApiError && error.code === "LEAGUE_RUN_NOT_ACTIVE") {
        paused = true;
        onRunClosed();
      } else if (error instanceof LeagueApiError && error.code === "LEAGUE_SAVE_CONFLICT") {
        paused = true;
        conflicting = true;
        await readConflict();
      } else {
        if (error instanceof LeagueApiError && error.code === "LEAGUE_SAVE_INVALID") paused = true;
        if (!paused) {
          retryAt = performance.now() + (rateLimitDelay(error) ?? backoffMs);
          backoffMs = Math.min(backoffMs * 2, LEAGUE_RETRY_MAX_DELAY_MS);
        }
        reportLeagueSaveIssue(
          error instanceof Error && error.name === "TimeoutError"
            ? "LEAGUE_SAVE_UPLOAD_TIMEOUT"
            : "LEAGUE_SAVE_UPLOAD_FAILED",
          {
            code: error instanceof LeagueApiError ? error.code : undefined,
            error: error instanceof Error ? error.name : typeof error,
            keepalive,
            base: snapshot.serverRev,
          },
        );
        onStatus("error");
      }
    } finally {
      busy = false;
      if (exitRequested) {
        const pending = exitRequested;
        exitRequested = undefined;
        void flush(pending);
      }
      schedule();
    }
  }
  function schedule() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped || paused || busy || !storage.getEnvelope().dirty) return;
    const due = retryAt ?? checkpointAt;
    if (due === undefined) return;
    const delay = Math.max(0, Math.max(due, nextUploadAt) - performance.now());
    timer = setTimeout(
      () => void flush(retryAt !== undefined ? "retry" : checkpointTrigger),
      Math.min(delay, 2_147_483_647),
    );
  }
  function queueCheckpoint() {
    const now = performance.now();
    checkpointAt = now < nextUploadAt ? nextUploadAt : now + LEAGUE_SAVE_CHECKPOINT_DEBOUNCE_MS;
    schedule();
  }
  const unsubscribe = storage.subscribe(checkpoint => {
    const current = storage.getEnvelope();
    dirtySince = current.dirty ? (dirtySince ?? current.savedAtMs) : undefined;
    if (checkpoint) queueCheckpoint();
  });
  const exit = (trigger: ExitTrigger) => {
    if (trigger !== "unmount")
      recordClientBreadcrumb(`league.page.${trigger}`, { revision: storage.getEnvelope().rev });
    void flush(trigger);
  };
  const hidden = () => {
    if (document.visibilityState === "hidden") exit("hidden");
  };
  const pagehide = () => exit("pagehide");
  const freeze = () => exit("freeze");
  const resume = () => {
    recordClientBreadcrumb("league.page.resume", { revision: storage.getEnvelope().rev });
    schedule();
  };
  document.addEventListener("visibilitychange", hidden);
  document.addEventListener("freeze", freeze);
  document.addEventListener("resume", resume);
  window.addEventListener("pagehide", pagehide);
  const online = () => {
    if (conflicting) void readConflict();
    else if (!paused) schedule();
  };
  window.addEventListener("online", online);
  if (initial.dirty) queueCheckpoint();
  return {
    exit,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", hidden);
      document.removeEventListener("freeze", freeze);
      document.removeEventListener("resume", resume);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("online", online);
    },
  };
}
