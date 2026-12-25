import { reportClientDiagnostic } from "@/lib/client-diagnostics";

const FREEZE_MS = 1_000;
const REPORT_INTERVAL_MS = 60_000;

/** Reports when the visible field stops drawing, which only shows on players' own phones. */
export function watchFieldFreezes(): () => void {
  const startedAt = performance.now();
  let previous = startedAt;
  let reportedAt = -REPORT_INTERVAL_MS;
  let count = 0;
  let longest = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const gap = now - previous;
    previous = now;
    if (gap < FREEZE_MS) return;
    count += 1;
    longest = Math.max(longest, gap);
    if (now - reportedAt < REPORT_INTERVAL_MS) return;
    reportedAt = now;
    const error = new Error(
      `gapMs=${Math.round(gap)} longestMs=${Math.round(longest)} count=${count} fieldAgeMs=${Math.round(now - startedAt)}`,
    );
    error.name = "LeagueFieldFreeze";
    reportClientDiagnostic({
      kind: "runtime",
      code: "LEAGUE_FIELD_FREEZE",
      error,
      priority: "background",
    });
  };
  let frame = requestAnimationFrame(tick);
  // Frames also stop while the tab is hidden; that is not a freeze.
  const resume = () => {
    previous = performance.now();
  };
  document.addEventListener("visibilitychange", resume);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", resume);
  };
}
