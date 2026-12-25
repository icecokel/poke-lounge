"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LeagueLocale } from "../contract";
import { growthCopy } from "./copy";
import { FIELD_NOTICE_BOX } from "./field-notices";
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
    <div
      role="status"
      className={`${FIELD_NOTICE_BOX} pointer-events-none shrink-0 px-3 py-2 text-center`}
    >
      {message}
    </div>
  );
}
