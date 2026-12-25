import {
  ROOM_CLOCK_MAX_WAIT_MS,
  ROOM_CLOCK_RETRY_INITIAL_DELAY_MS,
  ROOM_CLOCK_RETRY_MAX_DELAY_MS,
} from "@poke-lounge/battle/timing";
import { exponentialBackoffDelayMs } from "./exponential-backoff";
import type { ServerRoomState } from "./server-room-state";
import { isRoundReadinessDue } from "./tournament-projection";

type RoomClockTarget = {
  roomCode: string;
  revision: number;
  endsAtMs: number;
};

interface RoomClockRefreshOptions {
  getServerPlayerId: () => string;
  isDisposed: () => boolean;
  getLatestState: () => ServerRoomState | null;
  getServerNowMs: () => number;
  requestRoom: (path: string) => Promise<ServerRoomState>;
  applySnapshot: (state: ServerRoomState) => boolean;
  /** Move learning or an unsaved party must finish before the round can be marked ready. */
  isRoundReadyBlocked: () => boolean;
  updateRoundReady: (roundIndex: number) => Promise<void>;
}

/** Refreshes the room when the running round reaches its deadline, until the server moves on. */
export function createRoomClockRefresh({
  getServerPlayerId,
  isDisposed,
  getLatestState,
  getServerNowMs,
  requestRoom,
  applySnapshot,
  isRoundReadyBlocked,
  updateRoundReady,
}: RoomClockRefreshOptions) {
  let roomClockTimer: number | null = null;
  let roomClockAttempt = 0;
  let roomClockInFlight = false;
  let roomClockTarget: RoomClockTarget | null = null;

  const clearRoomClockRefresh = () => {
    if (roomClockTimer !== null) {
      window.clearTimeout(roomClockTimer);
      roomClockTimer = null;
    }

    roomClockAttempt = 0;
    roomClockTarget = null;
  };

  const hasCurrentRoomClockTarget = (target: RoomClockTarget) => {
    const latestState = getLatestState();
    return (
      latestState?.roomCode === target.roomCode &&
      latestState.revision === target.revision &&
      latestState.status === "round-started" &&
      latestState.round.phase === "round-started" &&
      latestState.round.endsAtMs === target.endsAtMs
    );
  };

  const runRoomClockRefresh = async (target: RoomClockTarget) => {
    if (isDisposed() || roomClockInFlight || !hasCurrentRoomClockTarget(target)) {
      return;
    }

    roomClockInFlight = true;
    try {
      const room = await requestRoom(`/poke-lounge/rooms/${target.roomCode}`);
      applySnapshot(room);
      const ownParticipant = room.participants.find(
        participant => participant.playerId === getServerPlayerId(),
      );
      if (
        isRoundReadinessDue(room.status, room.round, getServerNowMs()) &&
        ownParticipant?.role === "participant" &&
        ownParticipant.connected &&
        !ownParticipant.ready &&
        !isRoundReadyBlocked()
      ) {
        await updateRoundReady(room.round.index);
      }
      if (hasCurrentRoomClockTarget(target)) {
        roomClockAttempt += 1;
      }
    } catch {
      if (hasCurrentRoomClockTarget(target)) {
        roomClockAttempt += 1;
      }
    } finally {
      roomClockInFlight = false;
      scheduleRoomClockRefresh();
    }
  };

  const scheduleRoomClockRefresh = () => {
    const state = getLatestState();
    if (
      isDisposed() ||
      state?.status !== "round-started" ||
      state.round.phase !== "round-started" ||
      state.round.endsAtMs === null
    ) {
      clearRoomClockRefresh();
      return;
    }

    const nextTarget = {
      roomCode: state.roomCode,
      revision: state.revision,
      endsAtMs: state.round.endsAtMs,
    };
    if (!roomClockTarget || !hasCurrentRoomClockTarget(roomClockTarget)) {
      if (roomClockTimer !== null) {
        window.clearTimeout(roomClockTimer);
        roomClockTimer = null;
      }
      roomClockAttempt = 0;
      roomClockTarget = nextTarget;
    }

    if (roomClockTimer !== null || roomClockInFlight || !roomClockTarget) {
      return;
    }

    const deadlineDelayMs = Math.max(0, roomClockTarget.endsAtMs - getServerNowMs());
    const retryDelayMs =
      roomClockAttempt === 0
        ? 0
        : exponentialBackoffDelayMs(
            ROOM_CLOCK_RETRY_INITIAL_DELAY_MS,
            roomClockAttempt - 1,
            ROOM_CLOCK_RETRY_MAX_DELAY_MS,
          );
    const target = roomClockTarget;
    roomClockTimer = window.setTimeout(
      function handleTimeout() {
        roomClockTimer = null;
        void runRoomClockRefresh(target);
      },
      Math.min(Math.max(deadlineDelayMs, retryDelayMs), ROOM_CLOCK_MAX_WAIT_MS),
    );
  };

  return { scheduleRoomClockRefresh, clearRoomClockRefresh };
}
