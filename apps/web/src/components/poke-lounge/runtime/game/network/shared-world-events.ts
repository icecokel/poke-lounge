import type { PlayerSnapshot } from "./local-preview-room";

export type PlayerMoveEventType = "PLAYER_MOVED" | "PLAYER_MOVEMENT_ENDED" | "PLAYER_CHANGED_MAP";
export type SharedWorldCursor = {
  roomCode: string;
  worldEpoch: string;
  worldSeq: number;
};
export type SharedWorldSnapshot = SharedWorldCursor & { players: PlayerSnapshot[] };
export type SharedWorldPlayerEvent =
  | {
      type: PlayerMoveEventType;
      snapshot: PlayerSnapshot;
      cursor: SharedWorldCursor | null;
    }
  | {
      type: "PLAYER_LEFT";
      sessionId: string;
      playerId: string;
      cursor: SharedWorldCursor | null;
    };

export function parseSharedWorldPlayerEvent(value: unknown): SharedWorldPlayerEvent | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const event = value as Record<string, unknown>;
  const type = event.type;
  const snapshot = event.snapshot;
  if (type === "PLAYER_LEFT") {
    // The server sends the departed player's last world snapshot; only its identity matters here.
    if (!snapshot || typeof snapshot !== "object") {
      return null;
    }
    const departed = snapshot as Record<string, unknown>;
    const playerId = departed.playerId;
    const sessionId = departed.sessionId ?? playerId;
    if (typeof playerId !== "string" || !playerId || typeof sessionId !== "string" || !sessionId) {
      return null;
    }
    const cursor = parseSharedWorldEventCursor(event);
    return cursor === undefined ? null : { type, sessionId, playerId, cursor };
  }
  if (
    (type !== "PLAYER_MOVED" &&
      type !== "PLAYER_MOVEMENT_ENDED" &&
      type !== "PLAYER_CHANGED_MAP") ||
    !snapshot ||
    typeof snapshot !== "object"
  ) {
    return null;
  }

  const candidate = snapshot as Record<string, unknown>;
  const parsedSnapshot = parseSharedWorldPlayer(candidate, true);
  if (!parsedSnapshot) {
    return null;
  }
  const cursor = parseSharedWorldEventCursor(event);
  if (cursor === undefined) {
    return null;
  }

  return { type, snapshot: parsedSnapshot, cursor };
}

/** Returns null for an event without a cursor and undefined for a malformed cursor. */
function parseSharedWorldEventCursor(
  event: Record<string, unknown>,
): SharedWorldCursor | null | undefined {
  if (
    event.roomCode === undefined &&
    event.worldEpoch === undefined &&
    event.worldSeq === undefined
  ) {
    return null;
  }
  try {
    return parseSharedWorldCursor(event);
  } catch {
    return undefined;
  }
}

export function parseSharedWorldSnapshot(value: unknown): SharedWorldSnapshot {
  const cursor = parseSharedWorldCursor(value);
  if (!value || typeof value !== "object") {
    throw new Error("Poke Lounge world snapshot is malformed");
  }
  const players = (value as Record<string, unknown>).players;
  if (!Array.isArray(players)) {
    throw new Error("Poke Lounge world snapshot is malformed");
  }
  const playerIds = new Set<string>();
  const parsedPlayers = players.map(player => {
    if (!player || typeof player !== "object" || Array.isArray(player)) {
      throw new Error("Poke Lounge world snapshot is malformed");
    }
    const parsed = parseSharedWorldPlayer(player as Record<string, unknown>, false);
    if (!parsed || !parsed.playerId || playerIds.has(parsed.playerId)) {
      throw new Error("Poke Lounge world snapshot is malformed");
    }
    playerIds.add(parsed.playerId);
    return parsed;
  });

  return { ...cursor, players: parsedPlayers };
}

export function parseSharedWorldCursor(value: unknown): SharedWorldCursor {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Poke Lounge world cursor is malformed");
  }
  const cursor = value as Record<string, unknown>;
  if (
    typeof cursor.roomCode !== "string" ||
    !cursor.roomCode ||
    typeof cursor.worldEpoch !== "string" ||
    !cursor.worldEpoch ||
    !Number.isSafeInteger(cursor.worldSeq) ||
    (cursor.worldSeq as number) < 0
  ) {
    throw new Error("Poke Lounge world cursor is malformed");
  }

  return {
    roomCode: cursor.roomCode,
    worldEpoch: cursor.worldEpoch,
    worldSeq: cursor.worldSeq as number,
  };
}

function parseSharedWorldPlayer(
  candidate: Record<string, unknown>,
  requiresSessionId: boolean,
): PlayerSnapshot | null {
  const playerId = candidate.playerId;
  const sessionId = requiresSessionId ? candidate.sessionId : playerId;
  if (
    typeof sessionId !== "string" ||
    !sessionId ||
    typeof playerId !== "string" ||
    !playerId ||
    typeof candidate.displayName !== "string" ||
    !candidate.displayName ||
    typeof candidate.map !== "string" ||
    !candidate.map ||
    typeof candidate.x !== "number" ||
    !Number.isFinite(candidate.x) ||
    typeof candidate.y !== "number" ||
    !Number.isFinite(candidate.y) ||
    (candidate.facing !== "front" &&
      candidate.facing !== "back" &&
      candidate.facing !== "left" &&
      candidate.facing !== "right")
  ) {
    return null;
  }

  return {
    sessionId,
    playerId,
    displayName: candidate.displayName,
    map: candidate.map,
    x: candidate.x,
    y: candidate.y,
    facing: candidate.facing,
    ...(candidate.controller === "ai" ? { controller: "ai" as const } : {}),
    ...(candidate.activity === "idle" ||
    candidate.activity === "moving" ||
    candidate.activity === "hunting" ||
    candidate.activity === "recovering" ||
    candidate.activity === "tournament"
      ? { activity: candidate.activity }
      : {}),
    ...(candidate.activePokemon &&
    typeof candidate.activePokemon === "object" &&
    Number.isSafeInteger((candidate.activePokemon as Record<string, unknown>).speciesId) &&
    Number.isSafeInteger((candidate.activePokemon as Record<string, unknown>).level)
      ? {
          activePokemon: {
            speciesId: (candidate.activePokemon as { speciesId: number }).speciesId,
            name: `Pokémon #${(candidate.activePokemon as { speciesId: number }).speciesId}`,
            level: (candidate.activePokemon as { level: number }).level,
          },
        }
      : {}),
  };
}
