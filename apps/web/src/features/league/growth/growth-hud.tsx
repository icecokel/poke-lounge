"use client";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import type { LeagueLocale, LeagueTestModeView } from "../contract";
import { LeagueTestModeChip } from "../test-mode/banner";
import { growthCopy, type GrowthCopy } from "./copy";
import type { LeagueSaveStorage } from "./league-save";
import type { LeagueSaveSyncStatus } from "./server-save-sync";
import type { GymBearing, GymRoam } from "./gym-roam";

type EdgeBearing = Exclude<GymBearing, "near">;

const BEARING_ARROWS: Record<EdgeBearing, string> = {
  n: "↑",
  ne: "↗",
  e: "→",
  se: "↘",
  s: "↓",
  sw: "↙",
  w: "←",
  nw: "↖",
};

const EDGE_ARROWS = {
  n: [
    0,
    "self-center @min-[288px]/league-field:absolute @min-[288px]/league-field:top-1.5 @min-[288px]/league-field:left-1/2 @min-[288px]/league-field:-translate-x-1/2",
  ],
  ne: [45, "mr-1.5"],
  e: [
    90,
    "mr-1.5 @min-[192px]/league-field:absolute @min-[192px]/league-field:top-1/2 @min-[192px]/league-field:right-1.5 @min-[192px]/league-field:mr-0 @min-[192px]/league-field:-translate-y-1/2",
  ],
  se: [135, "mt-auto mr-1.5 mb-1.5"],
  s: [180, "absolute bottom-1.5 left-1/2 -translate-x-1/2"],
  sw: [225, "absolute bottom-1.5 left-1.5"],
  w: [270, "absolute top-1/2 left-1.5 -translate-y-1/2"],
  nw: [315, "absolute top-1.5 left-1.5"],
} satisfies Record<EdgeBearing, [number, string]>;

function GrowthGymEdgeArrow({ bearing }: { bearing: EdgeBearing }) {
  const [angle, placement] = EDGE_ARROWS[bearing];
  const path = "M16 4 27 16H21V27H11V16H5Z";
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      className={cn(
        "pointer-events-none z-40 size-8 shrink-0 group-has-[[data-world-battle-transition][data-active]]/league-field:hidden @max-[144px]/league-field:size-7",
        placement,
      )}
    >
      <g transform={`rotate(${angle} 16 16)`} strokeLinejoin="bevel">
        <path d={path} fill="none" stroke="#fffdf0" strokeWidth="6" />
        <path d={path} fill="#ab4d3e" stroke="#17231c" strokeWidth="2.5" />
      </g>
    </svg>
  );
}

export function GrowthGymHud({
  locale,
  gymName,
  roam,
  showArrow,
}: {
  locale: LeagueLocale;
  gymName: string;
  roam: GymRoam;
  showArrow: boolean;
}) {
  const { visible, region, bearing } = useSyncExternalStore(
    roam.subscribe,
    roam.getSnapshot,
    roam.getSnapshot,
  );
  if (!visible) return null;

  const copy = growthCopy(locale);
  const label =
    region && bearing ? copy.gymPresentLabel(gymName, region, bearing) : copy.gymAppeared(gymName);
  const arrow =
    showArrow && bearing && bearing !== "near" ? <GrowthGymEdgeArrow bearing={bearing} /> : null;
  const alongsideChip = bearing === "n" || bearing === "ne" || bearing === "e" || bearing === "se";
  // Keep the left side clear for the opponent's HP panel during wild battles.
  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-45 flex flex-col items-end gap-1 pt-1.5">
        <span
          role="img"
          aria-label={label}
          title={label}
          data-league-gym-hint="true"
          className="mr-1.5 max-w-[52%] rounded-sm border-2 border-[#17231c] bg-[#fffdf0] px-1.5 py-0.5 text-right text-[11px] leading-tight font-black text-[#ab4d3e] shadow-[0_1px_0_#17231c] [overflow-wrap:anywhere]"
        >
          {copy.gymPresent}
          {bearing && (
            <span aria-hidden="true">
              {" "}
              {bearing === "near" ? copy.gymBearing.near : BEARING_ARROWS[bearing]}
            </span>
          )}
        </span>
        {alongsideChip && arrow}
      </div>
      {!alongsideChip && arrow}
    </>
  );
}

interface GrowthStatusProps {
  storage: LeagueSaveStorage;
  copy: GrowthCopy;
  status: LeagueSaveSyncStatus;
  nextGym?: string;
  onExit(): void;
  /** Opens the dex; absent while the field cannot pause (battles, conversations). */
  onDex?: () => void;
  dexLabel?: string;
}

export function GrowthMobileStatus({
  storage,
  copy,
  status,
  nextGym,
  onExit,
  onDex,
  dexLabel,
  locale,
  test,
  notice,
  onDismissNotice,
  inert,
}: GrowthStatusProps & {
  locale: LeagueLocale;
  test?: LeagueTestModeView;
  notice: string;
  onDismissNotice(): void;
  inert?: boolean;
}) {
  const save = useSyncExternalStore(storage.subscribe, storage.getEnvelope, storage.getEnvelope);
  const compact =
    save.league.rejectedMints.length === 0 && status !== "too-large" && status !== "error";
  const summary = `${copy.badges} ${save.league.badges}/8${nextGym ? ` · ${copy.gym} ${nextGym}` : ""}`;
  // Routine save progress is not shown; only a save that needs the player's attention is.
  const saveProblem = !save.dirty
    ? ""
    : status === "too-large"
      ? copy.saveTooLarge
      : status === "error"
        ? copy.saveError
        : "";
  return (
    <header
      data-poke-lounge-play-status="true"
      inert={inert}
      aria-live="polite"
      className={cn(
        "relative z-[70] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b-2 border-[#17231c] bg-[#fffdf0] px-3 py-1.5 text-sm text-[#17231c] shadow-[inset_0_2px_0_#fffdf0,inset_0_-3px_0_#d7e6d7]",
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
        {summary}
      </p>
      <div className="row-span-2 flex gap-1.5">
        {dexLabel && (
          <button
            onClick={onDex}
            disabled={!onDex}
            data-league-dex-open=""
            className="min-h-11 rounded-[10px] border-2 border-[#17231c] bg-[#f8fbf0] px-2.5 text-xs font-black shadow-[0_2px_0_#17231c] active:translate-y-[2px] active:shadow-none disabled:opacity-50 disabled:shadow-none"
          >
            {dexLabel}
          </button>
        )}
        <button
          onClick={onExit}
          className="min-h-11 rounded-[10px] border-2 border-[#17231c] bg-[#f8fbf0] px-2.5 text-xs font-black shadow-[0_2px_0_#17231c] active:translate-y-[2px] active:shadow-none"
        >
          {copy.home}
        </button>
      </div>
      <p
        className={cn(
          "flex min-w-0 flex-wrap gap-x-2 text-xs font-bold text-[#4a5b4d]",
          compact &&
            "[@media(max-height:540px)]:flex-nowrap [@media(max-height:540px)]:text-[11px] [@media(max-height:540px)]:leading-4",
        )}
      >
        {saveProblem && (
          <span role="alert" title={saveProblem}>
            {saveProblem}
          </span>
        )}
        {save.league.rejectedMints.length > 0 && (
          <span role="alert">
            {copy.rejected} {save.league.rejectedMints.length} · {copy.mintError}
          </span>
        )}
        <LeagueTestModeChip locale={locale} test={test} compact={compact} />
      </p>
      {notice && (
        // Over the field, not above it: a taller header would rescale the whole map.
        <p
          role="status"
          className="absolute inset-x-0 top-full flex items-center gap-2 border-b-2 border-[#17231c] bg-[#fffdf0] px-3 py-1 [overflow-wrap:anywhere]"
        >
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
