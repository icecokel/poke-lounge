"use client";

import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { getPokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
import {
  createDefaultPokeLoungeSettings,
  getPokeLoungeVolumeLevelIndex,
  POKE_LOUNGE_VOLUME_STEPS,
  readPokeLoungeSettings,
  writePokeLoungeSettings,
} from "@/components/poke-lounge/poke-lounge-settings-storage";
import { setPokeLoungeMasterVolume } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { cn } from "@/lib/utils";
import type { LeagueLocale } from "../contract";

// Kept for this page when browser storage is blocked.
let fallbackSettings = createDefaultPokeLoungeSettings();

function readSettings() {
  try {
    return readPokeLoungeSettings({ localStorage, sessionStorage });
  } catch {
    return fallbackSettings;
  }
}

/** Plays the league at the volume saved by the multiplayer settings. */
export function useLeagueVolume() {
  useEffect(() => {
    setPokeLoungeMasterVolume(readSettings().audio.masterVolume);
    return () => setPokeLoungeMasterVolume(1);
  }, []);
}

export function LeagueVolumeButton({
  locale,
  className,
}: {
  locale: LeagueLocale;
  className?: string;
}) {
  const [volume, setVolume] = useState(() => readSettings().audio.masterVolume);
  const percent = Math.round(volume * 100);
  const label = getPokeLoungeCopy(locale).volumeAriaLabel(percent);
  const Icon = percent === 0 ? VolumeX : Volume2;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-league-volume={percent}
      className={cn(
        "grid min-h-11 min-w-11 shrink-0 touch-manipulation place-content-center justify-items-center rounded-[10px] border-2 border-[#17231c] bg-[#f8fbf0] text-[11px] leading-none font-black text-[#17231c] tabular-nums shadow-[0_2px_0_#17231c] active:translate-y-[2px] active:shadow-none",
        className,
      )}
      onClick={() => {
        const settings = readSettings();
        const index = getPokeLoungeVolumeLevelIndex(settings.audio.masterVolume);
        const masterVolume =
          POKE_LOUNGE_VOLUME_STEPS[(index + 1) % POKE_LOUNGE_VOLUME_STEPS.length]!;
        fallbackSettings = { ...settings, audio: { ...settings.audio, masterVolume } };
        try {
          writePokeLoungeSettings(localStorage, fallbackSettings);
        } catch {
          // The choice still applies to this page.
        }
        setPokeLoungeMasterVolume(masterVolume);
        setVolume(masterVolume);
      }}
    >
      <Icon size={18} aria-hidden="true" />
      <span aria-hidden="true">{percent}%</span>
    </button>
  );
}
