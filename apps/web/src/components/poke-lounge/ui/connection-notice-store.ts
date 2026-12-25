"use client";

export type RoomConnectionStatus = "offline" | "connecting" | "online";

/** `reconnecting` after a short grace period, `stalled` once a reload is worth offering. */
export type RoomConnectionNotice = "none" | "reconnecting" | "stalled";

// Brief hiccups and the initial connect stay silent.
const RECONNECTING_AFTER_MS = 3_000;
const STALLED_AFTER_MS = 20_000;

const listeners = new Set<() => void>();
let status: RoomConnectionStatus | null = null;
let notice: RoomConnectionNotice = "none";
let timers: ReturnType<typeof setTimeout>[] = [];

function setNotice(next: RoomConnectionNotice) {
  if (notice === next) return;
  notice = next;
  for (const listener of listeners) listener();
}

/**
 * Report the multiplayer room connection; `null` when the player is not in a server room.
 * The grace timers keep running across "offline" <-> "connecting" retries.
 */
export function reportRoomConnection(next: RoomConnectionStatus | null) {
  const wasDown = status !== null && status !== "online";
  const down = next !== null && next !== "online";
  status = next;
  if (down === wasDown) return;
  for (const timer of timers) clearTimeout(timer);
  timers = [];
  setNotice("none");
  if (down)
    timers = [
      setTimeout(() => setNotice("reconnecting"), RECONNECTING_AFTER_MS),
      setTimeout(() => setNotice("stalled"), STALLED_AFTER_MS),
    ];
}

export const roomConnectionNoticeStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: (): RoomConnectionNotice => notice,
  getServerSnapshot: (): RoomConnectionNotice => "none",
};

export const deviceOnlineStore = {
  subscribe(listener: () => void) {
    window.addEventListener("online", listener);
    window.addEventListener("offline", listener);
    return () => {
      window.removeEventListener("online", listener);
      window.removeEventListener("offline", listener);
    };
  },
  getSnapshot: () => navigator.onLine,
  getServerSnapshot: () => true,
};
