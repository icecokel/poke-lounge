import { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "@/lib/constants";

const PROBE_INTERVAL_MS = 4_000;
const PROBE_TIMEOUT_MS = 5_000;

async function answers(url: string) {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Both the site (page code and assets) and the game server must answer. */
async function serverReachable() {
  if (!navigator.onLine) return false;
  const checks = [answers("/offline.html")];
  if (API_BASE_URL) checks.push(answers(`${API_BASE_URL.replace(/\/$/, "")}/health/ready`));
  return (await Promise.all(checks)).every(Boolean);
}

/**
 * Calls `onReturn` once when the server answers again after it was seen unreachable, and
 * returns whether that wait is in progress. If the server answers on the first check, the
 * failure had another cause: nothing is retried automatically, so a retry can never loop.
 */
export function useServerReturn(enabled: boolean, onReturn: () => void): boolean {
  const [waiting, setWaiting] = useState(false);
  // The probe loop below must not restart whenever the caller passes a new callback.
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  });
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let sawDown = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const reachable = await serverReachable();
      if (stopped) return;
      if (reachable) {
        setWaiting(false);
        if (sawDown) latest.current();
        return;
      }
      sawDown = true;
      setWaiting(true);
      timer = setTimeout(check, PROBE_INTERVAL_MS);
    };
    void check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [enabled]);
  return enabled && waiting;
}
