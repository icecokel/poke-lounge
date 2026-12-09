import { getApiBaseUrl } from "@/lib/constants";

// Same key as the room identity's usage visitor, so sessions and daily visitors share one id.
const VISITOR_STORAGE_KEY = "poke-lounge:usage-visitor:v1";
const SESSION_STORAGE_KEY = "poke-lounge:play-session:v1";
const REPORT_INTERVAL_MS = 60_000;
const FIRST_REPORT_MS = 5_000;
/** A tab that comes back after this long starts a new session. */
const SESSION_IDLE_MS = 30 * 60_000;
const MAX_SCREENS = 32;
const MAX_ACTIVE_MS = 24 * 60 * 60_000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface StoredSession {
  id: string;
  entry: string;
  screens: Record<string, number>;
  at: number;
}

let sessionId = "";
let visitorId = "";
let entryScreen = "";
let screen = "";
let screens: Record<string, number> = {};
/** Start of the current visible stretch; undefined while the tab is hidden. */
let visibleSince: number | undefined;
let reportedMs = -1;
let installed = false;

function area(): string {
  return window.location.pathname.split("/").includes("league") ? "league" : "lounge";
}

function screenKey(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40);
  return `${area()}.${safe || "unknown"}`;
}

function settle(): void {
  if (visibleSince === undefined) return;
  const now = performance.now();
  const key = screen in screens || Object.keys(screens).length < MAX_SCREENS ? screen : "other";
  screens[key] = Math.min(MAX_ACTIVE_MS, (screens[key] ?? 0) + Math.round(now - visibleSince));
  visibleSince = now;
}

function activeMs(): number {
  let total = 0;
  for (const ms of Object.values(screens)) total += ms;
  return Math.min(MAX_ACTIVE_MS, total);
}

function readStoredSession(): StoredSession | null {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return null;
    const { id, entry, screens: stored, at } = value as Partial<StoredSession>;
    if (typeof id !== "string" || !UUID_V4.test(id) || typeof entry !== "string") return null;
    if (typeof at !== "number" || Date.now() - at > SESSION_IDLE_MS) return null;
    if (!stored || typeof stored !== "object") return null;
    const clean: Record<string, number> = {};
    for (const [key, ms] of Object.entries(stored).slice(0, MAX_SCREENS))
      if (typeof ms === "number" && ms >= 0 && ms <= MAX_ACTIVE_MS) clean[key] = Math.round(ms);
    return { id, entry, screens: clean, at };
  } catch {
    return null;
  }
}

function readVisitorId(): string {
  try {
    const stored = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (stored && UUID_V4.test(stored)) return stored;
    const created = crypto.randomUUID();
    window.localStorage.setItem(VISITOR_STORAGE_KEY, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function report(): void {
  settle();
  const total = activeMs();
  if (total === reportedMs) return;
  reportedMs = total;
  try {
    const stored: StoredSession = { id: sessionId, entry: entryScreen, screens, at: Date.now() };
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // The session then ends with this page load.
  }
  const locale = window.location.pathname.split("/")[1] ?? "";
  // Usage counts are best effort: a lost report must never surface to the player.
  void fetch(`${getApiBaseUrl()}/usage/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "omit",
    keepalive: true,
    body: JSON.stringify({
      sessionId,
      visitorId,
      activeMs: total,
      entryScreen,
      screen,
      screens,
      ...(/^[a-z]{2}(-[A-Z]{2})?$/.test(locale) ? { locale } : {}),
    }),
  }).catch(() => undefined);
}

/** Names the screen the player is on; time is counted against it while the tab is visible. */
export function setPlayScreen(name: string): void {
  if (!installed) return;
  const key = screenKey(name);
  if (key === screen) return;
  settle();
  screen = key;
}

/** Starts counting this tab's play time and reports it once a minute and when the tab hides. */
export function installPlayMetrics(): void {
  if (installed || typeof window === "undefined") return;
  if (typeof crypto === "undefined" || !("randomUUID" in crypto)) return;
  installed = true;
  visitorId = readVisitorId();
  const stored = readStoredSession();
  sessionId = stored?.id ?? crypto.randomUUID();
  screens = stored?.screens ?? {};
  screen = screenKey("open");
  entryScreen = stored?.entry ?? screen;
  if (document.visibilityState === "visible") visibleSince = performance.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      visibleSince = performance.now();
      return;
    }
    report();
    visibleSince = undefined;
  });
  window.addEventListener("pagehide", report);
  window.setTimeout(report, FIRST_REPORT_MS);
  window.setInterval(() => {
    if (document.visibilityState === "visible") report();
  }, REPORT_INTERVAL_MS);
}
