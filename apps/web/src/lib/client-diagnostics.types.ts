export type ClientDiagnostic = {
  kind: "runtime" | "rejection" | "api" | "room";
  code: string;
  requestId?: string;
  line?: number;
  column?: number;
  script?: string;
  roomInstanceId?: string;
  roomCode?: string;
  sessionId?: string;
  errorName?: string;
  error?: unknown;
  startupStep?: string;
  resourcePath?: string;
  userCode?: string;
  priority?: "error" | "background";
  snapshot?: DiagnosticSnapshot;
};

export type DiagnosticContext = {
  scene?: string;
  roomInstanceId?: string;
  round?: number;
  phase?: string;
  revision?: number;
};
export type RequestTrace = {
  requestId?: string;
  commandId?: string;
  operation?: string;
  stage?: "fetch" | "body" | "json" | "schema" | "http" | "socket" | "apply" | "prepare";
  causeType?:
    | "timeout"
    | "aborted"
    | "fetch_failure"
    | "body_read"
    | "http"
    | "json_parse"
    | "schema"
    | "socket"
    | "client";
  status?: number;
};
/** `detail` names what the event was about, e.g. the task screen or the chosen command. */
export type Breadcrumb = RequestTrace &
  DiagnosticContext & { at: number; event: string; detail?: string };
export type ErrorCause = {
  via: string;
  name?: string;
  message?: string;
  stack?: string;
  status?: number;
};
export type DiagnosticSnapshot = {
  at: number;
  context: DiagnosticContext;
  breadcrumbs: Breadcrumb[];
  request?: RequestTrace;
  causes?: ErrorCause[];
  environment?: {
    online: boolean;
    visibility: string;
    navigation?: string;
    discarded: boolean;
    /** How long the page has been visible, and how long the hidden spell before that lasted. */
    visibleForMs?: number;
    lastHiddenMs?: number;
    /** Network Information API, where the browser has it (Chromium, Samsung Internet). */
    network?: { type?: string; rttMs?: number; downlinkMbps?: number; saveData?: boolean };
    /** Layout bugs depend on the screen: CSS viewport, zoom, orientation and input. */
    viewport?: { width: number; height: number; dpr?: number };
    orientation?: string;
    pointer?: "coarse" | "fine" | "none";
    standalone?: boolean;
    /** The input the player used last: keyboard, mouse or touch. */
    lastInput?: "keyboard" | "mouse" | "touch" | "pen";
  };
};

export type DiagnosticScreenInfo = Pick<
  NonNullable<DiagnosticSnapshot["environment"]>,
  "viewport" | "orientation" | "pointer" | "standalone" | "lastInput"
>;
