"use client";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import type { LeagueLocale, LeagueTestModeView } from "../contract";
import { LeagueTestModeChip } from "../test-mode/banner";
import type { GrowthCopy } from "./copy";
import type { LeagueSaveEnvelope, LeagueSaveStorage } from "./league-save";
import type { LeagueSaveSyncStatus } from "./server-save-sync";
import type { GymBearing, GymRegion } from "./gym-roam";

const BEARING_ARROWS: Record<GymBearing, string> = {
  n: "↑",
  ne: "↗",
  e: "→",
  se: "↘",
  s: "↓",
  sw: "↙",
  w: "←",
  nw: "↖",
  near: "●",
};
function saveStatusLabel(copy: GrowthCopy, save: LeagueSaveEnvelope, status: LeagueSaveSyncStatus) {
  if (!save.dirty) return copy.saved;
  if (status === "too-large") return copy.saveTooLarge;
  if (status === "error") return copy.saveError;
  if (typeof status === "object" && status.uploadingRev === save.rev) return copy.saving;
  return copy.local;
}
interface GrowthStatusProps {
  storage: LeagueSaveStorage;
  copy: GrowthCopy;
  status: LeagueSaveSyncStatus;
  nextGym?: string;
  gymPresent?: boolean;
  gymRegion?: GymRegion | null;
  gymBearing?: GymBearing | null;
  onExit(): void;
}

export function GrowthMobileStatus({
  storage,
  copy,
  status,
  nextGym,
  gymPresent,
  gymRegion,
  gymBearing,
  onExit,
  locale,
  test,
  notice,
  onDismissNotice,
}: GrowthStatusProps & {
  locale: LeagueLocale;
  test?: LeagueTestModeView;
  notice: string;
  onDismissNotice(): void;
}) {
  const save = useSyncExternalStore(storage.subscribe, storage.getEnvelope, storage.getEnvelope);
  const compact =
    !notice &&
    save.league.rejectedMints.length === 0 &&
    status !== "too-large" &&
    status !== "error";
  const where = gymPresent && gymRegion ? copy.gymRegion[gymRegion] : "";
  const bearing = gymPresent && gymBearing ? copy.gymBearingLabel(copy.gymBearing[gymBearing]) : "";
  const summary = `${copy.badges} ${save.league.badges}/8${nextGym ? ` · ${copy.gym} ${nextGym}${gymPresent ? ` ${copy.gymPresent}` : ""}${where ? ` · ${where}` : ""}${bearing ? ` (${bearing})` : ""}` : ""}`;
  const saving = `${saveStatusLabel(copy, save, status)} · ${copy.pending(save.league.pendingMints.length)}`;
  return (
    <header
      data-poke-lounge-play-status="true"
      aria-live="polite"
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b-2 border-[#17231c] bg-[#fffdf0] px-3 py-1.5 text-sm text-[#17231c] shadow-[inset_0_2px_0_#fffdf0,inset_0_-3px_0_#d7e6d7]",
        compact &&
          "[@media(max-height:540px)]:min-h-12 [@media(max-height:540px)]:gap-y-0 [@media(max-height:540px)]:py-0",
      )}
    >
      <p
        title={summary}
        className={cn(
          "min-w-0 font-black",
          compact &&
            "[@media(max-height:540px)]:truncate [@media(max-height:540px)]:text-xs [@media(max-height:540px)]:leading-4",
        )}
      >
        {copy.badges} {save.league.badges}/8
        {nextGym && (
          <>
            {" "}
            ·{" "}
            <span className={compact ? "[@media(max-height:540px)]:sr-only" : undefined}>
              {copy.gym}{" "}
            </span>
            {nextGym} {gymPresent && <span className="text-[#ab4d3e]">{copy.gymPresent}</span>}
            {where && (
              <span data-league-gym-hint="true" className="text-[#ab4d3e]">
                {" "}
                · {where}
                {gymBearing && (
                  <span role="img" aria-label={bearing} title={bearing} className="ml-1">
                    {BEARING_ARROWS[gymBearing]}
                  </span>
                )}
              </span>
            )}
          </>
        )}
      </p>
      <button
        onClick={onExit}
        className="row-span-2 min-h-11 rounded-[10px] border-2 border-[#17231c] bg-[#f8fbf0] px-2.5 text-xs font-black shadow-[0_2px_0_#17231c] active:translate-y-[2px] active:shadow-none"
      >
        {copy.home}
      </button>
      <p
        className={cn(
          "flex min-w-0 flex-wrap gap-x-2 text-xs font-bold text-[#4a5b4d]",
          compact &&
            "[@media(max-height:540px)]:flex-nowrap [@media(max-height:540px)]:text-[11px] [@media(max-height:540px)]:leading-4",
        )}
      >
        <span
          title={saving}
          className={compact ? "[@media(max-height:540px)]:truncate" : undefined}
        >
          {saving}
        </span>
        {save.league.rejectedMints.length > 0 && (
          <span role="alert">
            {copy.rejected} {save.league.rejectedMints.length} · {copy.mintError}
          </span>
        )}
        <LeagueTestModeChip locale={locale} test={test} compact={compact} />
      </p>
      {notice && (
        <p role="status" className="col-span-2 flex items-center gap-2 [overflow-wrap:anywhere]">
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            onClick={onDismissNotice}
            aria-label={copy.dismissNotice}
            className="min-h-11 min-w-11 shrink-0 rounded border-2 border-[#17231c] font-black"
          >
            ×
          </button>
        </p>
      )}
    </header>
  );
}
