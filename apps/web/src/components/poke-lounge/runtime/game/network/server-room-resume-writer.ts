import { readRoomResumeCookie, writeRoomResumeCookie } from "./room-entry-cookie";
import { isStoredIdentityJson, writeStoredIdentity } from "./server-room-identity";
import type { ServerRoomState } from "./server-room-state";

interface RoomResumeWriterOptions {
  accountId: string | undefined;
  roomRunId: string;
  sessionId: string;
  serverPlayerId: string;
}

/** 새로고침 뒤 같은 방으로 돌아올 정보를 쿠키와 저장소에 쓴다. */
export function createRoomResumeWriter({
  accountId,
  roomRunId,
  sessionId,
  serverPlayerId,
}: RoomResumeWriterOptions) {
  // What the last snapshot wrote for resuming this room, so an unchanged one can skip the writes.
  let persistedResume: { key: string; identityJson: string } | null = null;

  return (state: ServerRoomState, roomInstanceId: string | undefined): void => {
    const activeRoom = {
      roomCode: state.roomCode,
      expiresAtMs: state.expiresAtMs,
      runId: roomRunId,
      ...(roomInstanceId ? { roomInstanceId } : {}),
    };
    // Liveness probes, stale-recovery polls and reconnects repeat the same snapshot. Skip the
    // writes only while both stores still hold exactly what this room wrote last time.
    const resumeKey = `${activeRoom.roomCode}|${activeRoom.expiresAtMs}|${activeRoom.roomInstanceId ?? ""}`;
    const resumeCookie = persistedResume?.key === resumeKey ? readRoomResumeCookie() : null;
    const resumeUnchanged =
      persistedResume !== null &&
      resumeCookie !== null &&
      resumeCookie.playerId === serverPlayerId &&
      resumeCookie.roomCode === activeRoom.roomCode &&
      resumeCookie.runId === activeRoom.runId &&
      resumeCookie.expiresAtMs === activeRoom.expiresAtMs &&
      resumeCookie.roomInstanceId === activeRoom.roomInstanceId &&
      isStoredIdentityJson(persistedResume.identityJson, accountId);
    if (!resumeUnchanged) {
      const cookieWritten =
        state.serverNowMs !== undefined &&
        writeRoomResumeCookie({ ...activeRoom, playerId: serverPlayerId }, state.serverNowMs);
      const identityJson = writeStoredIdentity(
        {
          sessionId,
          playerId: serverPlayerId,
          activeRoom: {
            ...activeRoom,
            ...(cookieWritten ? { cookieVersion: 1 as const } : {}),
          },
        },
        accountId,
      );
      persistedResume =
        cookieWritten && identityJson !== null ? { key: resumeKey, identityJson } : null;
    }
  };
}
