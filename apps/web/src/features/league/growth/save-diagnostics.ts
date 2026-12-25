import { recordClientBreadcrumb, reportClientDiagnostic } from "@/lib/client-diagnostics";

type Detail = Record<string, number | string | boolean | null | undefined>;

const reported = new Map<string, number>();

/**
 * Reports a league save anomaly through the existing client diagnostics queue.
 * Details are numbers/flags only (no IDs or game content) and travel in the error message.
 * Each code is sent at most once per minute so a stuck loop cannot flood the endpoint.
 */
export function reportLeagueSaveIssue(code: string, detail: Detail = {}): void {
  try {
    recordClientBreadcrumb(`league.save.${code.toLowerCase()}`.slice(0, 48));
    const now = Date.now();
    if (now - (reported.get(code) ?? 0) < 60_000) return;
    reported.set(code, now);
    const message = Object.entries(detail)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${key}=${value}`)
      .join(" ");
    const error = new Error(message || code);
    error.name = "LeagueSaveIssue";
    reportClientDiagnostic({ kind: "runtime", code, error, priority: "background" });
  } catch {
    /* Diagnostics must never break saving. */
  }
}

/** Approximate localStorage usage in UTF-16 characters, for quota investigations. */
export function localStorageUsage(): { keys: number; chars: number } | null {
  try {
    const storage = window.localStorage;
    let chars = 0;
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key === null) continue;
      chars += key.length + (storage.getItem(key)?.length ?? 0);
    }
    return { keys: storage.length, chars };
  } catch {
    return null;
  }
}
