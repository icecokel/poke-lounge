import { canonicalize } from "@poke-lounge/battle/canonical-json";
import { LeagueApiError } from "../api/core";
import { loadLeagueSave, uploadLeagueSave } from "../api/growth";
import {
  readLeagueSave,
  parseLeagueSave,
  type LeagueSaveEnvelope,
  type LeagueSaveStorage,
} from "./league-save";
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
  reportLeagueSaveIssue("LEAGUE_SAVE_CONFLICT_SHOWN", facts);
  return { save: local, conflict: server };
}
const UPLOAD_TIMEOUT_MS = 20_000;

export type LeagueSaveSyncStatus = "idle" | "error" | "too-large" | { uploadingRev: number };

export function startServerSaveSync(
  storage: LeagueSaveStorage,
  onStatus: (status: LeagueSaveSyncStatus) => void,
  onConflict: (remote: LeagueSaveEnvelope) => void,
  onRunClosed: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastUpload = 0;
  let busy = false;
  let stopped = false;
  let paused = false;
  let conflicting = false;
  let exitRequested = false;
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
          reportLeagueSaveIssue("LEAGUE_SAVE_CONFLICT_SHOWN", {
            ...saveFacts("local", current),
            ...saveFacts("server", data),
            serverRev: remote.save.rev,
            sameWriter: sameWriter(current, data),
            during: "sync",
          });
          onConflict(data);
        }
      } else onStatus("error");
    } catch {
      if (!stopped) onStatus("error");
    }
  }
  async function flush(keepalive = false, force = false) {
    if ((stopped && !force) || paused || !storage.getEnvelope().dirty) return;
    if (busy) {
      exitRequested ||= force;
      return;
    }
    if (!force && Date.now() - lastUpload < 30000) {
      schedule();
      return;
    }
    busy = true;
    lastUpload = Date.now();
    const snapshot = structuredClone(storage.getEnvelope());
    onStatus({ uploadingRev: snapshot.rev });
    try {
      const result = await uploadLeagueSave(
        snapshot.runId,
        snapshot.serverRev,
        snapshot,
        keepalive,
        // A hung request would otherwise keep `busy` set and stop every later upload.
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
          : undefined,
      );
      if (
        stopped &&
        readLeagueSave(snapshot.runId, snapshot.userId)?.rev !== storage.getEnvelope().rev
      )
        return;
      storage.acknowledge(result.rev, snapshot.rev);
      if (!stopped) onStatus("idle");
    } catch (error) {
      if (stopped) return;
      if (error instanceof LeagueApiError && error.code === "LEAGUE_SAVE_TOO_LARGE") {
        onStatus("too-large");
      } else if (error instanceof LeagueApiError && error.code === "LEAGUE_SAVE_KEEPALIVE_LIMIT") {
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
        exitRequested = false;
        void flush(true, true);
      } else if (!stopped && !paused && storage.getEnvelope().dirty) schedule();
    }
  }
  function schedule() {
    if (stopped || paused) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void flush(), Math.max(10000, 30000 - (Date.now() - lastUpload)));
  }
  const unsubscribe = storage.subscribe(checkpoint => {
    if (checkpoint) schedule();
  });
  const hidden = () => {
    if (document.visibilityState === "hidden") void flush(true, true);
  };
  document.addEventListener("visibilitychange", hidden);
  const exiting = () => void flush(true, true);
  window.addEventListener("pagehide", exiting);
  const online = () => {
    if (conflicting) void readConflict();
    else if (!paused) schedule();
  };
  window.addEventListener("online", online);
  if (storage.getEnvelope().dirty) schedule();
  return {
    flush,
    resume() {
      paused = false;
      schedule();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", exiting);
      window.removeEventListener("online", online);
    },
  };
}
