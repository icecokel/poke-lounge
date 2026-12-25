import { getServerRoomErrorMessage } from "../server-room-error-copy";
import { CompetitiveProjectionSchemaError } from "./competitive-projection";
import type { PokeLoungeServerRoomErrorDetail } from "./server-room-error-detail";
import {
  REVISION_CONFLICT_CODE,
  ServerRoomSchemaError,
  parseServerRoomConflict,
  type ServerRoomConflictResponse,
} from "./server-room-state";

const ROOM_FULL_CODE = "POKE_LOUNGE_ROOM_FULL";

export type InitialWorkflowStage = "open" | "competitive-seat" | "party" | "complete";

export class ServerRoomRequestError extends Error {
  readonly serverCode: string | null;
  /** Parsed once by getServerRoomConflict; undefined until first requested. */
  conflict?: ServerRoomConflictResponse | null;

  constructor(
    readonly status: number,
    readonly responseBody: unknown,
  ) {
    const code =
      responseBody !== null && typeof responseBody === "object" && "code" in responseBody
        ? responseBody.code
        : null;
    const serverCode =
      typeof code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : null;
    super(
      `Poke Lounge server room request failed: ${status}${serverCode ? ` (${serverCode})` : ""}`,
    );
    this.serverCode = serverCode;
  }
}

export class ServerRoomTimeoutError extends Error {
  constructor() {
    super("Poke Lounge server room request timed out");
  }
}

export class ServerRoomTransportError extends Error {
  constructor(readonly transportCause: unknown) {
    super("Poke Lounge server room transport failed");
  }
}

export class ServerRoomFetchError extends ServerRoomTransportError {}

export class ServerRoomBodyReadError extends ServerRoomTransportError {}

export class ServerRoomJsonParseError extends Error {
  constructor(readonly parseCause: unknown) {
    super("Poke Lounge server room response JSON is malformed");
  }
}

export function isRoomNotFoundRequestError(error: unknown): boolean {
  return (
    error instanceof ServerRoomRequestError &&
    error.status === 404 &&
    (error.serverCode === "ROOM_NOT_FOUND" ||
      // Fallback for responses without a code.
      (error.responseBody !== null &&
        typeof error.responseBody === "object" &&
        "message" in error.responseBody &&
        error.responseBody.message === "Poke Lounge room not found"))
  );
}

export function isRecoverableInitialWorkflowError(error: unknown): boolean {
  if (
    error instanceof ServerRoomRequestError &&
    error.serverCode === "POKE_LOUNGE_ROOM_CODE_IN_USE"
  ) {
    return false;
  }
  if (isRoomFullRequestError(error) || isRoomCreateLimitRequestError(error)) {
    return false;
  }

  if (error instanceof ServerRoomTransportError) {
    return true;
  }

  return (
    error instanceof ServerRoomRequestError &&
    (error.status === 408 ||
      error.status === 409 ||
      error.status === 425 ||
      error.status === 429 ||
      error.status >= 500)
  );
}

export function createInitialWorkflowErrorDetail(
  stage: InitialWorkflowStage,
  error: unknown,
  recoverable: boolean,
  creatingRoom: boolean,
): Omit<PokeLoungeServerRoomErrorDetail, "cancel" | "retry"> {
  const status = error instanceof ServerRoomRequestError ? error.status : null;
  const statusMessage = status ? ` (HTTP ${status})` : "";

  if (
    stage === "open" &&
    creatingRoom &&
    error instanceof ServerRoomRequestError &&
    error.serverCode === "POKE_LOUNGE_ROOM_CODE_IN_USE"
  ) {
    return {
      code: "ROOM_CODE_IN_USE",
      message: getServerRoomErrorMessage("ko-KR", "ROOM_CODE_IN_USE"),
      recoverable: false,
    };
  }

  if (stage === "open" && creatingRoom && isRoomCreateLimitRequestError(error)) {
    return {
      code: "ROOM_CREATE_LIMIT",
      message: getServerRoomErrorMessage("ko-KR", "ROOM_CREATE_LIMIT"),
      recoverable: false,
    };
  }

  // Any other 429 is server load, not a connection problem; the automatic retry keeps running.
  if (
    stage === "open" &&
    creatingRoom &&
    error instanceof ServerRoomRequestError &&
    error.status === 429
  ) {
    return {
      code: "ROOM_SERVER_BUSY",
      message: getServerRoomErrorMessage("ko-KR", "ROOM_SERVER_BUSY"),
      recoverable,
    };
  }

  if (stage === "open" && isRoomFullRequestError(error)) {
    return {
      code: "ROOM_FULL",
      message: "멀티플레이 방의 최대 인원 8명이 모두 접속 중입니다.",
      recoverable: false,
    };
  }

  if (stage === "open" && !creatingRoom) {
    const code = getRoomJoinFailureCode(error);
    if (code) return { code, message: getServerRoomErrorMessage("ko-KR", code), recoverable };
  }

  switch (stage) {
    case "open":
      return {
        code: creatingRoom ? "ROOM_CREATE_FAILED" : "ROOM_JOIN_FAILED",
        message: creatingRoom
          ? `서버 방을 만들지 못했습니다${statusMessage}. 연결을 확인한 뒤 다시 시도해 주세요.`
          : `서버 방에 참가하지 못했습니다${statusMessage}. 방 코드와 연결을 확인해 주세요.`,
        recoverable,
      };
    case "competitive-seat":
      return {
        code: "ROOM_JOIN_FAILED",
        message: `서버 경기 참가 정보를 확인하지 못했습니다${statusMessage}. 다시 시도해 주세요.`,
        recoverable,
      };
    case "party":
      return {
        code: "ROOM_PARTY_SYNC_FAILED",
        message: `파티 정보를 서버와 동기화하지 못했습니다${statusMessage}. 다시 시도해 주세요.`,
        recoverable,
      };
    case "complete":
      return {
        code: "ROOM_TRANSPORT_FAILED",
        message: `서버 방 연결을 복구하지 못했습니다${statusMessage}. 다시 시도해 주세요.`,
        recoverable,
      };
  }
}

export function getRoomJoinFailureCode(
  error: unknown,
): PokeLoungeServerRoomErrorDetail["code"] | null {
  if (error instanceof ServerRoomTimeoutError) return "ROOM_REQUEST_TIMEOUT";
  if (error instanceof ServerRoomTransportError) return "ROOM_NETWORK_FAILED";
  if (
    error instanceof ServerRoomJsonParseError ||
    error instanceof ServerRoomSchemaError ||
    error instanceof CompetitiveProjectionSchemaError
  )
    return "ROOM_RESPONSE_INVALID";
  if (!(error instanceof ServerRoomRequestError)) return null;
  switch (error.status) {
    case 400:
      return error.serverCode === "POKE_LOUNGE_ROOM_ALREADY_STARTED"
        ? "ROOM_ALREADY_STARTED"
        : "ROOM_REQUEST_INVALID";
    case 401:
      return "ROOM_SESSION_INVALID";
    case 403:
      return error.serverCode === "POKE_LOUNGE_ROOM_IDENTITY_MISMATCH"
        ? "ROOM_IDENTITY_MISMATCH"
        : "ROOM_ACCESS_DENIED";
    case 404:
      return error.serverCode === "ROOM_NOT_FOUND" ? "ROOM_NOT_FOUND" : "ROOM_RESPONSE_INVALID";
    case 410:
      return error.serverCode === "POKE_LOUNGE_ROOM_REJOIN_BLOCKED"
        ? "ROOM_REJOIN_BLOCKED"
        : "ROOM_EXPIRED";
    case 408:
    case 504:
      return "ROOM_REQUEST_TIMEOUT";
    case 409:
      return "ROOM_REQUEST_CONFLICT";
    case 429:
      return "ROOM_SERVER_BUSY";
    default:
      return error.status >= 500 ? "ROOM_SERVER_UNAVAILABLE" : null;
  }
}

function isRoomCreateLimitRequestError(error: unknown): boolean {
  return (
    error instanceof ServerRoomRequestError &&
    error.status === 429 &&
    error.serverCode === "POKE_LOUNGE_ROOM_CREATE_LIMIT"
  );
}

function isRoomFullRequestError(error: unknown): boolean {
  if (!(error instanceof ServerRoomRequestError) || error.status !== 409) {
    return false;
  }

  const value = error.responseBody;
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as Record<string, unknown>).code === ROOM_FULL_CODE
  );
}

export function isRevisionConflict(error: unknown): boolean {
  return getServerRoomConflict(error)?.code === REVISION_CONFLICT_CODE;
}

export function getServerRoomConflict(error: unknown): ServerRoomConflictResponse | null {
  if (!(error instanceof ServerRoomRequestError) || error.status !== 409) {
    return null;
  }
  if (error.conflict === undefined) {
    error.conflict = parseServerRoomConflict(error.responseBody);
  }

  return error.conflict;
}
