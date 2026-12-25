"use client";

import { useCallback, useEffect, useState } from "react";
import {
  POKE_LOUNGE_VOLUME_STEPS,
  createDefaultPokeLoungeSettings,
  getPokeLoungeVolumeLevelIndex,
  readPokeLoungeSettings,
  writePokeLoungeSettings,
  type PokeLoungeSettings,
} from "./poke-lounge-settings-storage";
import { setPokeLoungeMasterVolume } from "./runtime/game/audio/poke-lounge-audio";
import { isLocalTestModeUrl } from "./runtime/game/local-test-mode";

export function usePokeLoungeVolume(): { volumePercent: number; handleVolumeCycle: () => void } {
  const [settings, setSettings] = useState<PokeLoungeSettings>(createDefaultPokeLoungeSettings);
  const [settingsHydrated, setSettingsHydrated] = useState(false);
  const [localAudioOverride, setLocalAudioOverride] = useState(false);
  const localAudioMutedByDefault =
    typeof window !== "undefined" && isLocalTestModeUrl(new URL(window.location.href));
  const volumeValue =
    localAudioMutedByDefault && !localAudioOverride ? 0 : settings.audio.masterVolume;
  const volumePercent = Math.round(volumeValue * 100);

  const handleVolumeCycle = useCallback(
    function memoizedCallback() {
      setSettings(function callback(currentSettings) {
        const currentVolume =
          localAudioMutedByDefault && !localAudioOverride ? 0 : currentSettings.audio.masterVolume;
        const currentIndex = getPokeLoungeVolumeLevelIndex(currentVolume);
        const nextVolume =
          POKE_LOUNGE_VOLUME_STEPS[(currentIndex + 1) % POKE_LOUNGE_VOLUME_STEPS.length];

        return {
          ...currentSettings,
          audio: {
            ...currentSettings.audio,
            masterVolume: nextVolume,
          },
        };
      });

      if (localAudioMutedByDefault) {
        setLocalAudioOverride(true);
      }
    },
    [localAudioMutedByDefault, localAudioOverride],
  );

  useEffect(function runEffect() {
    try {
      setSettings(
        readPokeLoungeSettings({
          localStorage: window.localStorage,
          sessionStorage: window.sessionStorage,
        }),
      );
    } catch {
      // Browser storage may be blocked or full; keep the in-memory defaults.
    }
    setSettingsHydrated(true);
  }, []);

  useEffect(
    function runEffect() {
      setPokeLoungeMasterVolume(volumeValue);
    },
    [volumeValue],
  );

  useEffect(
    function runEffect() {
      if (!settingsHydrated) {
        return;
      }
      try {
        writePokeLoungeSettings(window.localStorage, settings);
      } catch {
        // Keep the current settings for this page when persistence is unavailable.
      }
    },
    [settings, settingsHydrated],
  );

  useEffect(function runEffect() {
    return function callback() {
      setPokeLoungeMasterVolume(1);
    };
  }, []);

  return { volumePercent, handleVolumeCycle };
}
