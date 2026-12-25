import { RECOVERY_INITIAL_DELAY_MS, RECOVERY_MAX_DELAY_MS } from "@poke-lounge/battle/timing";
import { exponentialBackoffDelayMs } from "./exponential-backoff";
import type { PlayerSnapshot, RoomEvent, RoomMessage } from "./local-preview-room";
import {
  parseSharedWorldCursor,
  parseSharedWorldPlayerEvent,
  parseSharedWorldSnapshot,
  type PlayerMoveEventType,
  type SharedWorldCursor,
  type SharedWorldPlayerEvent,
  type SharedWorldSnapshot,
} from "./shared-world-events";

interface SharedWorldSyncOptions {
  serverPlayerId: string;
  getActiveRoomId: () => string;
  emit: <T extends RoomMessage>(type: T, payload: RoomEvent[T]) => void;
  reportInvalid: (code: string, error: unknown) => void;
  /** 소켓이 연결되어 있고 방 코드가 정해졌을 때만 참이다. */
  canSendResync: () => boolean;
  sendResync: () => void;
}

/** 필드에 있는 플레이어 목록을 서버의 월드 순번에 맞춰 유지한다. */
export function createSharedWorldSync({
  serverPlayerId,
  getActiveRoomId,
  emit,
  reportInvalid,
  canSendResync,
  sendResync,
}: SharedWorldSyncOptions) {
  let lastAppliedWorldSeq = 0;
  let worldEpoch: string | null = null;
  let worldSnapshotInitialized = false;
  let worldResyncRequested = false;
  let worldSnapshotFailures = 0;
  let worldResyncBlockedUntilMs = 0;
  const worldPlayers = new Map<string, PlayerSnapshot>();

  const requestWorldResync = () => {
    if (worldResyncRequested || Date.now() < worldResyncBlockedUntilMs || !canSendResync()) {
      return;
    }
    // 보낼 수 없을 때 표시하면 이후 재요청이 막힌다. 조건을 통과한 뒤, 보내기 직전에 표시한다.
    worldResyncRequested = true;
    sendResync();
  };

  const applyWorldPlayerEvent = (type: PlayerMoveEventType, snapshot: PlayerSnapshot) => {
    worldPlayers.set(snapshot.sessionId, structuredClone(snapshot));
    if (snapshot.playerId === serverPlayerId) {
      return;
    }
    emit(type, snapshot);
  };

  const applyWorldPlayerLeft = (sessionId: string, playerId: string) => {
    worldPlayers.delete(sessionId);
    if (playerId === serverPlayerId) {
      return;
    }
    emit("PLAYER_LEFT", { sessionId });
  };

  const applySharedWorldPlayerEvent = (parsed: SharedWorldPlayerEvent) => {
    if (parsed.type === "PLAYER_LEFT") {
      applyWorldPlayerLeft(parsed.sessionId, parsed.playerId);
      return;
    }
    applyWorldPlayerEvent(parsed.type, parsed.snapshot);
  };

  const handleWorldSnapshot = (event: unknown) => {
    let snapshot: SharedWorldSnapshot;
    try {
      snapshot = parseSharedWorldSnapshot(event);
    } catch (error) {
      reportInvalid("WS_WORLD_SNAPSHOT_SCHEMA_FAILED", error);
      // The server would answer an immediate resync with the same snapshot. Back off and let the
      // next world cursor or player event ask again once the delay has passed.
      worldResyncRequested = false;
      worldResyncBlockedUntilMs =
        Date.now() +
        exponentialBackoffDelayMs(
          RECOVERY_INITIAL_DELAY_MS,
          worldSnapshotFailures,
          RECOVERY_MAX_DELAY_MS,
        );
      worldSnapshotFailures += 1;
      return;
    }
    if (snapshot.roomCode !== getActiveRoomId()) {
      return;
    }
    if (
      worldSnapshotInitialized &&
      snapshot.worldEpoch === worldEpoch &&
      snapshot.worldSeq < lastAppliedWorldSeq
    ) {
      return;
    }

    const previousPlayerIds = new Set(worldPlayers.keys());
    const previousPlayers = new Map(worldPlayers);
    worldPlayers.clear();
    for (const player of snapshot.players) {
      worldPlayers.set(player.sessionId, structuredClone(player));
      previousPlayerIds.delete(player.sessionId);
      if (player.playerId !== serverPlayerId) {
        const previous = previousPlayers.get(player.sessionId);
        emit(
          player.controller === "ai" &&
            previous &&
            (previous.x !== player.x || previous.y !== player.y)
            ? "PLAYER_MOVED"
            : "PLAYER_CHANGED_MAP",
          player,
        );
      }
    }
    if (worldSnapshotInitialized) {
      for (const playerId of previousPlayerIds) {
        if (playerId !== serverPlayerId) {
          emit("PLAYER_LEFT", { sessionId: playerId });
        }
      }
    }
    worldEpoch = snapshot.worldEpoch;
    lastAppliedWorldSeq = snapshot.worldSeq;
    worldSnapshotInitialized = true;
    worldResyncRequested = false;
    worldSnapshotFailures = 0;
    worldResyncBlockedUntilMs = 0;
  };

  const handleWorldCursor = (event: unknown) => {
    let cursor: SharedWorldCursor;
    try {
      cursor = parseSharedWorldCursor(event);
    } catch (error) {
      reportInvalid("WS_WORLD_CURSOR_SCHEMA_FAILED", error);
      return;
    }
    if (cursor.roomCode !== getActiveRoomId()) {
      return;
    }
    if (
      !worldSnapshotInitialized ||
      cursor.worldEpoch !== worldEpoch ||
      cursor.worldSeq > lastAppliedWorldSeq
    ) {
      requestWorldResync();
    }
  };

  const handleSharedWorldEvent = (event: unknown) => {
    const parsed = parseSharedWorldPlayerEvent(event);

    if (!parsed) {
      return;
    }
    if (!parsed.cursor) {
      if (!worldSnapshotInitialized) {
        applySharedWorldPlayerEvent(parsed);
      }
      return;
    }
    if (
      parsed.cursor.roomCode !== getActiveRoomId() ||
      parsed.cursor.worldEpoch !== worldEpoch ||
      parsed.cursor.worldSeq > lastAppliedWorldSeq + 1
    ) {
      requestWorldResync();
      return;
    }
    if (parsed.cursor.worldSeq <= lastAppliedWorldSeq) {
      return;
    }

    lastAppliedWorldSeq = parsed.cursor.worldSeq;
    applySharedWorldPlayerEvent(parsed);
  };

  const createCurrentPlayersPayload = (): RoomEvent["CURRENT_PLAYERS"] => ({
    players: Object.fromEntries(
      [...worldPlayers.entries()]
        .filter(function filterItem([, snapshot]) {
          return snapshot.playerId !== serverPlayerId;
        })
        .map(function mapItem([playerId, snapshot]) {
          return [playerId, structuredClone(snapshot)];
        }),
    ),
  });

  /** 연결이나 구독이 끊기면 응답을 받지 못하므로 다시 요청할 수 있게 한다. */
  const clearResyncRequest = () => {
    worldResyncRequested = false;
  };

  const forgetPlayer = (playerId: string) => {
    worldPlayers.delete(playerId);
  };

  return {
    clearResyncRequest,
    createCurrentPlayersPayload,
    forgetPlayer,
    handleSharedWorldEvent,
    handleWorldCursor,
    handleWorldSnapshot,
  };
}
