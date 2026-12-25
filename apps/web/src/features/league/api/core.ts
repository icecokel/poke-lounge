import { LEAGUE_RETRY_INITIAL_DELAY_MS } from "@poke-lounge/battle/timing";
import { getApiBaseUrl } from "@/lib/constants";
import {
  captureClientDiagnosticFailure,
  clientDiagnosticOperation,
  createDiagnosticRequestId,
  recordClientBreadcrumb,
  reportClientDiagnostic,
} from "@/lib/client-diagnostics";

export class LeagueApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: unknown,
    readonly retryable: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(code);
  }
}

/** Undefined in browsers without AbortSignal.timeout, where the request runs without a limit. */
export function requestTimeoutSignal(timeoutMs: number): AbortSignal | undefined {
  return typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
}

export const LEAGUE_RETRYABLE_CODES: ReadonlySet<string> = new Set([
  "LEAGUE_JUDGE_UNAVAILABLE",
  "LEAGUE_BUSY",
  "LEAGUE_UNAVAILABLE",
  "BACKEND_UNAVAILABLE",
  "NETWORK",
]);

export async function leagueRequest<T>(
  path: string,
  init?: {
    method?: "GET" | "POST" | "PUT";
    body?: unknown;
    signal?: AbortSignal;
    keepalive?: boolean;
    headers?: HeadersInit;
  },
): Promise<T> {
  const url = `${getApiBaseUrl()}/league/v1${path}`;
  const body = JSON.stringify(init?.body);
  const headers = new Headers(init?.headers);
  if (body !== undefined) headers.set("content-type", "application/json");
  const method = init?.method ?? "GET";
  // The server logs this id with the request, so a browser report finds the matching server line.
  // api-rust already allows x-request-id in its CORS allow_headers and records it as the request
  // span's request_id (apps/api-rust/src/http.rs); lib/api-client.ts sends the same header.
  // Only requests with a JSON body carry it: they are preflighted for their content type anyway,
  // while a custom header would turn a bodiless request into a new CORS preflight.
  const requestId = body === undefined ? undefined : createDiagnosticRequestId();
  if (requestId) headers.set("X-Request-Id", requestId);
  const trace = {
    requestId,
    operation: clientDiagnosticOperation(`/league/v1${path.split(/[?#]/, 1)[0]}`, method),
  };
  try {
    const data = await send<T>(url, method, headers, body, init);
    if (method !== "GET") recordClientBreadcrumb("league.request.ok", trace);
    return data;
  } catch (error) {
    if (!(error instanceof LeagueApiError)) throw error;
    const failure = {
      ...trace,
      stage: error.status === 0 ? "fetch" : "http",
      causeType: error.status === 0 ? "fetch_failure" : "http",
      status: error.status || undefined,
    } as const;
    recordClientBreadcrumb("league.request.failed", { ...failure, detail: error.code });
    // Rejections the server already logs as league.rejected stay breadcrumbs; transport
    // failures and server errors never reach the server log otherwise.
    // A caller's abort (leaving the screen) is not a failure. send() rethrows those as
    // AbortError, but a fetch failing just as the signal fires must not be reported either.
    if (
      !init?.signal?.aborted &&
      (error.status === 0 || error.status >= 500 || error.code.startsWith("HTTP_"))
    )
      reportClientDiagnostic({
        kind: "api",
        code: error.code,
        error,
        snapshot: captureClientDiagnosticFailure(error, failure),
        priority: error.retryable ? "background" : "error",
      });
    throw error;
  }
}

async function send<T>(
  url: string,
  method: string,
  headers: Headers,
  body: string | undefined,
  init: { signal?: AbortSignal; keepalive?: boolean } | undefined,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "include",
      cache: "no-store",
      headers,
      body,
      signal: init?.signal,
      keepalive: init?.keepalive,
    });
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof Error && error.name === "AbortError"))
      throw error;
    throw new LeagueApiError(0, "NETWORK", undefined, true);
  }

  const retryAfter = response.status === 429 ? response.headers.get("retry-after") : null;
  const retryAfterMs = retryAfter
    ? /^\d+$/.test(retryAfter)
      ? Number(retryAfter) * 1000
      : Date.parse(retryAfter) - Date.now()
    : undefined;
  let envelope: unknown;
  try {
    envelope = await response.json();
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof Error && error.name === "AbortError"))
      throw error;
  }
  if (envelope && typeof envelope === "object" && "success" in envelope) {
    if (envelope.success === true && "data" in envelope) return envelope.data as T;
    if (
      envelope.success === false &&
      "statusCode" in envelope &&
      typeof envelope.statusCode === "number" &&
      "code" in envelope &&
      typeof envelope.code === "string"
    ) {
      const { success, statusCode, code, message, detail, ...rest } = envelope as Record<
        string,
        unknown
      >;
      throw new LeagueApiError(
        envelope.statusCode,
        envelope.code,
        detail ?? (Object.keys(rest).length ? rest : undefined),
        LEAGUE_RETRYABLE_CODES.has(envelope.code),
        retryAfterMs,
      );
    }
  }
  const retryable = response.status >= 500 && response.status < 600;
  throw new LeagueApiError(
    response.status,
    retryable ? "NETWORK" : `HTTP_${response.status}`,
    undefined,
    retryable,
    retryAfterMs,
  );
}

export async function withLeagueRetry<T>(
  run: () => Promise<T>,
  options?: {
    attempts?: number;
    baseMs?: number;
    onRetry?: (attempt: number, error: LeagueApiError) => void;
  },
): Promise<T> {
  const attempts = options?.attempts ?? 5;
  const baseMs = options?.baseMs ?? LEAGUE_RETRY_INITIAL_DELAY_MS;
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (
        !(error instanceof LeagueApiError) ||
        !error.retryable ||
        error.status === 429 ||
        attempt > attempts
      )
        throw error;
      options?.onRetry?.(attempt, error);
      await new Promise(resolve => setTimeout(resolve, baseMs * 2 ** (attempt - 1)));
    }
  }
}
