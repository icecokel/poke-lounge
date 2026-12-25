"use client";
import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/poke-lounge/ui-kit";
import type { LeagueLocale } from "../contract";
import { growthCopy } from "./copy";

// Not in timing.ts, which is part of the league engine fingerprint.
const BRIEF_NOTICE_MS = 5_000;

/** The pixel frame of the area messages on the field (world-ui.tsx), not a ui-kit panel. */
export const FIELD_NOTICE_BOX =
  "max-w-full rounded-[7px] border-[3px] border-[#304550] bg-[#fffdf0] text-sm leading-[1.25] font-black break-keep text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1] [overflow-wrap:anywhere] @max-[288px]/league-field:text-[11px]";

/** Leaves the field by itself. A new object is a new notice, even with the same words. */
export interface LeagueBriefNotice {
  message: string;
}

/**
 * Bottom of the field: the top holds the area notices and the gym chip, and the control dock
 * below holds the lead's HP and the volume button. An arrow to a leader in the south sits on
 * the bottom edge, so the notices move above it. The smallest frames have no room for two boxes;
 * there the gym leader's toast gives way, as the gym chip already tells the same.
 */
export function LeagueFieldNoticeStack({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-2 top-12 bottom-2 z-40 flex flex-col items-center justify-end gap-1 overflow-hidden group-has-[[data-league-gym-south]]/league-field:bottom-11 group-has-[[data-world-battle-transition][data-active]]/league-field:hidden @max-[200px]/league-field:*:nth-last-2:hidden">
      {children}
    </div>
  );
}

/**
 * Unmounted during battles and dialogues, so a brief notice starts its time again afterwards.
 * Only the battle intro, under a second, hides it while its time runs.
 */
export function LeagueFieldNotice({
  locale,
  brief,
  lasting,
  onBriefEnd,
  onDismissLasting,
}: {
  locale: LeagueLocale;
  brief: LeagueBriefNotice | null;
  lasting: string;
  onBriefEnd(): void;
  onDismissLasting(): void;
}) {
  useEffect(() => {
    if (!brief) return;
    const timer = setTimeout(onBriefEnd, BRIEF_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [brief, onBriefEnd]);
  const message = brief ? brief.message : lasting;
  if (!message) return null;
  return (
    <div
      // A new box when another notice takes its place: a press or held key that closed one, or
      // came as it left, must not close the unread one behind it. Brief ones can share a key: a
      // new one is only set while a gym battle or its recovery replaces the field.
      key={brief ? "brief" : lasting}
      role="status"
      className={`${FIELD_NOTICE_BOX} pointer-events-auto flex min-h-0 items-center gap-2 overflow-y-auto py-1 pr-1.5 pl-3 @max-[288px]/league-field:pl-2`}
    >
      <span className="min-w-0 flex-1">{message}</span>
      <IconButton
        size="small"
        // Stays in view while a long text scrolls in a small frame.
        className="sticky inset-y-0 shrink-0"
        onClick={brief ? onBriefEnd : onDismissLasting}
        label={growthCopy(locale).dismissNotice}
        icon={<X size={16} aria-hidden="true" />}
      />
    </div>
  );
}
