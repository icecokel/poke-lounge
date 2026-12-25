export interface PokeLoungeServerRoomErrorDetail {
  code:
    | "ROOM_CREATE_FAILED"
    | "ROOM_CODE_IN_USE"
    | "ROOM_CREATE_LIMIT"
    | "ROOM_JOIN_FAILED"
    | "ROOM_PARTY_SYNC_FAILED"
    | "ROOM_READY_FAILED"
    | "ROOM_TRANSPORT_FAILED"
    | "ROOM_FULL"
    | "ROOM_EXPIRED"
    | "ROOM_ALREADY_STARTED"
    | "ROOM_NOT_FOUND"
    | "ROOM_SESSION_INVALID"
    | "ROOM_ACCESS_DENIED"
    | "ROOM_IDENTITY_MISMATCH"
    | "ROOM_REJOIN_BLOCKED"
    | "ROOM_REQUEST_INVALID"
    | "ROOM_REQUEST_CONFLICT"
    | "ROOM_SERVER_BUSY"
    | "ROOM_SERVER_UNAVAILABLE"
    | "ROOM_REQUEST_TIMEOUT"
    | "ROOM_NETWORK_FAILED"
    | "ROOM_RESPONSE_INVALID"
    | "CURSOR_REGRESSION";
  message: string;
  recoverable: boolean;
  entryOperation?: "join";
  disconnected?: boolean;
  retryKind?: "reconnect";
  retry?: () => void | Promise<boolean>;
  cancel: () => void;
}
