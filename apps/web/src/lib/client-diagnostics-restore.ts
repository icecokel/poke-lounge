import {
  cleanContext,
  cleanTrace,
  integer,
  label,
  read,
  redact,
  uuid,
} from "./client-diagnostics-sanitize";
import type {
  ClientDiagnostic,
  DiagnosticScreenInfo,
  DiagnosticSnapshot,
} from "./client-diagnostics.types";

export const MAX_BREADCRUMBS = 60;

const text = (value: unknown, max: number, stack = false) =>
  typeof value === "string" ? redact(value, max, stack) : undefined;

function savedNetwork(value: unknown): NonNullable<DiagnosticSnapshot["environment"]>["network"] {
  if (!value || typeof value !== "object") return undefined;
  const rtt = read(value, "rttMs");
  const downlink = read(value, "downlinkMbps");
  return {
    type: label(read(value, "type"), 16),
    rttMs: typeof rtt === "number" && Number.isFinite(rtt) ? rtt : undefined,
    downlinkMbps: typeof downlink === "number" && Number.isFinite(downlink) ? downlink : undefined,
    saveData: read(value, "saveData") === true ? true : undefined,
  };
}

function savedScreen(env: unknown): DiagnosticScreenInfo {
  const viewport = read(env, "viewport");
  const width = integer(read(viewport, "width"), 100_000);
  const height = integer(read(viewport, "height"), 100_000);
  const dpr = read(viewport, "dpr");
  const pointer = read(env, "pointer");
  const input = read(env, "lastInput");
  return {
    viewport:
      width !== undefined && height !== undefined
        ? {
            width,
            height,
            dpr:
              typeof dpr === "number" && Number.isFinite(dpr) && dpr > 0 && dpr < 20
                ? dpr
                : undefined,
          }
        : undefined,
    orientation: label(read(env, "orientation"), 24),
    pointer: pointer === "coarse" || pointer === "fine" || pointer === "none" ? pointer : undefined,
    standalone: read(env, "standalone") === true || undefined,
    lastInput:
      input === "keyboard" || input === "mouse" || input === "touch" || input === "pen"
        ? input
        : undefined,
  };
}

export function restoreSnapshot(detail: unknown, at: number): DiagnosticSnapshot {
  const source = read(detail, "context");
  const request = read(detail, "request");
  const causes = read(detail, "causes"),
    crumbs = read(detail, "breadcrumbs");
  const env = read(detail, "environment");
  return {
    at,
    context: cleanContext(source),
    request: request ? cleanTrace(request) : undefined,
    causes: Array.isArray(causes)
      ? causes.slice(0, 8).map(cause => ({
          via: label(read(cause, "via"), 24) ?? "error",
          name: text(read(cause, "name"), 48),
          message: text(read(cause, "message"), 240),
          stack: text(read(cause, "stack"), 1200, true),
          status: integer(read(cause, "status"), 599),
        }))
      : [],
    breadcrumbs: Array.isArray(crumbs)
      ? crumbs.slice(-MAX_BREADCRUMBS).map(crumb => ({
          at: integer(read(crumb, "at")) ?? at,
          event: label(read(crumb, "event"), 48) ?? "unknown",
          ...cleanContext(crumb),
          ...cleanTrace(crumb),
          detail: label(read(crumb, "detail"), 48),
        }))
      : [],
    environment: env
      ? {
          online: read(env, "online") === true,
          visibility: read(env, "visibility") === "visible" ? "visible" : "hidden",
          navigation: label(read(env, "navigation"), 24),
          discarded: read(env, "discarded") === true,
          visibleForMs: integer(read(env, "visibleForMs")),
          lastHiddenMs: integer(read(env, "lastHiddenMs")),
          network: savedNetwork(read(env, "network")),
          ...savedScreen(env),
        }
      : undefined,
  };
}

export function restoreEvent(
  entry: unknown,
  body: unknown,
  kind: ClientDiagnostic["kind"],
): ClientDiagnostic {
  return {
    kind,
    code: label(read(body, "code")) ?? "UNKNOWN",
    errorName: label(read(body, "errorName"), 48),
    requestId: uuid(read(body, "requestId")),
    line: integer(read(body, "line"), 1_000_000),
    column: integer(read(body, "column"), 1_000_000),
    script: text(read(body, "script"), 200),
    resourcePath: text(read(body, "resourcePath"), 200),
    startupStep: label(read(body, "startupStep"), 48),
    userCode: label(read(body, "userCode"), 5),
    priority: read(entry, "priority") === "background" ? "background" : "error",
  };
}
