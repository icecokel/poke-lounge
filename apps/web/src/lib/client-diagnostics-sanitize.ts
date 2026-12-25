import type { DiagnosticContext, ErrorCause, RequestTrace } from "./client-diagnostics.types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const label = (value: unknown, max = 64): string | undefined =>
  typeof value === "string" && new RegExp(`^[A-Za-z0-9._-]{1,${max}}$`).test(value)
    ? value
    : undefined;
export const uuid = (value: unknown): string | undefined =>
  typeof value === "string" && UUID.test(value) ? value : undefined;
export const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : undefined;

export const causeKeys = ["cause", "transportCause", "parseCause", "originalError"] as const;

// Read only known properties; thrown getters/proxies must never break the game.
export function read(value: unknown, key: string): unknown {
  try {
    return value && (typeof value === "object" || typeof value === "function")
      ? (value as Record<string, unknown>)[key]
      : undefined;
  } catch {
    return undefined;
  }
}

export function clientDiagnosticErrorName(error: unknown): string | undefined {
  return label(read(error, "name"), 48);
}

export function cleanContext(value: unknown): DiagnosticContext {
  return {
    scene: label(read(value, "scene"), 48),
    roomInstanceId: uuid(read(value, "roomInstanceId")),
    round: integer(read(value, "round")),
    phase: label(read(value, "phase"), 48),
    revision: integer(read(value, "revision")),
  };
}

export function cleanTrace(value: unknown): RequestTrace {
  const operation = read(value, "operation");
  const match =
    typeof operation === "string"
      ? operation.match(/^(GET|POST|PUT|DELETE|PATCH) (\/[^ ]{1,180})$/)
      : null;
  return {
    requestId: uuid(read(value, "requestId")),
    commandId: uuid(read(value, "commandId")),
    operation: match ? clientDiagnosticOperation(match[2], match[1]) : undefined,
    stage: label(read(value, "stage"), 24) as RequestTrace["stage"],
    causeType: label(read(value, "causeType"), 24) as RequestTrace["causeType"],
    status: integer(read(value, "status"), 599),
  };
}

// Only known route templates are collected. Query strings, room codes and match IDs are omitted.
export function clientDiagnosticOperation(path: string, method = "GET"): string {
  let route = path.split(/[?#]/, 1)[0];
  if (/^\/poke-lounge\/rooms\/(?!public(?:\/|$)|quick-play(?:\/|$))[^/]+/.test(route)) {
    route = route.replace(/^(\/poke-lounge\/rooms)\/[^/]+/, "$1/:room");
    route = route.replace(/\/matches\/[^/]+/, "/matches/:match");
    route = route.replace(/\/ai-participants\/[^/]+/, "/ai-participants/:player");
  }
  if (route.startsWith("/league/v1/")) {
    // Ids become placeholders so the route names the action, not the player's records.
    route = route
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id")
      .replace(/\/matches\/\d+/, "/matches/:index");
    if (/^\/league\/v1\/[a-z0-9:/_-]{1,80}$/.test(route))
      return `${["GET", "POST", "PUT", "DELETE", "PATCH"].includes(method) ? method : "GET"} ${route}`;
  }
  if (
    !/^\/poke-lounge\/rooms(?:\/(?:public|quick-play|:room)(?:\/(?:join|leave|ready|round-ready|start|party-snapshot|result|ai-participants(?:\/:player\/(?:difficulty|remove))?|competitive-seat|matches\/:match\/(?:actions|session-actions)))?)?$/.test(
      route,
    ) &&
    !/^\/(?:poke-lounge\/rom-data|game\/ranking|game-data\/[A-Za-z0-9._-]+\.json|game\/poke-lounge\/state)$/.test(
      route,
    )
  )
    route = "/other";
  return `${["GET", "POST", "PUT", "DELETE", "PATCH"].includes(method) ? method : "GET"} ${route}`;
}

export function redact(value: string, max: number, stack = false): string {
  // Redact before truncating so a cut-off secret is not left behind.
  const safe = value
    .slice(0, 16_384)
    .replace(/(?:https?|wss?):\/\/[^\s)"'<>]+|\/?[A-Za-z0-9_./:-]+[?#][^\s)"'<>]+/g, url => {
      try {
        const location = url.match(/:\d+(?::\d+)?$/)?.[0] ?? "";
        const path = new URL(
          location ? url.slice(0, -location.length) : url,
          "https://diagnostic.invalid",
        ).pathname;
        const script =
          /^\/_next\/static\/[A-Za-z0-9_./-]{1,180}$/.test(path) ||
          (stack && /^\/[A-Za-z0-9_./-]{1,180}\.(?:[cm]?js|tsx?)$/.test(path));
        return script ? `${path}${stack ? location : ""}` : "[url]";
      } catch {
        return "[url]";
      }
    })
    .replace(/Bearer\s+[^\s"'<>]+/gi, "Bearer [redacted]")
    .replace(/\b(cookie|set-cookie|authorization)\s*[:=][^\n]*/gi, "$1=[redacted]")
    .replace(
      /["']?\b(token|idToken|accessToken|refreshToken|access_token|refresh_token|password|secret|roomPassword|roomCode|sessionId|accountId|playerId|userId|username|email|displayName|phone)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;&)]+)/gi,
      "$1=[redacted]",
    )
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .replace(/\b(?:\+?\d[\d ()-]{8,}\d)\b/g, "[number]")
    .replace(/\{[^\n]*\}|\[[^\n]*\]/g, "[data]")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
  return Array.from(safe).slice(0, max).join("");
}

export function errorCauses(error: unknown): ErrorCause[] {
  const result: ReturnType<typeof errorCauses> = [];
  const seen = new Set<object>();
  const visit = (value: unknown, via: string, depth: number) => {
    if (value == null || depth > 4 || result.length >= 8) return;
    if (typeof value === "object" || typeof value === "function") {
      if (seen.has(value)) {
        result.push({ via, message: "Circular cause" });
        return;
      }
      seen.add(value);
      const name = read(value, "name");
      const message = read(value, "message");
      const stack = read(value, "stack");
      result.push({
        via,
        name: typeof name === "string" ? redact(name, 48) : undefined,
        message:
          typeof message === "string"
            ? redact(
                name === "SyntaxError"
                  ? message
                      .slice(0, 16_384)
                      .replace(/"[^"]*(?:"|$)|'[^']*(?:'|$)/g, "[source omitted]")
                  : message,
                240,
              )
            : "Non-Error object thrown",
        // Exclude the stack header: it repeats the message and can contain body previews.
        stack:
          typeof stack === "string"
            ? redact(stack.slice(0, 16_384).split("\n").slice(1, 11).join("\n"), 1200, true)
            : undefined,
        status: integer(read(value, "status"), 599),
      });
      for (const key of causeKeys) visit(read(value, key), key, depth + 1);
    } else {
      result.push({ via, message: redact(String(value), 240) });
    }
  };
  visit(error, "error", 0);
  return result;
}
