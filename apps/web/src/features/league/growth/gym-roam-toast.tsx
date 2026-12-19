"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LeagueLocale } from "../contract";
import { growthCopy } from "./copy";
import type { GymRoam } from "./gym-roam";
import { localizeGymName } from "./gym-name";

export function GymRoamToast({ roam, locale }: { roam: GymRoam; locale: LeagueLocale }) {
  const { visible, appearance } = useSyncExternalStore(
    roam.subscribe,
    roam.getSnapshot,
    roam.getSnapshot,
  );
  // Remounting after a battle or a challenge must not announce the same appearance again.
  const lastAppearance = useRef(appearance);
  const [announced, setAnnounced] = useState<number | null>(null);
  useEffect(() => {
    if (lastAppearance.current === appearance) return;
    lastAppearance.current = appearance;
    setAnnounced(appearance);
    const timer = setTimeout(() => setAnnounced(null), 4_000);
    return () => clearTimeout(timer);
  }, [appearance]);
  if (!visible || announced !== appearance) return null;
  const message = growthCopy(locale).gymAppeared(localizeGymName(roam.npc.displayName, locale));
  return (
    // Bottom of the field: the top holds the area notices and the gym chip, and the control
    // dock below holds the lead's HP and the volume button.
    <div
      role="status"
      className="pointer-events-none absolute bottom-2 left-1/2 z-40 w-max max-w-[calc(100%-16px)] -translate-x-1/2 rounded-[7px] border-[3px] border-[#304550] bg-[#fffdf0] px-3 py-2 text-center text-sm leading-[1.25] font-black break-keep text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1] [overflow-wrap:anywhere]"
    >
      {message}
    </div>
  );
}
