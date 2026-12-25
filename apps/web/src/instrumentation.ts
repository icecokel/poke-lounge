import type { Instrumentation } from "next";

const RELEASE = /^[a-f0-9]{40}$/i.test(process.env.NEXT_PUBLIC_RELEASE_SHA ?? "")
  ? process.env.NEXT_PUBLIC_RELEASE_SHA
  : undefined;

function read(value: unknown, key: string): unknown {
  try {
    return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  } catch {
    return undefined;
  }
}

// One JSON line per server-side failure, next to Next's own stderr output. The query string,
// headers and cookies are never written; only the pathname and the matched route pattern.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  try {
    const name = read(error, "name");
    const message = read(error, "message");
    const digest = read(error, "digest");
    console.error(
      JSON.stringify({
        event: "web.request_error",
        digest: typeof digest === "string" ? digest.slice(0, 64) : undefined,
        method: request.method.slice(0, 16),
        path: request.path.split(/[?#]/, 1)[0].slice(0, 200),
        routePath: context.routePath,
        routeType: context.routeType,
        renderSource: context.renderSource,
        errorName: typeof name === "string" ? name.slice(0, 64) : typeof error,
        message: typeof message === "string" ? message.slice(0, 300) : undefined,
        release: RELEASE,
      }),
    );
  } catch {
    // Logging must never turn into a second failure.
  }
};
