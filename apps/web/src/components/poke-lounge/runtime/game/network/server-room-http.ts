import {
  captureClientDiagnosticFailure,
  clientDiagnosticOperation,
  createDiagnosticRequestId,
  recordClientBreadcrumb,
  reportClientDiagnostic,
  type DiagnosticSnapshot,
} from "@/lib/client-diagnostics";
import {
  ServerRoomBodyReadError,
  ServerRoomJsonParseError,
  ServerRoomRequestError,
  ServerRoomTimeoutError,
  ServerRoomTransportError,
} from "./server-room-errors";
import { REVISION_CONFLICT_CODE } from "./server-room-state";

export type RoomHttpResponse = {
  response: Response;
  responseText: string;
  trace: NonNullable<DiagnosticSnapshot["request"]>;
};

interface ServerRoomHttpOptions {
  fetchImpl: typeof fetch;
  requestTimeoutMs: number;
  usageVisitorId: string;
  /** Read per use: the room can be adopted, replaced or disposed while a request is in flight. */
  isDisposed: () => boolean;
  getRoomInstanceId: () => string | undefined;
  getActiveRoomId: () => string;
}

export function createServerRoomHttp({
  fetchImpl,
  requestTimeoutMs,
  usageVisitorId,
  isDisposed,
  getRoomInstanceId,
  getActiveRoomId,
}: ServerRoomHttpOptions) {
  const fetchResponseWithTimeout = async (
    url: string,
    init?: RequestInit,
    commandId?: string,
  ): Promise<RoomHttpResponse> => {
    const headers = new Headers(init?.headers);
    const trace: NonNullable<DiagnosticSnapshot["request"]> = {
      requestId: createDiagnosticRequestId(),
      commandId: commandId ?? headers.get("X-Idempotency-Key") ?? undefined,
      operation: clientDiagnosticOperation(new URL(url).pathname, init?.method),
      stage: "fetch",
    };
    const meaningful = init?.method && init.method !== "GET";
    if (meaningful && !isDisposed()) recordClientBreadcrumb("command.sent", trace);
    const controller = new AbortController();
    let timedOut = false;
    let timeoutHandle: number | null = null;
    const timeout = new Promise<never>(function resolvePromise(_resolve, reject) {
      timeoutHandle = window.setTimeout(function handleTimeout() {
        timedOut = true;
        controller.abort();
        reject(new ServerRoomTimeoutError());
      }, requestTimeoutMs);
    });

    try {
      const request = (async () => {
        headers.set("X-Request-Id", trace.requestId!);
        if (usageVisitorId) headers.set("X-Usage-Visitor", usageVisitorId);
        const roomInstanceId = getRoomInstanceId();
        if (
          roomInstanceId &&
          new URL(url).pathname.startsWith(`/poke-lounge/rooms/${getActiveRoomId()}`)
        )
          headers.set("X-Room-Instance", roomInstanceId);
        const response = await fetchImpl(url, { ...init, headers, signal: controller.signal });
        trace.status = response.status;
        trace.stage = "body";
        const responseText = await readResponseBody(response);
        return { response, responseText, trace: { ...trace } };
      })();
      return await Promise.race([request, timeout]);
    } catch (error) {
      const thrown =
        error !== null && typeof error === "object" ? error : new ServerRoomTransportError(error);
      const failure = {
        ...trace,
        causeType: timedOut
          ? ("timeout" as const)
          : trace.stage === "body"
            ? ("body_read" as const)
            : ("fetch_failure" as const),
      };
      if (!isDisposed()) {
        recordClientBreadcrumb("request.failed", failure);
        const snapshot = captureClientDiagnosticFailure(thrown, failure);
        reportClientDiagnostic({
          kind: "api",
          code: timedOut ? "TIMEOUT" : "REQUEST_FAILED",
          error: thrown,
          snapshot,
        });
      }
      throw thrown;
    } finally {
      if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
    }
  };

  const decodeRoomResponse = <T>(http: RoomHttpResponse, parse: (body: unknown) => T): T => {
    let stage: NonNullable<DiagnosticSnapshot["request"]>["stage"] = "json";
    try {
      const body = unwrapApiResponse<unknown>(parseResponseJson(http.responseText));
      stage = "http";
      if (!http.response.ok) throw new ServerRoomRequestError(http.response.status, body);
      stage = "schema";
      const result = parse(body);
      if (!isDisposed() && http.trace.operation?.startsWith("POST"))
        recordClientBreadcrumb("command.response", http.trace);
      return result;
    } catch (error) {
      const trace = {
        ...http.trace,
        stage,
        causeType:
          stage === "json"
            ? ("json_parse" as const)
            : stage === "http"
              ? ("http" as const)
              : ("schema" as const),
      };
      if (!isDisposed()) {
        recordClientBreadcrumb("request.failed", trace);
        const response = error instanceof ServerRoomRequestError ? error.responseBody : null;
        if (
          error instanceof ServerRoomRequestError &&
          error.status === 409 &&
          response !== null &&
          typeof response === "object" &&
          "code" in response &&
          response.code === REVISION_CONFLICT_CODE
        )
          throw error;
        const snapshot = captureClientDiagnosticFailure(error, trace);
        reportClientDiagnostic({
          kind: "api",
          code: stage === "http" ? `HTTP_${http.response.status}` : "INVALID_RESPONSE",
          error,
          snapshot,
          priority: http.response.status === 409 ? "background" : "error",
        });
      }
      throw error;
    }
  };

  return { fetchResponseWithTimeout, decodeRoomResponse };
}

export async function retryOneNetworkFailure<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ServerRoomTransportError)) {
      throw error;
    }

    return operation();
  }
}

export async function readResponseBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    throw new ServerRoomBodyReadError(error);
  }
}

export function parseResponseJson(responseText: string): unknown {
  try {
    return JSON.parse(responseText) as unknown;
  } catch (error) {
    throw new ServerRoomJsonParseError(error);
  }
}

export function unwrapApiResponse<T>(value: unknown): T {
  if (value && typeof value === "object" && "data" in value) {
    return (value as { data: T }).data;
  }

  return value as T;
}
